-- Two searches: the public quizzes, and the questions in them, each question once. The database keeps both itself, whatever changes a quiz,
-- so what is no longer public is gone from them at once. An option is in neither: finding something by an option could give an answer away.

-- Words as they are looked for: without capitals and marks (țară, tara), with one space between them. The same as plain() in src/worker/find.ts.
CREATE FUNCTION plain(said TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN regexp_replace(lower(regexp_replace(normalize(said, NFD), '[\u0300-\u036f]', '', 'g') COLLATE "pg_c_utf8"), '[^[:alpha:]0-9]+', ' ', 'g');
CREATE FUNCTION words(said TEXT, place "char") RETURNS TSVECTOR LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN setweight(to_tsvector('simple', plain(coalesce(said, ''))), place);

-- words: A its title, B its keywords, C its description, D its questions. asks: the ids of its questions.
CREATE TABLE quiz_search (id TEXT PRIMARY KEY, theme TEXT, words TSVECTOR NOT NULL, asks TEXT[] NOT NULL);
CREATE INDEX quiz_search_words ON quiz_search USING gin (words);
CREATE INDEX quiz_search_asks ON quiz_search USING gin (asks);
-- quiz_id and nth: one public quiz that has it, and where in it. words: A in Romanian, B in English, C its verses, D its tags.
CREATE TABLE question_search (n BIGINT GENERATED ALWAYS AS IDENTITY, id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL, nth INTEGER NOT NULL, refs TEXT NOT NULL, words TSVECTOR NOT NULL);
CREATE INDEX question_search_words ON question_search USING gin (words);
CREATE INDEX question_search_quiz ON question_search (quiz_id);
CREATE UNIQUE INDEX question_search_n ON question_search (n);

-- A question saved before questions had ids goes by its quiz and its place there.
CREATE FUNCTION asked(quiz TEXT, data TEXT) RETURNS TABLE (id TEXT, nth INTEGER, slide JSON) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(s.slide ->> 'id', quiz || '-' || s.place), s.place::int - 1, s.slide
  FROM json_array_elements(data::json -> 'slides') WITH ORDINALITY AS s (slide, place) WHERE s.slide ->> 'type' = 'question'
$$;

CREATE VIEW quiz_words AS
SELECT q.id, q.public, q.theme,
  words(concat_ws(' ', d.j #>> '{title,ro}', d.j #>> '{title,en}'), 'A')
  || words((SELECT string_agg(concat_ws(' ', k ->> 'ro', k ->> 'en'), ' ') FROM json_array_elements(d.j -> 'keywords') k), 'B')
  || words(concat_ws(' ', d.j #>> '{description,ro}', d.j #>> '{description,en}'), 'C')
  || words((SELECT string_agg(concat_ws(' ', s #>> '{text,ro}', s #>> '{text,en}', s #>> '{reference,ro}', s #>> '{reference,en}'), ' ') FROM json_array_elements(d.j -> 'slides') s), 'D') AS words,
  ARRAY(SELECT a.id FROM asked(q.id, q.data) a) AS asks
FROM quiz q CROSS JOIN LATERAL (SELECT q.data::json AS j) d;

-- "xqx" stands between two tags and between two verses, so that one is found whole: "John 3" is not in 1 John 3, nor "Saul" in King Saul.
-- xqro and xqen: the languages it is written in; xqplaces: its category. No word begins with xq.
-- A question that says nothing about itself is about what its quiz is about.
CREATE VIEW question_words AS
SELECT a.id, q.id AS quiz_id, a.nth, q.public, r.refs,
  words(a.slide #>> '{text,ro}', 'A') || words(a.slide #>> '{text,en}', 'B') || words(r.refs, 'C')
  || words('xqx ' || coalesce(
      CASE WHEN a.slide -> 'tags' IS NULL THEN (q.about::json ->> 'ro') || ' xqx ' || (q.about::json ->> 'en')
      ELSE (SELECT string_agg((t ->> 'ro') || ' xqx ' || (t ->> 'en'), ' xqx ') FROM json_array_elements(a.slide -> 'tags') t) END, '') || ' xqx'
    || coalesce(' xq' || (a.slide ->> 'category'), '')
    || CASE WHEN a.slide #>> '{text,ro}' <> '' THEN ' xqro' ELSE '' END || CASE WHEN a.slide #>> '{text,en}' <> '' THEN ' xqen' ELSE '' END, 'D') AS words
FROM quiz q CROSS JOIN LATERAL asked(q.id, q.data) a
CROSS JOIN LATERAL (SELECT 'xqx ' || replace(coalesce(a.slide #>> '{reference,ro}', ''), ';', ' xqx ') || ' xqx ' || replace(coalesce(a.slide #>> '{reference,en}', ''), ';', ' xqx ') || ' xqx' AS refs) r;

CREATE FUNCTION quiz_searched() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  was TEXT[] := '{}';
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.public = 1 THEN
    SELECT asks INTO was FROM quiz_search WHERE id = OLD.id;
    DELETE FROM quiz_search WHERE id = OLD.id;
    DELETE FROM question_search WHERE quiz_id = OLD.id;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.public = 1 THEN
    INSERT INTO quiz_search SELECT id, theme, words, asks FROM quiz_words WHERE id = NEW.id;
    INSERT INTO question_search (id, quiz_id, nth, refs, words)
      SELECT DISTINCT ON (id) id, quiz_id, nth, refs, words FROM question_words WHERE quiz_id = NEW.id ORDER BY id, nth ON CONFLICT (id) DO NOTHING;
  END IF;
  -- A question that was here and still is in another public quiz stays, as it is there.
  INSERT INTO question_search (id, quiz_id, nth, refs, words)
    SELECT DISTINCT ON (w.id) w.id, w.quiz_id, w.nth, w.refs, w.words
    FROM (SELECT unnest(was) AS id EXCEPT SELECT id FROM question_search) gone
    -- One of them is enough: there may be many, and reading a question's words means reading its whole quiz.
    CROSS JOIN LATERAL (SELECT id FROM quiz_search WHERE asks @> ARRAY[gone.id] ORDER BY id LIMIT 1) h
    JOIN question_words w ON w.quiz_id = h.id AND w.id = gone.id
    ORDER BY w.id, w.nth ON CONFLICT (id) DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER quiz_searched AFTER INSERT OR DELETE OR UPDATE OF public, data ON quiz FOR EACH ROW EXECUTE FUNCTION quiz_searched();
