import { count, desc, eq, sql } from "drizzle-orm";
import { opinion, quiz } from "../db/schema";
import type { Database } from "../host/db";
import { LIMITS } from "../shared/limits";
import type { Way } from "../shared/protocol";
import type { Text } from "../shared/text";
import { PAGE, type Some } from "./admin";

/** What a player said at the end of a game: how it seemed to them, and what would make it better. */
export interface Said { liked?: string; better?: string }
/** The same as the owner reads it. `title`: of its quiz, where there still is one; `quizId` tells questions at random. */
export interface Opinion { id: string; at: number; way: Way; quizId: string; title: Text | null; liked: string | null; better: string | null }

/** What somebody typed, as one line. */
export const inOneLine = (typed: string, most: number) => typed.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, most);

/** Kept with no trace of who wrote it. `from`: the game, and a key that only this player's own browser can make again, so that the second answer joins the first. */
export async function keepOpinion(db: Database, from: { id: string; quizId: string; way: Way }, { liked, better }: Said, now = Date.now()): Promise<boolean> {
  const clean = (typed?: string) => (typed === undefined ? undefined : inOneLine(typed, LIMITS.opinion) || undefined), said = { liked: clean(liked), better: clean(better) };
  if (!said.liked && !said.better) return false;
  await db.write((db) => db.insert(opinion).values({ ...from, at: now, ...said }).onConflictDoUpdate({ target: opinion.id, set: said }));
  return true;
}

/** The newest first. */
export async function opinions({ read }: Database, from = 0): Promise<Some<Opinion>> {
  const [found, [total]] = await Promise.all([
    read.select({ id: opinion.id, at: opinion.at, way: opinion.way, quizId: opinion.quizId, title: sql<string | null>`${quiz.card}::json ->> 'title'`, liked: opinion.liked, better: opinion.better })
      .from(opinion).leftJoin(quiz, eq(quiz.id, opinion.quizId)).orderBy(desc(opinion.at), opinion.id).limit(PAGE).offset(from),
    read.select({ n: count() }).from(opinion),
  ]);
  return { some: found.map((r) => ({ ...r, title: r.title && JSON.parse(r.title) })), total: total!.n };
}
