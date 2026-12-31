-- A search reads the words of every quiz that may fit, and once more to put them in order. PostgreSQL kept them outside the rows, as they are long,
-- and fetching them from there was nearly all of a search's time. Now they stay in the rows, unless they are too long even for that.
ALTER TABLE quiz_search ALTER COLUMN words SET STORAGE MAIN, SET (toast_tuple_target = 8160);
CLUSTER quiz_search USING quiz_search_pkey; -- writes the rows that are there already anew
