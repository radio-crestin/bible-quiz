-- Whether a row of a leaderboard was won alone: its points are then only a part of the game's (ALONE_COUNTS in src/shared/results.ts).
ALTER TABLE result ADD COLUMN alone BOOLEAN NOT NULL DEFAULT false;

-- The finished games that somebody played alone, for their own account, until they or their account are deleted: src/worker/solo.ts. Nobody else is shown them.
CREATE TABLE solo_game (
  id TEXT PRIMARY KEY, -- of one game that was played, so that it is kept once, and by one account
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  quiz_id TEXT REFERENCES quiz (id) ON DELETE SET NULL, -- null: random questions, or a quiz that is gone
  title TEXT NOT NULL, -- as it was then, in both languages
  score INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  questions INTEGER NOT NULL,
  at BIGINT NOT NULL
);
CREATE INDEX solo_game_user ON solo_game (user_id, at DESC);
CREATE INDEX solo_game_quiz ON solo_game (quiz_id);
