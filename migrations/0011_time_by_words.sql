-- A question without a time of its own is open for as long as its words take (src/shared/reading.ts).
-- Every quiz said 20 seconds unless its maker chose another time, so 20 was nobody's choice; every other time stays.
UPDATE quiz SET data = replace(data, '"seconds":20,', '') WHERE owner_id IS NOT NULL AND instr(data, '"seconds":20,');
-- The first ready quizzes, as they were made: nobody chose their times either. (The many others are left as they are, or writing them would take the database's whole day: src/worker/quizzes.ts leaves their time out.)
UPDATE quiz SET data = replace(replace(data, '"seconds":20,', ''), '"seconds":30,', ''), version = version + 1 WHERE owner_id IS NULL AND updated_at = 0 AND instr(data, '"seconds":');
