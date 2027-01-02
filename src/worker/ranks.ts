/** How hard each of the site's own questions is: what we think of it, corrected by how people really answer it. The more of them there are, the less our own word counts. */
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { questionPlay, questionRank, questionSearch, quiz as quizzes, site } from "../db/schema";
import { type Database, list } from "../host/db";
import type { Part } from "../shared/parts";
import { EASE, FROM, type Level, type QuestionFacts, type QuestionOrder, SURE } from "../shared/ranks";
import type { Text } from "../shared/text";
import { PAGE, type Some } from "./admin";
import { matching } from "./find";

export type { Level };
export interface QuestionRank { question: string; part: Part | null; level: Level }

const AT_ONCE = 2000;
/** Puts what comes with this version of the site in the database. False: it is there already. */
export async function putRanks(db: Database, all: QuestionRank[]): Promise<boolean> {
  const mark = new Bun.CryptoHasher("sha256").update(all.map((r) => `${r.question} ${r.part} ${r.level}`).join("\n")).digest("hex").slice(0, 16);
  if ((await db.read.select({ value: site.value }).from(site).where(eq(site.key, "ranks")))[0]?.value === mark) return false;
  await db.write(async (orm) => {
    for (let from = 0; from < all.length; from += AT_ONCE) await orm.insert(questionRank).values(all.slice(from, from + AT_ONCE)).onConflictDoUpdate({ target: questionRank.question, set: { part: sql`excluded.part`, level: sql`excluded.level` } });
    await orm.delete(questionRank).where(sql`NOT (${questionRank.question} = ANY(${list(all.map((r) => r.question))}::text[]))`);
    await orm.insert(site).values({ key: "ranks", value: mark }).onConflictDoUpdate({ target: site.key, set: { value: mark } });
    await orm.execute(sql`ANALYZE ${questionRank}`); // the database would else look for its rows as if there were none: a draw took 18 seconds
  });
  return true;
}

/** Our own word for it, as a share of right answers; `unknown`: of a question that nobody gave one, such as a new one of ebiblia.pro. */
const ours = sql`(CASE ${questionRank.level} WHEN 1 THEN ${EASE[1]}::float WHEN 3 THEN ${EASE[3]}::float ELSE ${EASE[2]}::float END)`;
const asked = sql<number>`coalesce(${questionPlay.asked}, 0)`, hits = sql<number>`coalesce(${questionPlay.hits}, 0)`;
/** In a question to the database that has both tables in it. The same as easeOf in src/shared/ranks.ts. */
export const easeIn = sql<number>`((${hits} + ${SURE} * ${ours}) / (${asked} + ${SURE}))::float`;
/** The same as levelOf: how hard it is in our three words, by both words together. */
export const levelIn = sql<Level>`(CASE WHEN ${easeIn} >= ${FROM[1]}::float THEN 1 WHEN ${easeIn} >= ${FROM[2]}::float THEN 2 ELSE 3 END)`;

/** Of the site's own questions among these: for how long they stay open. */
export async function easeFor(db: Database, ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {};
  const some = await db.read.select({ id: questionRank.question, ease: easeIn }).from(questionRank).leftJoin(questionPlay, eq(questionPlay.question, questionRank.question)).where(sql`${questionRank.question} = ANY(${list(ids)}::text[])`);
  return Object.fromEntries(some.map(({ id, ease }) => [id, ease]));
}

/** For Admin: every question of the ready quizzes, with how it was answered. `search`: words of the question. */
export async function questionFacts(db: Database, { order = "asked", from = 0, search = "", part }: { order?: QuestionOrder; from?: number; search?: string; part?: Part }): Promise<Some<QuestionFacts>> {
  const { read } = db, which = and(search.trim() ? sql`${questionSearch.words} @@ ${matching(search, "AB")}::tsquery` : undefined, part ? eq(questionRank.part, part) : undefined);
  const real = sql`(${hits}::float / nullif(${asked}, 0))`, by = { hard: [asc(easeIn)], easy: [desc(easeIn)], asked: [desc(asked)], off: [sql`abs(${real} - ${ours}) * least(${asked}, 20) DESC NULLS LAST`] }[order];
  const [some, [total]] = await Promise.all([
    read.select({
      id: questionRank.question, part: questionRank.part, level: questionRank.level, asked: asked.mapWith(Number), hits: hits.mapWith(Number), ease: easeIn.mapWith(Number),
      quizId: questionSearch.quizId, text: sql<string>`(${quizzes.data}::json -> 'slides' -> ${questionSearch.nth} -> 'text')::text`, title: sql<string>`${quizzes.card}::json ->> 'title'`,
    }).from(questionRank).innerJoin(questionSearch, eq(questionSearch.id, questionRank.question)).innerJoin(quizzes, eq(quizzes.id, questionSearch.quizId)).leftJoin(questionPlay, eq(questionPlay.question, questionRank.question))
      .where(which).orderBy(...by, questionRank.question).limit(PAGE).offset(from),
    read.select({ n: count() }).from(questionRank).innerJoin(questionSearch, eq(questionSearch.id, questionRank.question)).where(which),
  ]);
  return { some: some.map(({ quizId, text, title, ...one }) => ({ ...one, text: JSON.parse(text) as Text, quiz: { id: quizId, title: JSON.parse(title) as Text } })), total: total!.n };
}
