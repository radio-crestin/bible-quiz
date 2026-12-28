-- What a ready quiz is about (its theme, and which one of it), read from the quiz itself: for the choices above the public list.
ALTER TABLE quiz ADD COLUMN theme TEXT GENERATED ALWAYS AS (data ->> '$.theme') VIRTUAL;
ALTER TABLE quiz ADD COLUMN about TEXT GENERATED ALWAYS AS (data -> '$.about') VIRTUAL;
CREATE INDEX quiz_theme ON quiz (public, theme, about, position);

-- Two searches: the public quizzes, and the questions in them, each question once. The database keeps both itself, whatever changes a quiz,
-- so what is no longer public is gone from them at once. An option is in neither: finding something by an option could give an answer away.
-- Cloudflare's free plan counts every row written, so there are no tables or indexes beside them: a row is found again by a word of its own,
-- `known` here and `asks` there, made from the id.
CREATE VIRTUAL TABLE quiz_search USING fts5(id UNINDEXED, theme UNINDEXED, title, keywords, description, questions, known, asks, tokenize = "unicode61 remove_diacritics 2");
CREATE VIRTUAL TABLE question_search USING fts5(id UNINDEXED, quiz_id UNINDEXED, nth UNINDEXED, known, ro, en, refs, tags, tokenize = "unicode61 remove_diacritics 2");

-- A question saved before questions had ids goes by its quiz and its place there.
CREATE VIEW quiz_question AS
SELECT q.id AS quiz_id, q.public, q.data, s.key AS nth, s.value AS slide,
  coalesce(s.value ->> '$.id', q.id || '-' || (s.key + 1)) AS id,
  'id' || lower(hex(coalesce(s.value ->> '$.id', q.id || '-' || (s.key + 1)))) AS known
FROM quiz q, json_each(q.data, '$.slides') s WHERE s.value ->> '$.type' = 'question';

CREATE VIEW quiz_words AS
SELECT id, public, theme,
  (data ->> '$.title.ro') || ' ' || (data ->> '$.title.en') AS title,
  (SELECT group_concat((value ->> '$.ro') || ' ' || (value ->> '$.en'), ' ') FROM json_each(data, '$.keywords')) AS keywords,
  (data ->> '$.description.ro') || ' ' || (data ->> '$.description.en') AS description,
  (SELECT group_concat((value ->> '$.text.ro') || ' ' || (value ->> '$.text.en') || ' ' || coalesce(value ->> '$.reference.ro', '') || ' ' || coalesce(value ->> '$.reference.en', ''), ' ') FROM json_each(data, '$.slides')) AS questions,
  'id' || lower(hex(id)) AS known,
  (SELECT group_concat(known, ' ') FROM quiz_question WHERE quiz_id = quiz.id) AS asks
FROM quiz;

-- "xqx" stands between two tags and between two verses, so that one is found whole: "John 3" is not in 1 John 3, nor "Saul" in King Saul.
-- xqro and xqen: the languages it is written in; xqplaces: its category. No word begins with xq.
-- A question that says nothing about itself is about what its quiz is about.
CREATE VIEW question_words AS
SELECT id, quiz_id, nth, public, known,
  slide ->> '$.text.ro' AS ro, slide ->> '$.text.en' AS en,
  'xqx ' || replace(coalesce(slide ->> '$.reference.ro', ''), ';', ' xqx ') || ' xqx ' || replace(coalesce(slide ->> '$.reference.en', ''), ';', ' xqx ') || ' xqx' AS refs,
  'xqx ' || coalesce(
    iif(slide -> '$.tags' IS NULL, (data ->> '$.about.ro') || ' xqx ' || (data ->> '$.about.en'),
      (SELECT group_concat((value ->> '$.ro') || ' xqx ' || (value ->> '$.en'), ' xqx ') FROM json_each(slide, '$.tags'))), '') || ' xqx'
    || coalesce(' xq' || (slide ->> '$.category'), '') || iif(slide ->> '$.text.ro' <> '', ' xqro', '') || iif(slide ->> '$.text.en' <> '', ' xqen', '') AS tags
FROM quiz_question;

INSERT INTO quiz_search (id, theme, title, keywords, description, questions, known, asks)
  SELECT id, theme, title, keywords, description, questions, known, asks FROM quiz_words WHERE public = 1;
INSERT INTO question_search (id, quiz_id, nth, known, ro, en, refs, tags)
  SELECT id, min(quiz_id), nth, known, ro, en, refs, tags FROM question_words WHERE public = 1 GROUP BY id;

