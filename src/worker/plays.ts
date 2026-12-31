import type { Database } from "../host/db";
import { TELLING } from "../shared/limits";
import type { Order, Sort, Way } from "../shared/protocol";

/** What a game adds to its quiz: that it is played, and once its last question is over, its average in thousandths of right answers. */
export interface Counted { games: 0 | 1; score: number | null }

/** What games write while others are being written waits, and goes with the rest of it: when a thousand people start to play, that is some writes and not hundreds, one behind the other. */
function together<T>(write: (db: Database, all: Map<string, T>) => Promise<unknown>, join: (was: T, next: T) => T) {
  const waiting = new WeakMap<Database, { all: Map<string, T>; done: Promise<void> }>();
  let last: Promise<unknown> = Promise.resolve();
  return async (db: Database, key: string, next: T): Promise<void> => {
    let group = waiting.get(db);
    if (!group) {
      const all = new Map<string, T>();
      const done = last.then(async () => (waiting.delete(db), void (await write(db, all))));
      last = done.catch(() => {});
      waiting.set(db, (group = { all, done }));
    }
    const was = group.all.get(key);
    group.all.set(key, was ? join(was, next) : next);
    return group.done;
  };
}
/** JSON.stringify leaves out what is undefined, and null stays. */
const list = <T>(all: Map<string, T>) => JSON.stringify([...all].map(([key, one]) => ({ key, ...one })));

interface Sum { games: number; ended: number; score: number }
const sums = together<Sum>((db, all) => db.prepare(
  `INSERT INTO play (quiz_id, games, ended, score) SELECT quiz.id, new.games, new.ended, new.score FROM json_to_recordset(?1::json) AS new (key TEXT, games INT, ended INT, score INT) JOIN quiz ON quiz.id = new.key
   ON CONFLICT (quiz_id) DO UPDATE SET games = play.games + excluded.games, ended = play.ended + excluded.ended, score = play.score + excluded.score`,
).bind(list(all)).run(), (a, b) => ({ games: a.games + b.games, ended: a.ended + b.ended, score: a.score + b.score }));
export const countPlay = (db: Database, quizId: string, { games, score }: Counted) => sums(db, quizId, { games, ended: Number(score !== null), score: score ?? 0 });

/** One game in the history that the site's owner sees. Of its players, only how many answered something. */
export interface Note {
  id: string; quizId: string; way: Way; began: number; players: number; seen: number; questions: number; score: number | null;
  /** Played to its last question, stopped before it by whoever ran it, or left by everyone. Not yet: it goes on. */
  end?: { at: number; how: "finished" | "stopped" | "left" };
}
const notes = together<Note>((db, all) => db.prepare(
  `INSERT INTO game (id, quiz_id, way, began, ended, how, players, seen, questions, score)
   SELECT new.id, quiz.id, new.way, new.began, (new."end" ->> 'at')::bigint, new."end" ->> 'how', new.players, new.seen, new.questions, new.score
   FROM json_to_recordset(?1::json) AS new (id TEXT, "quizId" TEXT, way TEXT, began BIGINT, players INT, seen INT, questions INT, score INT, "end" JSON) LEFT JOIN quiz ON quiz.id = new."quizId"
   ON CONFLICT (id) DO UPDATE SET ended = coalesce(excluded.ended, game.ended), how = coalesce(excluded.how, game.how), players = greatest(excluded.players, game.players),
     seen = greatest(excluded.seen, game.seen), score = CASE WHEN excluded.ended IS NULL THEN game.score ELSE excluded.score END`,
).bind(list(all)).run(), (a, b) => ({ ...(b.end ? b : a.end ? a : b), players: Math.max(a.players, b.players), seen: Math.max(a.seen, b.seen) }));
/** Once as the game begins and once as it ends, whichever of the two comes to the database first. */
export const noteGame = (db: Database, note: Note) => notes(db, note.id, note);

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
