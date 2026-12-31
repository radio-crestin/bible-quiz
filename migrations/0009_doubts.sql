-- Questions of the ready quizzes that are wrong or doubtful, and what the site's owner decided about them: src/worker/doubts.ts.
CREATE TABLE doubt (
  question TEXT PRIMARY KEY, -- its id, the same in every quiz that has it
  position INTEGER NOT NULL DEFAULT 0,
  -- What is wrong and what is proposed, as JSON. NULL: it was not on our list; the owner corrected it after players reported it.
  doubt TEXT,
  decision TEXT CHECK (decision IN ('taken', 'written', 'kept', 'out')), -- NULL: waits for the owner
  decided_at BIGINT,
  was TEXT, -- the question as it stood when it was decided
  became TEXT, -- and as it stands since; NULL: kept, or taken out
  places TEXT -- the quizzes that changed, to take it back: [{ quiz, at, slide }]
);
