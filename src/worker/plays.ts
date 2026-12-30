import type { Database } from "../host/db";
import { TELLING } from "../shared/limits";
import type { Order, Sort, Way } from "../shared/protocol";

/** What a game adds to its quiz: that it is played, and once its last question is over, its average in thousandths of right answers. */
export interface Counted { games: 0 | 1; score: number | null }

export async function countPlay(db: Database, quizId: string, { games, score }: Counted) {
  await db.prepare(
    `INSERT INTO play (quiz_id, games, ended, score) SELECT id, ?2::int, ?3::int, ?4::int FROM quiz WHERE id = ?1
     ON CONFLICT (quiz_id) DO UPDATE SET games = play.games + excluded.games, ended = play.ended + excluded.ended, score = play.score + excluded.score`,
  ).bind(quizId, games, score === null ? 0 : 1, score ?? 0).run();
}

/** One game in the history that the site's owner sees. Of its players, only how many answered something. */
export interface Note {
  id: string; quizId: string; way: Way; began: number; players: number; seen: number; questions: number; score: number | null;
  /** Played to its last question, stopped before it by whoever ran it, or left by everyone. Not yet: it goes on. */
  end?: { at: number; how: "finished" | "stopped" | "left" };
}
/** Once as the game begins and once as it ends, whichever of the two comes to the database first. */
export async function noteGame(db: Database, { id, quizId, way, began, players, seen, questions, score, end }: Note) {
  await db.prepare(
    `INSERT INTO game (id, quiz_id, way, began, ended, how, players, seen, questions, score)
     VALUES (?1, (SELECT id FROM quiz WHERE id = ?2), ?3, ?4::bigint, ?5::bigint, ?6, ?7::int, ?8::int, ?9::int, ?10::int)
     ON CONFLICT (id) DO UPDATE SET ended = coalesce(excluded.ended, game.ended), how = coalesce(excluded.how, game.how), players = greatest(excluded.players, game.players),
       seen = greatest(excluded.seen, game.seen), score = CASE WHEN excluded.ended IS NULL THEN game.score ELSE excluded.score END`,
  ).bind(id, quizId, way, began, end?.at ?? null, end?.how ?? null, players, seen, questions, score).run();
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
