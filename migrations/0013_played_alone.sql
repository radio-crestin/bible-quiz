-- Whether a row of a leaderboard was won alone: its points are then only a part of the game's (ALONE_COUNTS in src/shared/results.ts).
ALTER TABLE result ADD COLUMN alone BOOLEAN NOT NULL DEFAULT false;
-- Whose it is. Then `player` is the same, so that each account has one row for a quiz. Null: from before, when a cookie of the browser said so; none is written any more.
ALTER TABLE result ADD COLUMN user_id TEXT REFERENCES "user"(id) ON DELETE CASCADE;
CREATE INDEX result_user ON result (user_id) WHERE user_id IS NOT NULL;
-- The name that this person last saw beside the words that it is shown on the leaderboard: no other one is put there. Null: none yet.
ALTER TABLE "user" ADD COLUMN "topName" TEXT;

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
