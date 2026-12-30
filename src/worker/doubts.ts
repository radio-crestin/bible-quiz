import type { Database } from "../host/db";
import { type Question, question as questionSchema } from "../shared/quiz";
import { slideProblems } from "../shared/check";
import { type Text } from "../shared/text";
import type { Viewer } from "./auth";
import { Refused } from "./quizzes";
import { type Place, Reports, oneByOne, sameQuestion } from "./reports";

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
  const some = JSON.stringify(all.map((d, position) => ({ question: d.id, position, doubt: JSON.stringify(d) })));
  await db.batch([
    db.prepare("DELETE FROM doubt WHERE decision IS NULL AND NOT (question = ANY(?::text[]))").bind(all.map((d) => d.id)),
    db.prepare(
      `INSERT INTO doubt (question, position, doubt) SELECT v ->> 'question', (v ->> 'position')::int, v ->> 'doubt' FROM json_array_elements(?::json) v
       ON CONFLICT (question) DO UPDATE SET position = excluded.position, doubt = excluded.doubt WHERE doubt.decision IS NULL`,
    ).bind(some),
  ]);
}

/** The site's own public quizzes that have it. A question that is in none of them is nobody's trouble. */
const IN = "FROM quiz_search s JOIN quiz q ON q.id = s.id WHERE q.owner_id IS NULL AND s.asks @> ARRAY[d.question]";

/** What the site's owner sees of them and decides. Who asks is checked before any of it: index.ts. */
export class DoubtsDesk {
  constructor(private readonly db: Database, private readonly viewer: Viewer | null) {}

  static async count(db: Database): Promise<number> {
    return (await db.prepare(`SELECT count(*) AS n FROM doubt d WHERE d.decision IS NULL AND EXISTS (SELECT 1 ${IN})`).first<{ n: number }>())!.n;
  }

  async list(): Promise<Doubts> {
    const [open, settled] = await this.db.batch<Record<string, any>>([
      this.db.prepare(
        `SELECT d.doubt, h.quiz, h.quizzes, (SELECT s::text FROM quiz q, json_array_elements(q.data::json -> 'slides') s WHERE q.id = h.quiz AND s ->> 'id' = d.question LIMIT 1) AS asked
         FROM doubt d CROSS JOIN LATERAL (SELECT min(s.id) AS quiz, count(*) AS quizzes ${IN}) h WHERE d.decision IS NULL AND h.quizzes > 0 ORDER BY d.position`,
      ),
      this.db.prepare("SELECT question AS id, decision, decided_at AS at, was, became FROM doubt WHERE decision IS NOT NULL ORDER BY decided_at DESC, question"),
    ]);
    return {
      open: open!.results.map((r) => ({ ...(JSON.parse(r.doubt) as Doubt), question: JSON.parse(r.asked), quiz: r.quiz, quizzes: r.quizzes })),
      settled: settled!.results.map((r) => ({ id: r.id, decision: r.decision, at: r.at, was: JSON.parse(r.was), became: r.became && JSON.parse(r.became) })),
    };
  }

  /** `was` is the question as the owner saw it, `own` their words for "written". Gives how many quizzes changed. */
  async decide(id: string, decision: Decision, was: Question, own?: unknown): Promise<{ quizzes: number }> {
    let now: Question | null = null;
    if (decision === "written") {
      const parsed = questionSchema.safeParse(own);
      if (!parsed.success) throw new Refused("invalid", parsed.error.issues[0]!.message);
      if (slideProblems(parsed.data).length) throw new Refused("problems");
      now = parsed.data;
    }
    return oneByOne(async () => {
      const one = (await this.list()).open.find((d) => d.id === id);
      // Decided meanwhile, in another window; or the question is not the one they read.
      if (!one || !sameQuestion(one.question, was)) throw new Refused("changed");
      if (decision === "taken") now = one.proposal;
      const { quizzes, places } = decision === "kept" ? { quizzes: 0, places: [] } : await new Reports(this.db, this.viewer).change(one.quiz, one.question, now);
      await this.db.prepare("UPDATE doubt SET decision = ?2, decided_at = ?3::bigint, was = ?4, became = ?5, places = ?6 WHERE question = ?1")
        .bind(id, decision, Date.now(), JSON.stringify(one.question), now && JSON.stringify(now), JSON.stringify(places)).run();
      return { quizzes };
    });
  }

  /** Takes a decision back: the question is again as it was, and waits again if it was on the list. */
  async undo(id: string): Promise<void> {
    await oneByOne(async () => {
      const row = await this.db.prepare("SELECT decision, became, places FROM doubt WHERE question = ? AND decision IS NOT NULL").bind(id).first<{ decision: Decision; became: string | null; places: string | null }>();
      if (!row) throw new Refused("changed");
      const places = JSON.parse(row.places ?? "[]") as Place[];
      if (places.length) await new Reports(this.db, this.viewer).putBack(places, row.became ? (JSON.parse(row.became) as Question) : null);
      await this.db.batch([
        this.db.prepare("DELETE FROM doubt WHERE question = ? AND doubt IS NULL").bind(id),
        this.db.prepare("UPDATE doubt SET decision = NULL, decided_at = NULL, was = NULL, became = NULL, places = NULL WHERE question = ?").bind(id),
      ]);
    });
  }
}
