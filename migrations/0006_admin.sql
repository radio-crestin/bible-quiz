-- What the site's owner sees and decides: src/worker/admin.ts.

-- Where a quiz that is not public stands. NULL: its maker was never asked whether to share it; 'no': they said no; 'waiting': for the owner's yes; 'refused'.
ALTER TABLE quiz ADD COLUMN share TEXT CHECK (share IN ('no', 'waiting', 'refused'));
ALTER TABLE quiz ADD COLUMN shared_at BIGINT; -- since when it waits
ALTER TABLE quiz ADD COLUMN share_why TEXT; -- why it was refused, if the owner said
CREATE INDEX quiz_waiting ON quiz (shared_at) WHERE share = 'waiting';

-- Each game that was played, with nothing of who played it. A quiz that is deleted takes its name with it.
CREATE TABLE game (
  id TEXT PRIMARY KEY,
  quiz_id TEXT REFERENCES quiz (id) ON DELETE SET NULL,
  way TEXT NOT NULL,
  began BIGINT NOT NULL,
  ended BIGINT,
  how TEXT CHECK (how IN ('finished', 'stopped', 'left')),
  players INTEGER NOT NULL,
  seen INTEGER NOT NULL, -- questions whose answer was shown
  questions INTEGER NOT NULL, -- out of so many
  score INTEGER -- thousandths of right answers
);
CREATE INDEX game_began ON game (began DESC);
CREATE INDEX game_quiz ON game (quiz_id);

-- No assistant is told of a sign-out any more: src/worker/auth.ts.
UPDATE "oauthClient" SET "backchannelLogoutUri" = NULL WHERE "backchannelLogoutUri" IS NOT NULL;
