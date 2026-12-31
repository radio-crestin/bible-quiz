/**
 * The questions of the public quizzes that come closest to a subject, the best first: by where in the Bible they are from, what they are about, and which words are in the question,
 * in its verses (the whole Bible is in the table `verse`) or in the name and description of a public quiz that asks it. One question to the database, some milliseconds long.
 */
import { sql } from "drizzle-orm";
import { questionSearch, questionVerse, quizSearch, quiz as quizzes, verse } from "../db/schema";
import { type Database, list } from "../host/db";
import { BOOKS, chaptersIn, passage } from "../shared/bible";
import type { Text } from "../shared/text";
import { any, phrase, saying, wordsOf } from "./find";
import { type Known, withSource } from "./questions";
import { placeOf } from "./verses";

/** `tags`: names from tags.ts, `kind`: what the questions ask for (CATEGORIES), and no others then; `passages`: "Exodus 12", "Psalms 90:10-12", `words`: what a question or a verse may say, in either language. Each alone is enough; what has more of them comes before. */
export interface Subject { tags?: string[]; passages?: string[]; words?: string[]; kind?: string }
export type Sought = Known & { score: number };

/** What each thing in common is worth. A word is worth more the fewer questions have it: at most about 6 for one that a handful have. */
const WORTH = { tag: 6, passage: 7, chapter: 4, book: 2, inQuestion: 1, inVerse: 0.6, inQuiz: 0.5 };
/** Of all the words that a question has in common, the rarest counts whole and the others so much: two ways to say the same are not twice as close. */
const MORE_WORDS = 0.25;
/** Of those that come equally close other ones are taken each time, so that the same wish brings another quiz. */
const CHANCE = 1.5;
const EVERY = 12_000; // about how many questions there are

/** From one verse to another, as numbers: chapter and verse, both ends. A whole book also has the questions that name no more than the book. */
function spans(passages: string[]) {
  const all: [from: number, first: number, to: number, last: number, worth: number][] = [];
  for (const said of passages) {
    const at = passage(said);
    for (const name of at?.books ?? []) {
      const book = BOOKS.findIndex(([ro]) => ro === name), [from, to] = at!.chapters ?? [0, chaptersIn(book)], [first, last] = at!.verses ?? [0, 999];
      all.push([placeOf(book, from) / 1000, first, placeOf(book, Math.min(to, chaptersIn(book))) / 1000, last, at!.verses ? WORTH.passage : at!.chapters ? WORTH.chapter : WORTH.book]);
    }
  }
  return all;
}