CREATE TRIGGER quiz_search_new AFTER INSERT ON quiz WHEN new.public = 1 BEGIN
  INSERT INTO quiz_search (id, theme, title, keywords, description, questions, known, asks)
    SELECT id, theme, title, keywords, description, questions, known, asks FROM quiz_words WHERE id = new.id;
  INSERT INTO question_search (id, quiz_id, nth, known, ro, en, refs, tags)
    SELECT w.id, quiz_id, min(nth), w.known, w.ro, w.en, w.refs, w.tags FROM question_words w
    WHERE quiz_id = new.id AND NOT EXISTS (SELECT 1 FROM question_search s WHERE s.question_search MATCH 'known:' || w.known) GROUP BY w.id;
END;

CREATE TRIGGER quiz_search_changed AFTER UPDATE OF public, data ON quiz WHEN old.public = 1 OR new.public = 1 BEGIN
  DELETE FROM quiz_search WHERE rowid IN (SELECT rowid FROM quiz_search WHERE quiz_search MATCH 'known:id' || lower(hex(old.id)));
  DELETE FROM question_search WHERE rowid IN (
    SELECT rowid FROM question_search WHERE quiz_id = old.id AND question_search MATCH (
      SELECT coalesce(group_concat('known:id' || lower(hex(coalesce(value ->> '$.id', old.id || '-' || (key + 1)))), ' OR '), 'known:none') FROM json_each(old.data, '$.slides') WHERE value ->> '$.type' = 'question'));
  INSERT INTO quiz_search (id, theme, title, keywords, description, questions, known, asks)
    SELECT id, theme, title, keywords, description, questions, known, asks FROM quiz_words WHERE id = new.id AND public = 1;
  INSERT INTO question_search (id, quiz_id, nth, known, ro, en, refs, tags)
    SELECT w.id, quiz_id, min(nth), w.known, w.ro, w.en, w.refs, w.tags FROM question_words w
    WHERE quiz_id = new.id AND public = 1 AND NOT EXISTS (SELECT 1 FROM question_search s WHERE s.question_search MATCH 'known:' || w.known) GROUP BY w.id;
  -- A question that was here and still is in another public quiz stays, as it is there.
  INSERT INTO question_search (id, quiz_id, nth, known, ro, en, refs, tags)
    SELECT w.id, min(w.quiz_id), w.nth, w.known, w.ro, w.en, w.refs, w.tags
    FROM (SELECT DISTINCT coalesce(value ->> '$.id', old.id || '-' || (key + 1)) AS id FROM json_each(old.data, '$.slides') WHERE value ->> '$.type' = 'question') was
    CROSS JOIN quiz_search h CROSS JOIN question_words w
    WHERE NOT EXISTS (SELECT 1 FROM question_search s WHERE s.question_search MATCH 'known:id' || lower(hex(was.id)))
      AND h.quiz_search MATCH 'asks:id' || lower(hex(was.id)) AND w.quiz_id = h.id AND w.id = was.id
    GROUP BY w.id;
END;

CREATE TRIGGER quiz_search_gone AFTER DELETE ON quiz WHEN old.public = 1 BEGIN
  DELETE FROM quiz_search WHERE rowid IN (SELECT rowid FROM quiz_search WHERE quiz_search MATCH 'known:id' || lower(hex(old.id)));
  DELETE FROM question_search WHERE rowid IN (
    SELECT rowid FROM question_search WHERE quiz_id = old.id AND question_search MATCH (
      SELECT coalesce(group_concat('known:id' || lower(hex(coalesce(value ->> '$.id', old.id || '-' || (key + 1)))), ' OR '), 'known:none') FROM json_each(old.data, '$.slides') WHERE value ->> '$.type' = 'question'));
  INSERT INTO question_search (id, quiz_id, nth, known, ro, en, refs, tags)
    SELECT w.id, min(w.quiz_id), w.nth, w.known, w.ro, w.en, w.refs, w.tags
    FROM (SELECT DISTINCT coalesce(value ->> '$.id', old.id || '-' || (key + 1)) AS id FROM json_each(old.data, '$.slides') WHERE value ->> '$.type' = 'question') was
    CROSS JOIN quiz_search h CROSS JOIN question_words w
    WHERE NOT EXISTS (SELECT 1 FROM question_search s WHERE s.question_search MATCH 'known:id' || lower(hex(was.id)))
      AND h.quiz_search MATCH 'asks:id' || lower(hex(was.id)) AND w.quiz_id = h.id AND w.id = was.id
    GROUP BY w.id;
END;

-- The ready quizzes on their way in: see src/worker/shelf.ts.
CREATE TABLE ready_part (n INTEGER PRIMARY KEY, data TEXT NOT NULL);
