-- How good somebody without an account is at playing online, as in rating: migrations/0016_rating.sql. It is known only by the hash of a random key that their browser made, and nobody else sees it.
-- It becomes their account's if they make one that has none yet, and goes 30 days after their last game: src/worker/rating.ts.
CREATE TABLE guest_rating (
  guest TEXT PRIMARY KEY,
  points INTEGER NOT NULL,
  games INTEGER NOT NULL,
  at BIGINT NOT NULL,
  game TEXT NOT NULL,
  was INTEGER NOT NULL
);
CREATE INDEX guest_rating_at ON guest_rating (at);
