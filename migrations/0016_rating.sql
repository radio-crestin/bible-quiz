-- How good each account is at playing online: src/shared/rating.ts says how a game moves it. One that never played online has no row. It goes with the account.
CREATE TABLE rating (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  games INTEGER NOT NULL,
  at BIGINT NOT NULL, -- the last one
  game TEXT NOT NULL, -- and which one it was: no game counts twice, also where its room starts again in the middle of its end
  was INTEGER NOT NULL -- what they had before it
);
CREATE INDEX rating_points ON rating (points DESC);

-- Of each of the site's own questions, which part of the Bible it is from (src/shared/parts.ts) and how hard we think it is: 1 easy, 2 medium, 3 hard. How people really answer it is in question_play.
-- It comes with each version of the site, and is the same for all domains, so only the main part's table is filled: src/worker/ranks.ts.
CREATE TABLE question_rank (
  question TEXT PRIMARY KEY,
  part TEXT, -- null: from no one book
  level SMALLINT NOT NULL
);
CREATE INDEX question_rank_part ON question_rank (part);
