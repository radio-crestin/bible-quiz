-- How often each quiz is played, and how hard it is: src/worker/plays.ts. It says nothing about who played, or when.
-- `games`: those in which somebody answered. `ended`: those played to their last question since the questions are as they are now;
-- `score` is the sum of their averages, each in thousandths of right answers, so that every game weighs the same.
CREATE TABLE play (
  quiz_id TEXT NOT NULL PRIMARY KEY REFERENCES quiz (id) ON DELETE CASCADE,
  games INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  score INTEGER NOT NULL
) WITHOUT ROWID;