/** `not`: questions that must not come. `kind` is one of ours, never what somebody typed. */
export async function seek(db: Database, { tags = [], passages = [], words = [], kind }: Subject, count: number, not: Iterable<string> = []): Promise<Sought[]> {
  const about = any(tags.map((tag) => phrase(`xqx ${tag} xqx`, "D")).filter(Boolean)), places = spans(passages);
  const said = [...new Set(words)].flatMap((w) => (saying(w, "") ? [{ question: saying(w, "ABD"), verse: saying(w, ""), quiz: saying(w, "ABC") }] : []));
  const every = about === "()" && !places.length && !said.length;
  if (every && !kind) return [];
  const column = (n: number, type: string) => sql`${list(places.map((p) => p[n]!))}::${sql.raw(type)}[]`;
  const hits = sql`(
    WITH asked AS (SELECT * FROM unnest(${list(said.map((s) => s.question))}::text[]::tsquery[], ${list(said.map((s) => s.verse))}::text[]::tsquery[], ${list(said.map((s) => s.quiz))}::text[]::tsquery[]) WITH ORDINALITY AS a (question, verse, quiz, i)),
    by_word AS (
      SELECT i, ${WORTH.inQuestion}::float AS worth, s.n FROM asked JOIN ${questionSearch} s ON s.words @@ asked.question
      UNION ALL
      SELECT DISTINCT i, ${WORTH.inVerse}::float, q.n FROM asked JOIN ${verse} v ON v.words @@ asked.verse JOIN ${questionVerse} q ON q.chapter = v.at / 1000 AND v.at % 1000 BETWEEN q.first AND q.last AND q.last < 999
      UNION ALL
      SELECT DISTINCT i, ${WORTH.inQuiz}::float, s.n FROM asked JOIN ${quizSearch} z ON z.words @@ asked.quiz CROSS JOIN LATERAL unnest(z.asks) AS ask (id) JOIN ${questionSearch} s ON s.id = ask.id
    )
    SELECT n, ${1 - MORE_WORDS}::float * max(score) + ${MORE_WORDS}::float * sum(score) AS score FROM (SELECT n, worth * ln(1 + ${EVERY}::float / count(*) OVER (PARTITION BY i, worth)) AS score FROM by_word) AS weighed GROUP BY n
    UNION ALL
    SELECT s.n, ${WORTH.tag}::float FROM ${questionSearch} s WHERE ${every ? sql`true` : about === "()" ? sql`false` : sql`s.words @@ ${about}::tsquery`}
    UNION ALL
    SELECT q.n, max(p.worth) FROM unnest(${column(0, "int")}, ${column(1, "int")}, ${column(2, "int")}, ${column(3, "int")}, ${column(4, "float")}) AS p (a, first, b, last, worth)
      JOIN ${questionVerse} q ON q.chapter BETWEEN p.a AND p.b AND (q.chapter > p.a OR q.last >= p.first) AND (q.chapter < p.b OR q.first <= p.last) GROUP BY q.n
  ) AS hits`;
  const others = sql`hits.n NOT IN (SELECT s.n FROM ${questionSearch} s WHERE s.id = ANY(${list([...not])}::text[]))`;
  const best = db.read.select({ n: sql<number>`hits.n`.as("hit"), score: sql<number>`sum(hits.score)`.as("score"), order: sql<number>`sum(hits.score) + random() * ${CHANCE}`.as("order") }).from(hits)
    .where(kind ? sql`${others} AND hits.n IN (SELECT s.n FROM ${questionSearch} s WHERE s.words @@ ${`'xq${kind}':D`}::tsquery)` : others).groupBy(sql`hits.n`).orderBy(sql`3 DESC`).limit(count).as("best");
  const rows = await db.read.select({ id: questionSearch.id, score: best.score, slide: sql<string>`(${quizzes.data}::json -> 'slides' -> ${questionSearch.nth})::text`, source: sql<string | null>`(${quizzes.data}::json -> 'source')::text` })
    .from(best).innerJoin(questionSearch, sql`${questionSearch.n} = ${best.n}`).innerJoin(quizzes, sql`${quizzes.id} = ${questionSearch.quizId} AND ${quizzes.public} = 1`).orderBy(sql`${best.order} DESC`);
  return rows.map((row) => ({ ...withSource(row), score: row.score }));
}

/** The questions of the public quizzes with just this name, in either language. A quiz that somebody made of our questions may have changed them: here they are as they are with us. */
export async function named(db: Database, name: string): Promise<string[]> {
  const words = phrase(name, "A");
  if (!words) return [];
  const rows = await db.read.select({ title: sql<string>`${quizzes.card}::json ->> 'title'`, asks: quizSearch.asks }).from(quizSearch).innerJoin(quizzes, sql`${quizzes.id} = ${quizSearch.id} AND ${quizzes.public} = 1`).where(sql`${quizSearch.words} @@ ${words}::tsquery`).limit(200);
  const same = (said: string) => wordsOf(said).join(" ") === wordsOf(name).join(" ");
  return [...new Set(rows.filter(({ title }) => { const { ro, en } = JSON.parse(title) as Text; return same(ro) || same(en); }).flatMap(({ asks }) => asks))];
}
/** These questions, as they are in the public quizzes; one that is in none is left out. */
export async function these(db: Database, ids: string[]): Promise<Known[]> {
  const rows = await db.read.select({ id: questionSearch.id, slide: sql<string>`(${quizzes.data}::json -> 'slides' -> ${questionSearch.nth})::text`, source: sql<string | null>`(${quizzes.data}::json -> 'source')::text` })
    .from(questionSearch).innerJoin(quizzes, sql`${quizzes.id} = ${questionSearch.quizId} AND ${quizzes.public} = 1`).where(sql`${questionSearch.id} = ANY(${list(ids)}::text[])`);
  return rows.map(withSource);
}
