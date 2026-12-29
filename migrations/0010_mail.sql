-- How many emails were asked for in a day: by the whole site ('all'), for one email address ('to:…') and from one internet address ('from:…').
-- The last two are only hashes, made with the site's secret. Yesterday's rows go within the hour: src/worker/people.ts.
-- `asked` goes up each time, also when no email goes out: a row left as it was is written faster, and the time would tell who has an account.
CREATE TABLE mail (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, asked INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (day, what)) WITHOUT ROWID;
