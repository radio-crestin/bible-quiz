/**
 * The ready quizzes come in parts. `bun run deploy` only leaves them in the database (scripts/ready/load.ts), a few hundred rows;
 * the site's hourly clock puts some of them on the shelf each time. All at once they would take most of the 100,000 rows a day
 * that Cloudflare's free plan lets all the sites of an account write together, and nobody could save a quiz or sign in until midnight.
 */
export const ROWS_AN_HOUR = 1500;

const NEXT = "(SELECT min(n) FROM ready_part)";
/** Puts the next part on the shelf and lets go of it. Done together or not at all, so it can stop anywhere and be run again. */
export const PUT = [
  // Results of other questions are not to be compared with new ones. (CROSS JOIN: from the few quizzes of this part, not from all there are.)
  `DELETE FROM result WHERE quiz_id IN (SELECT quiz.id FROM ready_part p, json_each(p.data, '$.quizzes') e CROSS JOIN quiz ON quiz.id = e.value ->> '$.id'
   WHERE p.n = ${NEXT} AND quiz.version = 1 AND quiz.owner_id IS NULL AND quiz.data -> '$.slides' <> e.value -> '$.quiz.slides')`,
  // Nor is how hard they were; how often the quiz was played stays.
  `UPDATE play SET ended = 0, score = 0 WHERE quiz_id IN (SELECT quiz.id FROM ready_part p, json_each(p.data, '$.quizzes') e CROSS JOIN quiz ON quiz.id = e.value ->> '$.id'
   WHERE p.n = ${NEXT} AND quiz.version = 1 AND quiz.owner_id IS NULL AND quiz.data -> '$.slides' <> e.value -> '$.quiz.slides')`,
  // One that the site's owner has changed or deleted since stays as they left it.
  `INSERT INTO quiz (id, public, position, questions, data, created_at, updated_at)
   SELECT v ->> '$.id', 1, v ->> '$.position', json_array_length(v, '$.quiz.slides'), v -> '$.quiz', unixepoch() * 1000, unixepoch() * 1000
   FROM (SELECT e.value AS v FROM ready_part p, json_each(p.data, '$.quizzes') e WHERE p.n = ${NEXT})
   WHERE NOT EXISTS (SELECT 1 FROM site WHERE key = 'deleted:' || (v ->> '$.id'))
   ON CONFLICT (id) DO UPDATE SET position = excluded.position, questions = excluded.questions, data = excluded.data, updated_at = excluded.updated_at
   WHERE quiz.version = 1 AND quiz.owner_id IS NULL AND (quiz.data <> excluded.data OR quiz.position <> excluded.position)`,
  // The last parts name those that there should be, a stretch of ids each: the others are no longer made.
  `DELETE FROM quiz WHERE owner_id IS NULL AND version = 1 AND id LIKE 'rc-%'
   AND id >= (SELECT data ->> '$.from' FROM ready_part WHERE n = ${NEXT}) AND id < (SELECT data ->> '$.to' FROM ready_part WHERE n = ${NEXT})
   AND id NOT IN (SELECT e.value FROM ready_part p, json_each(p.data, '$.keep') e WHERE p.n = ${NEXT})`,
  `DELETE FROM ready_part WHERE n = ${NEXT}`,
];

/** Goes on with the parts until it has written about `rows` rows, as the database itself counts them. Gives back how many it wrote. */
export async function fill(db: D1Database, rows = ROWS_AN_HOUR): Promise<number> {
  let written = 0;
  while (written < rows && (await db.prepare("SELECT 1 FROM ready_part LIMIT 1").bind().first()))
    for (const { meta } of await db.batch(PUT.map((sql) => db.prepare(sql)))) written += meta.rows_written;
  return written;
}
