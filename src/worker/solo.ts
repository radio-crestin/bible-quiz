import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import { quiz, soloGame } from "../db/schema";
import type { Database } from "../host/db";
import type { SoloGame } from "../shared/results";
import type { Text } from "../shared/text";

/** The most games that one account keeps: the oldest make room. */
export const MOST_KEPT = 200;

/** A finished game played alone, as its room says it was: src/worker/room.ts. */
export interface Finished { id: string; quizId?: string; title: Text; score: number; hits: number; questions: number; at: number }

/** Keeps it with this account. False: another account has it already. */
export async function keepGame(db: Database, userId: string, { id, quizId, title, ...game }: Finished): Promise<boolean> {
  return db.write(async (db) => {
    const [there] = quizId ? await db.select({ id: quiz.id }).from(quiz).where(eq(quiz.id, quizId)).for("key share") : [];
    await db.insert(soloGame).values({ id, userId, quizId: there?.id, title: JSON.stringify(title), ...game }).onConflictDoNothing();
    const newest = db.select({ id: soloGame.id }).from(soloGame).where(eq(soloGame.userId, userId)).orderBy(desc(soloGame.at), soloGame.id).limit(MOST_KEPT);
    await db.delete(soloGame).where(and(eq(soloGame.userId, userId), notInArray(soloGame.id, newest)));
    const [kept] = await db.select({ by: soloGame.userId }).from(soloGame).where(eq(soloGame.id, id));
    return kept?.by === userId;
  });
}

/** What this account played alone, the last one first. A quiz that is not public any more has no page to go to. */
export async function keptGames(db: Database, userId: string): Promise<SoloGame[]> {
  const rows = await db.read.select({ id: soloGame.id, quizId: sql<string | null>`CASE WHEN ${quiz.public} = 1 THEN ${quiz.id} END`, title: soloGame.title, score: soloGame.score, hits: soloGame.hits, questions: soloGame.questions, at: soloGame.at })
    .from(soloGame).leftJoin(quiz, eq(quiz.id, soloGame.quizId)).where(eq(soloGame.userId, userId)).orderBy(desc(soloGame.at), soloGame.id);
  return rows.map(({ title, ...game }) => ({ ...game, title: JSON.parse(title) }));
}

/** One of them, or all. */
export const forgetGames = (db: Database, userId: string, id?: string) =>
  db.write((db) => db.delete(soloGame).where(and(eq(soloGame.userId, userId), id === undefined ? undefined : eq(soloGame.id, id))));
