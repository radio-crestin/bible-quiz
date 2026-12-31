-- The Bible's words, and which of its verses each question is about: a search for "sfârșit" also finds the questions whose verse says it.

-- One translation for each language, a verse to a row. at: the book (from 1) * 1000000 + the chapter * 1000 + the verse. One text for all domains, so only the main part's table is filled.
-- English comes with each version of the site (content/bible). Romanian is asked for once, by the site that runs: src/worker/verses.ts.
CREATE TABLE verse (lang TEXT NOT NULL, at INTEGER NOT NULL, said TEXT NOT NULL, words TSVECTOR NOT NULL GENERATED ALWAYS AS (words(said, 'A')) STORED, PRIMARY KEY (lang, at));
CREATE INDEX verse_words ON verse USING gin (words);

-- The places in some references, as question_search has them: "xqx Exodul 7:14-8:2,5 xqx Exodus 7:14-8:2,5 xqx". A row for each chapter: the book * 1000 + the chapter, and its verses from first to last.
-- A chapter alone is verses 1 to 999. A book alone is its chapter 0, verse 0: no single verse is meant. What is no such place is left out.
CREATE FUNCTION places(refs TEXT) RETURNS TABLE (chapter INTEGER, first INTEGER, last INTEGER) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  WITH said AS (
    SELECT DISTINCT regexp_replace(trim(plain(m[1])), '^([1-3])(?=[a-z])', '\1 ') AS name, m[2]::int AS a, m[3]::int AS b, m[4] AS verses
    FROM unnest(string_to_array(refs, 'xqx')) part CROSS JOIN LATERAL regexp_match(part, '^\s*((?:[1-3]\s*)?[^0-9:]+?)\.?\s*(?:(\d{1,3})(?:\s*[-–—]\s*(\d{1,3})|\s*:\s*([0-9:,\s–—-]+))?)?\s*$') m
  ), names AS (
    SELECT '{geneza,genesis,exodul,exodus,leviticul,leviticus,numeri,numbers,deuteronomul,deuteronomy,iosua,joshua,judecatorii,judges,rut,ruth,1 samuel,2 samuel,1 imparati,1 kings,2 imparati,2 kings,1 cronici,1 chronicles,2 cronici,2 chronicles,ezra,neemia,nehemiah,estera,esther,iov,job,psalmii,psalms,psalmul,proverbele,proverbs,eclesiastul,ecclesiastes,cantarea cantarilor,song of songs,song of solomon,isaia,isaiah,ieremia,jeremiah,plangerile lui ieremia,lamentations,plangerile,ezechiel,ezekiel,daniel,osea,hosea,ioel,joel,amos,obadia,obadiah,iona,jonah,mica,micah,naum,nahum,habacuc,habakkuk,tefania,zephaniah,hagai,haggai,zaharia,zechariah,maleahi,malachi,matei,matthew,marcu,mark,luca,luke,ioan,john,faptele apostolilor,acts,romani,romans,1 corinteni,1 corinthians,2 corinteni,2 corinthians,galateni,galatians,efeseni,ephesians,filipeni,philippians,coloseni,colossians,1 tesaloniceni,1 thessalonians,2 tesaloniceni,2 thessalonians,1 timotei,1 timothy,2 timotei,2 timothy,tit,titus,filimon,philemon,evrei,hebrews,iacov,james,1 petru,1 peter,2 petru,2 peter,1 ioan,1 john,2 ioan,2 john,3 ioan,3 john,iuda,jude,apocalipsa,revelation}'::text[] AS names, '{1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,10,11,11,12,12,13,13,14,14,15,16,16,17,17,18,18,19,19,19,20,20,21,21,22,22,22,23,23,24,24,25,25,25,26,26,27,28,28,29,29,30,31,31,32,32,33,33,34,34,35,35,36,36,37,37,38,38,39,39,40,40,41,41,42,42,43,43,44,44,45,45,46,46,47,47,48,48,49,49,50,50,51,51,52,52,53,53,54,54,55,55,56,56,57,57,58,58,59,59,60,60,61,61,62,62,63,63,64,64,65,65,66,66}'::int[] AS books
  ), known AS (
    -- Its name whole, or as it begins, where only one book does: "1 Cor".
    SELECT DISTINCT coalesce(books[array_position(names, said.name)],
      (SELECT CASE WHEN min(book) = max(book) THEN min(book) END FROM unnest(names, books) b (name, book) WHERE length(said.name) > 2 AND starts_with(b.name, said.name))) AS n, a, b, verses FROM said, names
  ), part AS (
    SELECT n, coalesce(m[1]::int, a) AS c1, m[2]::int AS v1, coalesce(m[3]::int, m[1]::int, a) AS c2, coalesce(m[4]::int, m[2]::int) AS v2
    FROM known, unnest(string_to_array(verses, ',')) one CROSS JOIN LATERAL regexp_match(one, '^\s*(?:(\d{1,3})\s*:\s*)?(\d{1,3})(?:\s*[-–—]\s*(?:(\d{1,3})\s*:\s*)?(\d{1,3}))?\s*$') m
    WHERE n IS NOT NULL
  )
  SELECT n * 1000 + c, CASE WHEN c = c1 THEN v1 ELSE 1 END, CASE WHEN c = c2 THEN v2 ELSE 999 END FROM part, generate_series(c1, least(c2, c1 + 50)) c
  UNION SELECT n * 1000 + c, 1, 999 FROM known, generate_series(a, least(coalesce(b, a), a + 150)) c WHERE verses IS NULL AND n IS NOT NULL
  UNION SELECT n * 1000, 0, 0 FROM known WHERE a IS NULL AND n IS NOT NULL
$$;

-- n: the question in question_search. The database fills it itself, and what is gone from there is gone here.
CREATE TABLE question_verse (n BIGINT NOT NULL REFERENCES question_search (n) ON DELETE CASCADE, chapter INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL);
CREATE INDEX question_verse_chapter ON question_verse (chapter);
CREATE INDEX question_verse_n ON question_verse (n);
INSERT INTO question_verse SELECT q.n, p.chapter, p.first, p.last FROM question_search q, places(q.refs) p;
CREATE FUNCTION question_placed() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO question_verse SELECT q.n, p.chapter, p.first, p.last FROM fresh q, places(q.refs) p;
  RETURN NULL;
END $$;
CREATE TRIGGER question_placed AFTER INSERT ON question_search REFERENCING NEW TABLE AS fresh FOR EACH STATEMENT EXECUTE FUNCTION question_placed();
