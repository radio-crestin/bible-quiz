import { type SQL, and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { doubt, quiz, quizSearch } from "../db/schema";
import { type Database, list } from "../host/db";
import type { Question } from "../shared/quiz";
import type { Text } from "../shared/text";
import type { Viewer } from "./auth";
import { Refused } from "./quizzes";
import { type Place, Reports, oneByOne, proper, sameQuestion } from "./reports";

/** What is wrong with a question: its marked answer, another answer that is right too, or only how it is worded. */
export type Kind = "wrong" | "another" | "wording";
export interface Doubt { id: string; kind: Kind; why: Text; proposal: Question }
export const DECISIONS = ["taken", "written", "kept", "out"] as const;
export type Decision = (typeof DECISIONS)[number];

/** One that waits for the owner. `quiz`: one of the site's quizzes that has it; `quizzes`: how many do. */
export interface Open extends Doubt { question: Question; quiz: string; quizzes: number }
/** `was` and `became`: the question before it was decided and since. */
export interface Settled { id: string; decision: Decision; at: number; was: Question; became: Question | null }
export interface Doubts { open: Open[]; settled: Settled[] }

/** Puts the list of doubts in the database. One that the owner has decided stays decided, whatever a new list says of it. */
export async function putDoubts(db: Database, all: Doubt[]): Promise<void> {
  const ids = all.map((d) => d.id);
  await db.write(async (db) => {
    await db.delete(doubt).where(and(isNull(doubt.decision), sql`NOT (${doubt.question} = ANY(${list(ids)}::text[]))`));
    if (all.length) await db.insert(doubt).values(all.map((d, position) => ({ question: d.id, position, doubt: JSON.stringify(d) })))
      .onConflictDoUpdate({ target: doubt.question, set: { position: sql`excluded.position`, doubt: sql`excluded.doubt` }, setWhere: isNull(doubt.decision) });
  });
}

/** The site's own public quizzes that have it, but for the general ones, which draw others for each game. A question that is in none of them is nobody's trouble. */
const inOurs = (what: SQL) => sql`(SELECT ${what} FROM ${quizSearch} s JOIN ${quiz} q ON q.id = s.id WHERE q.owner_id IS NULL AND s.id NOT LIKE 'rc-general-%' AND s.asks @> ARRAY[${doubt.question}])`;

/** What the site's owner sees of them and decides. Who asks is checked before any of it: index.ts. */
export class DoubtsDesk {
  constructor(private readonly db: Database, private readonly viewer: Viewer | null) {}

  static async count(db: Database): Promise<number> {
    return (await db.read.select({ n: sql<number>`count(*)` }).from(doubt).where(and(isNull(doubt.decision), sql`EXISTS ${inOurs(sql`1`)}`)))[0]!.n;
  }

  async list(): Promise<Doubts> {
    const { read } = this.db, has = sql`${inOurs(sql`min(s.id) AS quiz, count(*) AS quizzes`)} h`;
    const [open, settled] = await Promise.all([
      read.select({
        doubt: doubt.doubt, quiz: sql<string>`h.quiz`, quizzes: sql<number>`h.quizzes`,
        asked: sql<string>`(SELECT s::text FROM ${quiz} q, json_array_elements(q.data::json -> 'slides') s WHERE q.id = h.quiz AND s ->> 'id' = ${doubt.question} LIMIT 1)`,
      }).from(doubt).crossJoinLateral(has).where(and(isNull(doubt.decision), sql`h.quizzes > 0`)).orderBy(doubt.position),
      read.select({ id: doubt.question, decision: doubt.decision, at: doubt.decidedAt, was: doubt.was, became: doubt.became }).from(doubt).where(isNotNull(doubt.decision)).orderBy(desc(doubt.decidedAt), doubt.question),
    ]);
    return {
      open: open.map((r) => ({ ...(JSON.parse(r.doubt!) as Doubt), question: JSON.parse(r.asked), quiz: r.quiz, quizzes: r.quizzes })),
      settled: settled.map((r) => ({ id: r.id, decision: r.decision!, at: r.at!, was: JSON.parse(r.was!), became: r.became && JSON.parse(r.became) })),
    };
  }

  /** `was` is the question as the owner saw it, `own` their words for "written". Gives how many quizzes changed. */
  async decide(id: string, decision: Decision, was: Question, own?: unknown): Promise<{ quizzes: number }> {
    let now = decision === "written" ? proper(own) : null;
    return oneByOne(async () => {
      const one = (await this.list()).open.find((d) => d.id === id);
      // Decided meanwhile, in another window; or the question is not the one they read.
      if (!one || !sameQuestion(one.question, was)) throw new Refused("changed");
      if (decision === "taken") now = one.proposal;
      const { quizzes, places } = decision === "kept" ? { quizzes: 0, places: [] } : await new Reports(this.db, this.viewer).change(one.quiz, one.question, now);
      await this.db.write((db) => db.update(doubt).set({ decision, decidedAt: Date.now(), was: JSON.stringify(one.question), became: now && JSON.stringify(now), places: JSON.stringify(places) }).where(eq(doubt.question, id)));
      return { quizzes };
    });
  }

  /** Takes a decision back: the question is again as it was, and waits again if it was on the list. */
  async undo(id: string): Promise<void> {
    await oneByOne(async () => {
      const [row] = await this.db.read.select({ became: doubt.became, places: doubt.places }).from(doubt).where(and(eq(doubt.question, id), isNotNull(doubt.decision)));
      if (!row) throw new Refused("changed");
      const places = JSON.parse(row.places ?? "[]") as Place[];
      if (places.length) await new Reports(this.db, this.viewer).putBack(places, row.became ? (JSON.parse(row.became) as Question) : null);
      await this.db.write(async (db) => {
        await db.delete(doubt).where(and(eq(doubt.question, id), isNull(doubt.doubt)));
        await db.update(doubt).set({ decision: null, decidedAt: null, was: null, became: null, places: null }).where(eq(doubt.question, id));
      });
    });
  }
}
