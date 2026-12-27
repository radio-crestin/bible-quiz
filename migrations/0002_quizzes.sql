-- Facts about the site itself. 'owner': the id of the account `bun run owner` named.
CREATE TABLE site (key TEXT NOT NULL PRIMARY KEY, value TEXT NOT NULL);

-- A quiz is one JSON document (src/shared/quiz.ts). owner_id is empty for the ready ones.
CREATE TABLE quiz (
  id TEXT NOT NULL PRIMARY KEY,
  owner_id TEXT REFERENCES user (id) ON DELETE CASCADE,
  public INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 1000,
  version INTEGER NOT NULL DEFAULT 1,
  questions INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX quiz_owner ON quiz (owner_id);
CREATE INDEX quiz_public ON quiz (public, position);
