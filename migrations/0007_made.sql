-- A quiz that somebody puts together from the site's questions (theme 'made') has copies of them, which its maker may change. It is found by its own words like any other,
-- but its questions are never the ones a search, a random game or the next such quiz is made of: those are the ready quizzes' own, as they are corrected or removed there.
-- And when a question leaves the quiz it was taken from, another ready one comes before one that a person made.
CREATE OR REPLACE FUNCTION quiz_searched() RETURNS TRIGGER LANGUAGE plpgsql AS $$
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
      SELECT DISTINCT ON (id) id, quiz_id, nth, refs, words FROM question_words WHERE quiz_id = NEW.id AND NEW.theme IS DISTINCT FROM 'made' ORDER BY id, nth ON CONFLICT (id) DO NOTHING;
  END IF;
  -- A question that was here and still is in another public quiz stays, as it is there.
  INSERT INTO question_search (id, quiz_id, nth, refs, words)
    SELECT DISTINCT ON (w.id) w.id, w.quiz_id, w.nth, w.refs, w.words
    FROM (SELECT unnest(was) AS id EXCEPT SELECT id FROM question_search) gone
    -- One of them is enough: there may be many, and reading a question's words means reading its whole quiz.
    CROSS JOIN LATERAL (SELECT s.id FROM quiz_search s JOIN quiz ON quiz.id = s.id WHERE s.asks @> ARRAY[gone.id] AND s.theme IS DISTINCT FROM 'made' ORDER BY quiz.owner_id IS NOT NULL, s.id LIMIT 1) h
    JOIN question_words w ON w.quiz_id = h.id AND w.id = gone.id
    ORDER BY w.id, w.nth ON CONFLICT (id) DO NOTHING;
  RETURN NULL;
END $$;
