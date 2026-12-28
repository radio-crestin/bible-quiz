-- Every question gets an id for good, the same on the same question in every quiz: see src/shared/quiz.ts.
-- A ready quiz's questions are named after it; a question nobody but one person has, by chance.
CREATE TABLE question_id (content TEXT NOT NULL PRIMARY KEY, id TEXT NOT NULL);
INSERT OR IGNORE INTO question_id (content, id)
SELECT json_array(s.value -> '$.text', s.value -> '$.options'), CASE WHEN q.owner_id IS NULL THEN q.id || '-' || (s.key + 1) ELSE lower(hex(randomblob(16))) END
FROM quiz q, json_each(q.data, '$.slides') s
WHERE s.value ->> '$.type' = 'question'
ORDER BY q.owner_id IS NOT NULL, q.position, s.key;
UPDATE quiz SET data = json_set(data, '$.slides', (
  SELECT json_group_array(json(slide)) FROM (
    SELECT CASE WHEN s.value ->> '$.type' = 'question' AND s.value ->> '$.id' IS NULL
      THEN json_set(s.value, '$.id', (SELECT id FROM question_id WHERE content = json_array(s.value -> '$.text', s.value -> '$.options')))
      ELSE s.value END AS slide
    FROM json_each(quiz.data, '$.slides') s ORDER BY s.key
  )
));
DROP TABLE question_id;

-- What players wrote about a question they think is wrong, until whoever looks after the quiz corrects it or says no.
-- Nothing here says who wrote it, in which game or when. The same words from several people are one row, counted.
-- An empty answer counts those that came after a question had enough different ones: see src/worker/reports.ts.
CREATE TABLE report (
  id INTEGER PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES quiz (id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL COLLATE NOCASE,
  times INTEGER NOT NULL DEFAULT 1,
  UNIQUE (quiz_id, question, answer)
);
