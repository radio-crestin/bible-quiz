-- How many quizzes a day somebody may describe, where an owner of this domain gave them more or fewer than everybody has (WISHES in src/worker/choose.ts). Who has no row has as many as everybody.
CREATE TABLE wish_limit (user_id TEXT PRIMARY KEY REFERENCES "user" (id) ON DELETE CASCADE, searches INTEGER NOT NULL);
