import { TELLING } from "../shared/limits";
import type { Order, Sort } from "../shared/protocol";

/** What a game adds to its quiz: that it is played, and once its last question is over, its average in thousandths of right answers. */
export interface Counted { games: 0 | 1; score: number | null }

/** One row written for each, so two for a game: the free plan lets all the sites of an account write 100,000 a day together. */
export async function countPlay(db: D1Database, quizId: string, { games, score }: Counted) {
  await db.prepare(
    `INSERT INTO play (quiz_id, games, ended, score) SELECT id, ?2, ?3, ?4 FROM quiz WHERE id = ?1
     ON CONFLICT (quiz_id) DO UPDATE SET games = games + excluded.games, ended = ended + excluded.ended, score = score + excluded.score`,
  ).bind(quizId, games, score === null ? 0 : 1, score ?? 0).run();
}

/** A public quiz as the lists are put in order by, with none of its questions. */
export interface OnShelf { id: string; theme: string | null; about: string | null; games: number; ended: number; score: number }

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
  return { ids: all.map((q) => q.id), told: {} };
}
