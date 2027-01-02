-- What players said of the game at its end, for whoever looks after the domain: src/worker/opinions.ts. Nothing here says who wrote it. It goes after a year, as the history of games does.
CREATE TABLE opinion (
  id TEXT PRIMARY KEY, -- one for each player of a game, made from a key that only their browser has: what they say next is added to it
  at BIGINT NOT NULL,
  quiz_id TEXT NOT NULL, -- also of questions at random, which are no quiz in the database
  way TEXT NOT NULL, -- how it was played
  liked TEXT, -- how the game seemed to them
  better TEXT -- and what would make it better; either is null where they said nothing
);
CREATE INDEX opinion_at ON opinion (at DESC);
