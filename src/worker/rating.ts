/** How good each account is at playing online, and where it stands among all. What a game does to it: src/shared/rating.ts. */
import { and, eq, sql } from "drizzle-orm";
import { rating, user } from "../db/schema";
import { type Database, list } from "../host/db";
import { type Ladder, type Rung, START } from "../shared/rating";

const ABOVE = 3, BELOW = 1; // so many of the others are shown around somebody
const SHOWN = 50;

/** Of these accounts; whoever never played online has what everybody begins with. */
export async function ratingsOf(db: Database, ids: string[]): Promise<Map<string, number>> {
  const had = ids.length ? await db.read.select({ id: rating.userId, points: rating.points }).from(rating).where(sql`${rating.userId} = ANY(${list(ids)}::text[])`) : [], all = new Map(had.map(({ id, points }) => [id, points]));
  return new Map(ids.map((id) => [id, all.get(id) ?? START]));
}

/**
 * Adds what a game brought to what they have by now: another one may have ended meanwhile. `first`: only for an account that has played none yet. Of one that is gone nothing is kept.
 * The same game is added once, however often it is told. What comes back is what each of them had before it and has since, for those whose last game it is.
 */
export async function moveRatings(db: Database, game: string, moves: { userId: string; by: number }[], now: number, first = false): Promise<Map<string, [was: number, points: number]>> {
  if (!moves.length) return new Map();
  return db.write(async (orm) => {
    const there = await orm.select({ id: user.id }).from(user).where(sql`${user.id} = ANY(${list(moves.map((m) => m.userId))}::text[])`).for("key share");
    const rows = there.map(({ id }) => ({ userId: id, points: Math.max(0, START + moves.find((m) => m.userId === id)!.by), games: 1, at: now, game, was: START })).sort((a, b) => (a.userId < b.userId ? -1 : 1)); // in one order, so that two games never wait for each other
    if (!rows.length) return new Map();
    const put = orm.insert(rating).values(rows);
    await (first ? put.onConflictDoNothing() : put.onConflictDoUpdate({
      target: rating.userId, set: { points: sql`greatest(0, ${rating.points} + excluded.points - ${START})`, games: sql`${rating.games} + 1`, at: sql`excluded.at`, game: sql`excluded.game`, was: sql`${rating.points}` },
      setWhere: sql`${rating.game} <> excluded.game`,
    }));
    const moved = await orm.select({ id: rating.userId, was: rating.was, points: rating.points }).from(rating).where(and(sql`${rating.userId} = ANY(${list(rows.map((r) => r.userId))}::text[])`, eq(rating.game, game)));
    return new Map(moved.map(({ id, was, points }): [string, [number, number]] => [id, [was, points]]));
  });
}

/** Who is shown in the ranking: whoever has a name there, which stood beside the words that say so, and did not take themselves off. */
const shown = sql`(${user.onTop} IS NOT FALSE AND ${user.topName} IS NOT NULL)`;

/** An account between those just above it and just below. `from`: what it had before its last game, to tell who was passed since, or went by. Nothing for one that never played online. Nobody but itself sees one that is not shown. */
export async function ladderOf(db: Database, userId: string, from?: number): Promise<Ladder> {
  const its = <T>(name: string) => sql<T>`${sql.identifier(name)}`;
  const rows = await db.read.select({ place: its<string>("place").mapWith(Number), name: its<string | null>("name"), points: its<number>("points"), me: its<boolean>("me"), of: its<string>("of").mapWith(Number), was: its<string | null>("was"), n: its<string>("n") }).from(sql`(
    WITH ladder AS MATERIALIZED (SELECT ${rating.userId} AS id, ${rating.points} AS points, ${user.topName} AS name, ${rating.userId} = ${userId} AS me,
      rank() OVER (ORDER BY ${rating.points} DESC) AS place, row_number() OVER (ORDER BY ${rating.points} DESC, ${rating.userId} = ${userId} DESC, ${rating.userId}) AS n
      FROM ${rating} JOIN ${user} ON ${user.id} = ${rating.userId} WHERE ${shown} OR ${rating.userId} = ${userId})
    SELECT ladder.place, ladder.name, ladder.points, ladder.me, ladder.n, (SELECT count(*) FROM ladder) AS of, ${from === undefined ? sql`NULL` : sql`(SELECT count(*) + 1 FROM ladder WHERE NOT me AND points > ${from})`} AS was
    FROM ladder JOIN ladder mine ON mine.me AND ladder.n BETWEEN mine.n - ${ABOVE} AND mine.n + ${BELOW}) AS around`).orderBy(its("n"));
  const mine = rows.find((r) => r.me);
  if (!mine) return { rungs: [], of: 0 };
  const passed = ({ me, points }: { me: boolean; points: number }) => !me && from !== undefined && (from > mine.points ? points > mine.points && points <= from : points < mine.points && points >= from);
  return { of: mine.of, ...(mine.was !== null && { was: Number(mine.was) }), rungs: rows.map(({ place, name, points, me }): Rung => ({ place, name: name ?? "", points, me, ...(passed({ me, points }) && { passed: true as const }) })) };
}

/** The best of all, for everybody to see. */
export async function best(db: Database): Promise<Rung[]> {
  const rows = await db.read.select({ place: sql<string>`rank() OVER (ORDER BY ${rating.points} DESC)`.mapWith(Number), name: user.topName, points: rating.points }).from(rating).innerJoin(user, eq(user.id, rating.userId)).where(shown).orderBy(sql`${rating.points} DESC, ${rating.at}`).limit(SHOWN);
  return rows.map((r) => ({ ...r, name: r.name!, me: false }));
}

/** For the file with all that the site has about somebody. */
export const ratingOf = async (db: Database, userId: string) => (await db.read.select({ points: rating.points, games: rating.games, at: rating.at }).from(rating).where(eq(rating.userId, userId)))[0];
