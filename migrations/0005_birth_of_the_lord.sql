-- The ready quizzes say "Nașterea Domnului Isus" where they said "Crăciun" (a topic's or a keyword's whole name), also those that the site's owner has changed since.
-- Done here, and not only by src/worker/shelf.ts, their questions are the same as in the new version, so their leaderboards stay. What people made themselves is theirs.
UPDATE quiz SET data = replace(data, '"ro":"Crăciun"', '"ro":"Nașterea Domnului Isus"') WHERE owner_id IS NULL AND data LIKE '%"ro":"Crăciun"%';
