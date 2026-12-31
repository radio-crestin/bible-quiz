-- The owner's own notes on questions, which only the admin area shows: src/worker/notes.ts. Each domain has its own.
CREATE TABLE question_note (
  question TEXT PRIMARY KEY, -- its id, the same in every quiz that has it
  quiz_id TEXT REFERENCES quiz (id) ON DELETE SET NULL, -- where the owner was when they wrote it
  said TEXT NOT NULL,
  at BIGINT NOT NULL
);
