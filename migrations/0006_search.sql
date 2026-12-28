-- What a ready quiz is about (its theme, and which one of it), read from the quiz itself: for the choices above the public list.
ALTER TABLE quiz ADD COLUMN theme TEXT GENERATED ALWAYS AS (data ->> '$.theme') VIRTUAL;
ALTER TABLE quiz ADD COLUMN about TEXT GENERATED ALWAYS AS (data -> '$.about') VIRTUAL;
CREATE INDEX quiz_theme ON quiz (public, theme, about, position);

-- The words of the public quizzes, for the search. The database keeps them itself, whatever changes a quiz.
-- Only titles, keywords, descriptions and questions: finding a quiz by an option could give an answer away.
CREATE VIRTUAL TABLE quiz_search USING fts5(id UNINDEXED, theme UNINDEXED, title, keywords, description, questions, tokenize = "unicode61 remove_diacritics 2");

CREATE VIEW quiz_words AS
SELECT id, public, theme,
  (data ->> '$.title.ro') || ' ' || (data ->> '$.title.en') AS title,
  (SELECT group_concat((value ->> '$.ro') || ' ' || (value ->> '$.en'), ' ') FROM json_each(data, '$.keywords')) AS keywords,
  (data ->> '$.description.ro') || ' ' || (data ->> '$.description.en') AS description,
  (SELECT group_concat((value ->> '$.text.ro') || ' ' || (value ->> '$.text.en') || ' ' || coalesce(value ->> '$.reference.ro', '') || ' ' || coalesce(value ->> '$.reference.en', ''), ' ') FROM json_each(data, '$.slides')) AS questions
FROM quiz;

-- The row of each quiz in the search: found by its number, as the search itself can look up an id only by reading every row.
CREATE TABLE quiz_place (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE);
INSERT INTO quiz_place (id) SELECT id FROM quiz WHERE public = 1;
INSERT INTO quiz_search (rowid, id, theme, title, keywords, description, questions)
  SELECT p.n, w.id, theme, title, keywords, description, questions FROM quiz_words w JOIN quiz_place p ON p.id = w.id;

CREATE TRIGGER quiz_search_new AFTER INSERT ON quiz WHEN new.public = 1 BEGIN
  INSERT INTO quiz_place (id) VALUES (new.id);
  INSERT INTO quiz_search (rowid, id, theme, title, keywords, description, questions)
    SELECT p.n, w.id, theme, title, keywords, description, questions FROM quiz_words w JOIN quiz_place p ON p.id = w.id WHERE w.id = new.id;
END;
CREATE TRIGGER quiz_search_changed AFTER UPDATE ON quiz WHEN old.public = 1 OR new.public = 1 BEGIN
  DELETE FROM quiz_search WHERE rowid = (SELECT n FROM quiz_place WHERE id = old.id);
  DELETE FROM quiz_place WHERE id = old.id;
  INSERT INTO quiz_place (id) SELECT new.id WHERE new.public = 1;
  INSERT INTO quiz_search (rowid, id, theme, title, keywords, description, questions)
    SELECT p.n, w.id, theme, title, keywords, description, questions FROM quiz_words w JOIN quiz_place p ON p.id = w.id WHERE w.id = new.id;
END;
CREATE TRIGGER quiz_search_gone AFTER DELETE ON quiz WHEN old.public = 1 BEGIN
  DELETE FROM quiz_search WHERE rowid = (SELECT n FROM quiz_place WHERE id = old.id);
  DELETE FROM quiz_place WHERE id = old.id;
END;
