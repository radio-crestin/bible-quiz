-- How many emails were asked for in a day: by the whole site ('all'), for one email address ('to:…') and from one internet address ('from:…').
-- The last two are only hashes, made with the site's secret. Yesterday's rows go within the hour: src/worker/people.ts.
CREATE TABLE mail (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what)) WITHOUT ROWID;
