-- The online leaderboard: the best game of each player who agreed to be on it, for 30 days.
-- `player` is a hash of a key only their browser has, another one for each quiz: it lets them see and remove their result, and says nothing about who they are.
CREATE TABLE result (
  quiz_id TEXT NOT NULL REFERENCES quiz (id) ON DELETE CASCADE,
  player TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (quiz_id, player)
) WITHOUT ROWID;
CREATE INDEX result_place ON result (quiz_id, score DESC, at);
CREATE INDEX result_at ON result (at);
