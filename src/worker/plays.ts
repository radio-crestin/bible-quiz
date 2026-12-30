import type { Database } from "../host/db";
import { TELLING } from "../shared/limits";
import type { Order, Sort } from "../shared/protocol";

/** What a game adds to its quiz: that it is played, and once its last question is over, its average in thousandths of right answers. */
export interface Counted { games: 0 | 1; score: number | null }

interface Waiting { quizzes: Map<string, { games: number; ended: number; score: number }>; done: Promise<void> }
const waiting = new WeakMap<Database, Waiting>();
let last: Promise<unknown> = Promise.resolve();

/** Games that begin or end while others are being written go together, after them: when a thousand people start to play, that is some writes and not hundreds. */
export async function countPlay(db: Database, quizId: string, { games, score }: Counted): Promise<void> {
  let next = waiting.get(db);
  if (!next) {
    const quizzes: Waiting["quizzes"] = new Map();
    const done = last.then(() => (waiting.delete(db), write(db, quizzes)));
    last = done.catch(() => {});
    waiting.set(db, (next = { quizzes, done }));
  }
  const sum = next.quizzes.get(quizId) ?? { games: 0, ended: 0, score: 0 };
  next.quizzes.set(quizId, { games: sum.games + games, ended: sum.ended + Number(score !== null), score: sum.score + (score ?? 0) });
  return next.done;
}

const write = async (db: Database, quizzes: Waiting["quizzes"]) => void (await db.prepare(
  `INSERT INTO play (quiz_id, games, ended, score) SELECT id, (sums ->> 'games')::int, (sums ->> 'ended')::int, (sums ->> 'score')::int FROM json_each(?1::json) AS new (quiz_id, sums) JOIN quiz ON quiz.id = new.quiz_id
   ON CONFLICT (quiz_id) DO UPDATE SET games = play.games + excluded.games, ended = play.ended + excluded.ended, score = play.score + excluded.score`,
).bind(JSON.stringify(Object.fromEntries(quizzes))).run());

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
