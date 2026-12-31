/**
 * What an owner notes for themselves about a question. Only the addresses under /api/admin read this table, and no quiz has any of it inside:
 * so nothing that gives a quiz to somebody can give a note away. Who asks is checked before any of it: index.ts.
 */
import { count, desc, eq, sql } from "drizzle-orm";
import { doubt, questionNote as notes, questionSearch, quiz } from "../db/schema";
import type { Database } from "../host/db";
import type { Question } from "../shared/quiz";
import type { Text } from "../shared/text";
import { PAGE, type Some } from "./admin";
import { Refused } from "./quizzes";

export interface Noted { said: string; at: number }
/** By the question's id. */
export type Notes = Record<string, Noted>;
/** `quiz`: one that has the question now. Null: none does any more, and `question` is then how it was last known among those in doubt, if it was there. */
export interface NotedQuestion extends Noted { id: string; question: Question | null; quiz: { id: string; title: Text } | null }

export class OwnerNotes {
  constructor(private readonly db: Database) {}

  async all(): Promise<Notes> {
    const found = await this.db.read.select({ id: notes.question, said: notes.said, at: notes.at }).from(notes);
    return Object.fromEntries(found.map(({ id, ...note }) => [id, note]));
  }

  /** With their questions, the last written first. */
  async list({ from = 0 }: { from?: number } = {}): Promise<Some<NotedQuestion>> {
    const { read } = this.db;
    // First the quiz where it was written, then a public one that has it.
    const has = sql`(SELECT q.id, q.card::json ->> 'title' AS title, s::text AS asked FROM ${quiz} q, json_array_elements(q.data::json -> 'slides') s
      WHERE q.id IN (${notes.quizId}, (SELECT ${questionSearch.quizId} FROM ${questionSearch} WHERE ${questionSearch.id} = ${notes.question})) AND s ->> 'id' = ${notes.question} ORDER BY q.id IS DISTINCT FROM ${notes.quizId} LIMIT 1) h`;
    const [found, [total]] = await Promise.all([
      read.select({
        id: notes.question, said: notes.said, at: notes.at, quiz: sql<string | null>`h.id`, title: sql<string | null>`h.title`,
        asked: sql<string | null>`coalesce(h.asked, ${doubt.became}, ${doubt.was})`,
      }).from(notes).leftJoinLateral(has, sql`true`).leftJoin(doubt, eq(doubt.question, notes.question)).orderBy(desc(notes.at), notes.question).limit(PAGE).offset(from),
      read.select({ n: count() }).from(notes),
    ]);
    return { some: found.map(({ quiz, title, asked, ...note }) => ({ ...note, question: asked === null ? null : JSON.parse(asked), quiz: quiz === null ? null : { id: quiz, title: JSON.parse(title!) } })), total: total!.n };
  }

  /** Nothing said takes the note away. `was`: what the owner saw there, so that what another window wrote meanwhile isn't lost unseen. */
  async write({ id, quiz: at, said, was }: { id: string; quiz?: string; said: string; was: string }, now = Date.now()): Promise<Noted | null> {
    return this.db.write(async (db) => {
      const [there] = await db.select({ said: notes.said, at: notes.at }).from(notes).where(eq(notes.question, id));
      if ((there?.said ?? "") === said) return there ?? null;
      if ((there?.said ?? "") !== was) throw new Refused("changed");
      if (!said) {
        await db.delete(notes).where(eq(notes.question, id));
        return null;
      }
      const [place] = at ? await db.select({ id: quiz.id }).from(quiz).where(eq(quiz.id, at)) : [];
      const note = { said, at: now, ...(place && { quizId: place.id }) };
      await db.insert(notes).values({ question: id, ...note }).onConflictDoUpdate({ target: notes.question, set: note });
      return { said, at: now };
    });
  }
}
