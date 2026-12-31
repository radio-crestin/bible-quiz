import { eq, sql } from "drizzle-orm";
import { game, play, quiz } from "../db/schema";
import type { Database } from "../host/db";
import { TELLING } from "../shared/limits";
import type { Order, Sort, Way } from "../shared/protocol";

const { placeholder: place } = sql;

/** What a game adds to its quiz: that it is played, and once its last question is over, its average in thousandths of right answers. */
export interface Counted { games: 0 | 1; score: number | null }

export async function countPlay(db: Database, quizId: string, { games, score }: Counted) {
  const more = (name: string) => sql<number>`${place(name)}::int`.as(name);
  await db.write((orm) => db.often("count a play", (orm) => orm.insert(play)
    .select(orm.select({ quizId: quiz.id, games: more("games"), ended: more("ended"), score: more("score") }).from(quiz).where(eq(quiz.id, place("quizId"))))
    .onConflictDoUpdate({ target: play.quizId, set: { games: sql`${play.games} + excluded.games`, ended: sql`${play.ended} + excluded.ended`, score: sql`${play.score} + excluded.score` } }),
  { quizId, games, ended: score === null ? 0 : 1, score: score ?? 0 }, orm));
}

/** One game in the history that the site's owner sees. Of its players, only how many answered something. */
export interface Note {
  id: string; quizId: string; way: Way; began: number; players: number; seen: number; questions: number; score: number | null;
  /** Played to its last question, stopped before it by whoever ran it, or left by everyone. Not yet: it goes on. */
  end?: { at: number; how: "finished" | "stopped" | "left" };
}
/** Once as the game begins and once as it ends, whichever of the two comes to the database first. */
export async function noteGame(db: Database, { id, quizId, way, began, players, seen, questions, score, end }: Note) {
  await db.write((orm) => db.often("note a game", (orm) => orm.insert(game)
    .values({
      id: place("id"), quizId: sql`(SELECT ${quiz.id} FROM ${quiz} WHERE ${quiz.id} = ${place("quizId")})`, way: place("way"), began: place("began"), ended: place("ended"), how: place("how"),
      players: place("players"), seen: place("seen"), questions: place("questions"), score: place("score"),
    }).onConflictDoUpdate({
      target: game.id,
      set: {
        ended: sql`coalesce(excluded.ended, ${game.ended})`, how: sql`coalesce(excluded.how, ${game.how})`, players: sql`greatest(excluded.players, ${game.players})`,
        seen: sql`greatest(excluded.seen, ${game.seen})`, score: sql`CASE WHEN excluded.ended IS NULL THEN ${game.score} ELSE excluded.score END`,
      },
    }), { id, quizId, way, began, ended: end?.at ?? null, how: end?.how ?? null, players, seen, questions, score }, orm));
}

/** A public quiz as the lists are put in order by, with none of its questions. */
export interface OnShelf { id: string; theme: string | null; about: string | null; questions: number; games: number; ended: number; score: number }

const average = (q: OnShelf) => q.score / q.ended;
function mixed<T>(some: T[]): T[] {
  const all = [...some];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all;
}

/** Those equal in what they are sorted by stay mixed. The hardest are only those played often enough to tell. */
export function inOrder(some: OnShelf[], sort: Sort): Omit<Order, "some"> {
  const all = mixed(some);
  if (sort === "played") {
    all.sort((a, b) => b.games - a.games);
    return { ids: all.map((q) => q.id), told: Object.fromEntries(all.filter((q) => q.games).map((q) => [q.id, q.games])) };
  }
  if (sort === "hardest") {
    const known = all.filter((q) => q.ended >= TELLING).sort((a, b) => average(a) - average(b) || b.ended - a.ended);
    return { ids: known.map((q) => q.id), told: Object.fromEntries(known.map((q) => [q.id, Math.round(average(q) / 10)])), early: all.length - known.length };
  }
  // The general ones are few among very many: they come near the beginning, a few places apart.
  const rest = all.filter((q) => q.theme !== "general");
  if (rest.length) all.filter((q) => q.theme === "general").forEach((q, i) => rest.splice(3 * i + Math.floor(Math.random() * 3), 0, q));
  return { ids: (rest.length ? rest : all).map((q) => q.id), told: {} };
}
