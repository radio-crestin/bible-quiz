import { sql } from "drizzle-orm";
import { game, play, questionPlay, quiz } from "../db/schema";
import type { Database } from "../host/db";
import { TELLING } from "../shared/limits";
import type { Order, Sort, Way } from "../shared/protocol";

const { placeholder: place } = sql;

/** What a game adds to its quiz: that it is played, and once its last question is over, its average in thousandths of right answers. */
export interface Counted { games: 0 | 1; score: number | null }

/** What games write while others are being written waits, and goes with the rest of it: when a thousand people start to play, that is some writes and not hundreds, one behind the other. */
function together<T>(write: (db: Database, all: Map<string, T>) => Promise<unknown>, join: (was: T, next: T) => T) {
  const waiting = new WeakMap<Database, { all: Map<string, T>; done: Promise<void> }>(), last = new WeakMap<Database, Promise<unknown>>();
  return async (db: Database, key: string, next: T): Promise<void> => {
    let group = waiting.get(db);
    if (!group) {
      const all = new Map<string, T>();
      const done = (last.get(db) ?? Promise.resolve()).then(async () => (waiting.delete(db), void (await write(db, all))));
      last.set(db, done.catch(() => {}));
      waiting.set(db, (group = { all, done }));
    }
    const was = group.all.get(key);
    group.all.set(key, was ? join(was, next) : next);
    return group.done;
  };
}
/** JSON.stringify leaves out what is undefined, and null stays. */
const asRows = <T>(all: Map<string, T>) => ({ all: JSON.stringify([...all].map(([key, one]) => ({ key, ...one }))) });
/** Each of them, by the name it has there. */
const its = <T>(name: string) => sql<T>`${sql.identifier("new")}.${sql.identifier(name)}`.as(name);

interface Sum { games: number; ended: number; score: number }
const sums = together<Sum>((db, all) => db.write((orm) => db.often("count plays", (orm) => orm.insert(play)
  .select(orm.select({ quizId: quiz.id, games: its<number>("games"), ended: its<number>("ended"), score: its<number>("score") })
    .from(sql`json_to_recordset(${place("all")}::json) AS new (key TEXT, games INT, ended INT, score INT)`).innerJoin(quiz, sql`${quiz.id} = new.key`))
  .onConflictDoUpdate({ target: play.quizId, set: { games: sql`${play.games} + excluded.games`, ended: sql`${play.ended} + excluded.ended`, score: sql`${play.score} + excluded.score` } }),
asRows(all), orm)), (a, b) => ({ games: a.games + b.games, ended: a.ended + b.ended, score: a.score + b.score }));
export const countPlay = (db: Database, quizId: string, { games, score }: Counted) => sums(db, quizId, { games, ended: Number(score !== null), score: score ?? 0 });

/** How many people a question was asked, and how many of them got it right. */
export interface Asked { asked: number; hits: number }
const asks = together<Asked>((db, all) => db.write((orm) => db.often("count answers", (orm) => orm.insert(questionPlay)
  .select(orm.select({ question: its<string>("key"), asked: its<number>("asked"), hits: its<number>("hits") }).from(sql`json_to_recordset(${place("all")}::json) AS new (key TEXT, asked INT, hits INT)`))
  .onConflictDoUpdate({ target: questionPlay.question, set: { asked: sql`${questionPlay.asked} + excluded.asked`, hits: sql`${questionPlay.hits} + excluded.hits` } }),
asRows(all), orm)), (a, b) => ({ asked: a.asked + b.asked, hits: a.hits + b.hits }));
export const countAnswers = (db: Database, of: Record<string, Asked>) => Promise.all(Object.entries(of).map(([question, one]) => asks(db, question, one)));

/** One game in the history that the site's owner sees. Of its players, only how many answered something. */
export interface Note {
  id: string; quizId: string; way: Way; began: number; players: number; seen: number; questions: number; score: number | null;
  /** Played to its last question, stopped before it by whoever ran it, or left by everyone. Not yet: it goes on. */
  end?: { at: number; how: "finished" | "stopped" | "left" };
}
const notes = together<Note>((db, all) => db.write((orm) => db.often("note games", (orm) => orm.insert(game)
  .select(orm.select({
    id: its<string>("id"), quizId: sql<string | null>`${quiz.id}`.as("quiz_id"), way: its<Way>("way"), began: its<number>("began"), ended: sql<number | null>`(new."end" ->> 'at')::bigint`.as("ended"), how: sql<"finished" | "stopped" | "left" | null>`new."end" ->> 'how'`.as("how"),
    players: its<number>("players"), seen: its<number>("seen"), questions: its<number>("questions"), score: its<number | null>("score"),
  }).from(sql`json_to_recordset(${place("all")}::json) AS new (id TEXT, "quizId" TEXT, way TEXT, began BIGINT, players INT, seen INT, questions INT, score INT, "end" JSON)`).leftJoin(quiz, sql`${quiz.id} = new."quizId"`))
  .onConflictDoUpdate({
    target: game.id, set: {
      ended: sql`coalesce(excluded.ended, ${game.ended})`, how: sql`coalesce(excluded.how, ${game.how})`, players: sql`greatest(excluded.players, ${game.players})`,
      seen: sql`greatest(excluded.seen, ${game.seen})`, score: sql`CASE WHEN excluded.ended IS NULL THEN ${game.score} ELSE excluded.score END`,
    },
  }), asRows(all), orm)), (a, b) => ({ ...(b.end ? b : a.end ? a : b), players: Math.max(a.players, b.players), seen: Math.max(a.seen, b.seen) }));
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
