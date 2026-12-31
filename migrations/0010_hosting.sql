-- Which account opened each running game, so that its other devices find it and may run it too: src/worker/hosting.ts. The game itself says the same, and is asked before anything is given.
CREATE TABLE hosting (
  code TEXT PRIMARY KEY, -- the game's
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  at BIGINT NOT NULL
);
CREATE INDEX hosting_user ON hosting (user_id);
