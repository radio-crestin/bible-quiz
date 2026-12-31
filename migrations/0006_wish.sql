-- How many quizzes were asked for in words in a day (src/worker/choose.ts): by everyone ('all'), by one person and from one network, those two only as a hash. A day's counts go the next day.
CREATE TABLE wish (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who));
