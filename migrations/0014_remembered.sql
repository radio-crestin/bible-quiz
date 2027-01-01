-- What each account got right and wrong, for its own next questions alone: src/shared/memory.ts says what is in it. Nobody else is shown it, and it goes with the account.
CREATE TABLE memory (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  level DOUBLE PRECISION NOT NULL, -- how hard their questions are, from 0 to 1
  known TEXT NOT NULL, -- by the question's id: right how many times in a row since it was missed, and on which day
  at BIGINT NOT NULL -- when they last played
);

-- How hard each of the site's own questions is: how many people were asked it, and how many of them were right. Nothing says who.
CREATE TABLE question_play (
  question TEXT PRIMARY KEY,
  asked INTEGER NOT NULL,
  hits INTEGER NOT NULL
);
