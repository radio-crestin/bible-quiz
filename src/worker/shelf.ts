/** Puts the ready quizzes in the database: those in content/ and those made from the questions of Resurse Creștine. Each new version of the site does it before it starts. */
import type { Database } from "../host/db";
import type { Quiz } from "../shared/quiz";
import { written } from "./quizzes";

export interface Ready { id: string; quiz: Quiz; /** One of the first ones, which stay at time 0 for as long as nobody changes them. */ first?: boolean }

const PART = 200;
const NEW = "SELECT v ->> 'id' AS id, (v ->> 'position')::int AS position, (v ->> 'at')::bigint AS at, v -> 'quiz' AS quiz FROM json_array_elements(?1::json) v";
/** One that the site's owner has changed since stays as they left it. */
const UNTOUCHED = "quiz.owner_id IS NULL AND (quiz.version = 1 OR quiz.updated_at = 0)";
const ASKS_OTHERS = `SELECT quiz.id FROM (${NEW}) new JOIN quiz ON quiz.id = new.id WHERE ${UNTOUCHED} AND (quiz.data::json -> 'slides')::text <> (new.quiz -> 'slides')::text`;
const PUT = [
  // Results of other questions are not to be compared with new ones.
  `DELETE FROM result WHERE quiz_id IN (${ASKS_OTHERS})`,
  // Nor is how hard they were; how often the quiz was played stays.
  `UPDATE play SET ended = 0, score = 0 WHERE quiz_id IN (${ASKS_OTHERS})`,
  // One that the owner deleted stays away.
  `INSERT INTO quiz (id, public, position, questions, data, created_at, updated_at)
   SELECT id, 1, position, (SELECT count(*) FROM json_array_elements(quiz -> 'slides') s WHERE s ->> 'type' = 'question'), quiz::text, at, at FROM (${NEW}) new
   WHERE NOT EXISTS (SELECT 1 FROM site WHERE key = 'deleted:' || new.id)
   ON CONFLICT (id) DO UPDATE SET position = excluded.position, questions = excluded.questions, data = excluded.data,
     updated_at = excluded.updated_at, version = CASE WHEN excluded.updated_at = 0 THEN quiz.version + 1 ELSE 1 END
   WHERE ${UNTOUCHED} AND (quiz.data <> excluded.data OR quiz.position <> excluded.position)`,
];

/** False when the database has just these already. In the list they stand in this order. */
export async function putReady(db: Database, ready: Ready[], now = Date.now()): Promise<boolean> {
  const all = ready.map(({ id, quiz, first }, i) => ({ id, quiz, position: first ? i + 1 : 100 + i, at: first ? 0 : now }));
  const mark = new Bun.CryptoHasher("sha256").update(all.map((r) => `${r.id} ${r.position} ${written(r.quiz)}`).join("\n")).digest("hex").slice(0, 16);
  if ((await db.prepare("SELECT value FROM site WHERE key = 'ready'").first<{ value: string }>())?.value === mark) return false;
  for (let from = 0; from < all.length; from += PART) {
    const part = `[${all.slice(from, from + PART).map(({ quiz, ...r }) => `${JSON.stringify(r).slice(0, -1)},"quiz":${written(quiz)}}`).join(",")}]`;
    await db.batch(PUT.map((sql) => db.prepare(sql).bind(part)));
  }
  await db.batch([
    db.prepare(`DELETE FROM quiz WHERE ${UNTOUCHED} AND id LIKE 'rc-%' AND NOT (id = ANY(?::text[]))`).bind(all.map((r) => r.id)), // no longer made
    db.prepare("INSERT INTO site (key, value) VALUES ('ready', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(mark),
  ]);
  return true;
}
