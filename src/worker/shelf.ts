/** Puts the ready quizzes in the database: those made from the questions of Resurse Creștine and of ebiblia.pro. Each new version of the site does it before it starts. */
import type { Database } from "../host/db";
import type { Quiz } from "../shared/quiz";
import { isGeneral } from "../shared/random";
import { type Decided, decided, withDecided } from "./decided";
import { written } from "./quizzes";

export interface Ready { id: string; quiz: Quiz }

/** The first twelve were not from Resurse Creștine, and are gone since 2026-12-30. A link to one leads to the ready quiz closest to it. */
export const GONE: Record<string, string> = {
  "easy-start": "rc-topics-mixed-1", beginnings: "rc-events-creation-1", patriarchs: "rc-people-abraham-1", exodus: "rc-events-exodus-1", "judges-ruth": "rc-books-judges-1",
  "david-solomon": "rc-people-david-1", prophets: "rc-topics-prophets-1", christmas: "rc-events-nativity-1", "miracles-parables": "rc-topics-miracles-of-jesus-1",
  easter: "rc-events-resurrection-1", "acts-paul": "rc-events-pauls-journeys-1", books: "rc-topics-where-written-1",
  "rc-people-uzziah-2": "rc-people-uzziah-1", // since the verses were corrected, there are too few different questions for a second one
};

const PART = 200;
const NEW = "SELECT v ->> 'id' AS id, (v ->> 'position')::int AS position, (v ->> 'at')::bigint AS at, v -> 'quiz' AS quiz FROM json_array_elements(?1::json) v";
/** One that the site's owner has changed since stays as they left it (updated_at = 0: one whose version went up with a change of ours, or with a decision about one of its questions, which every new version keeps). */
export const UNTOUCHED = "quiz.owner_id IS NULL AND (quiz.version = 1 OR quiz.updated_at = 0)";
/** Which questions a quiz asks, and which of their options are right. A corrected letter doesn't make it another quiz, nor does another order: the points don't depend on it. */
const ASKED = (quiz: string) => `(SELECT json_agg(json_build_array(s -> 'id', (SELECT json_agg(coalesce(o ->> 'correct', 'false')) FROM json_array_elements(s -> 'options') o)) ORDER BY s ->> 'id')::text FROM json_array_elements(${quiz} -> 'slides') s)`;
const ASKS_OTHERS = `SELECT quiz.id FROM (${NEW}) new JOIN quiz ON quiz.id = new.id WHERE ${UNTOUCHED} AND quiz.data <> (new.quiz)::text AND ${ASKED("quiz.data::json")} IS DISTINCT FROM ${ASKED("new.quiz")}`;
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
     updated_at = excluded.updated_at, version = 1
   WHERE ${UNTOUCHED} AND (quiz.data <> excluded.data OR quiz.position <> excluded.position)`,
];

/**
 * False when the database has just these already. In the list they stand in this order.
 * A ready quiz that is no longer made goes away, but for those of ebiblia.pro when none came: the setting that holds them (scripts/quizzes/ebiblia.ts) was forgotten.
 */
export async function putReady(db: Database, ready: Ready[], now = Date.now()): Promise<boolean> {
  let changed = false;
  // It takes a minute, and the version before this one goes on meanwhile: what the owner decides in that minute counts too.
  for (let known = await decided(db), tries = 0; tries < 5; tries++) {
    changed = (await put(db, ready, known, now)) || changed;
    const since = await decided(db);
    if (JSON.stringify([...since]) === JSON.stringify([...known])) break;
    known = since;
  }
  return changed;
}

async function put(db: Database, ready: Ready[], known: Decided, now: number): Promise<boolean> {
  const all = ready.map(({ id, quiz }, i) => ({ id, quiz: withDecided(quiz, known, isGeneral(id)), position: 100 + i, at: now }));
  const mark = new Bun.CryptoHasher("sha256").update(all.map((r) => `${r.id} ${r.position} ${written(r.quiz)}`).join("\n")).digest("hex").slice(0, 16);
  if ((await db.prepare("SELECT value FROM site WHERE key = 'ready'").first<{ value: string }>())?.value === mark) return false;
  for (let from = 0; from < all.length; from += PART) {
    const part = `[${all.slice(from, from + PART).map(({ quiz, ...r }) => `${JSON.stringify(r).slice(0, -1)},"quiz":${written(quiz)}}`).join(",")}]`;
    await db.batch(PUT.map((sql) => db.prepare(sql).bind(part)));
  }
  const forgotten = !ready.some(({ id }) => id.startsWith("eb-"));
  await db.batch([
    // No longer made. Only by the ids that are ours: one that a former owner of the site made has no owner either, and may be as untouched.
    db.prepare(`DELETE FROM quiz WHERE ${UNTOUCHED} AND (id LIKE 'rc-%'${forgotten ? "" : " OR id LIKE 'eb-%'"} OR id = ANY(?::text[])) AND NOT (id = ANY(?::text[]))`).bind(Object.keys(GONE), all.map((r) => r.id)),
    db.prepare("INSERT INTO site (key, value) VALUES ('ready', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(mark),
  ]);
  return true;
}

/** Whether any ready quiz here is from ebiblia.pro: then the page names them. By what is online, as a version that came without their setting leaves those. */
export const hasEbiblia = async (db: Database) => Boolean(await db.prepare("SELECT id FROM quiz WHERE id >= 'eb-' AND id < 'eb.' LIMIT 1").first());
