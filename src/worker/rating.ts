/** How good each account is at playing online, and where it stands among all; and the same of whoever has none, which only they see. What a game does to it: src/shared/rating.ts. */
import { and, eq, lt, sql } from "drizzle-orm";
import { guestRating, rating, user } from "../db/schema";
import { type Database, list } from "../host/db";
import { type Ladder, type Rung, START } from "../shared/rating";

const ABOVE = 3, BELOW = 1; // so many of the others are shown around somebody
const SHOWN = 50;
const GUEST_MS = 30 * 24 * 3_600_000; // so long after their last game somebody without an account is remembered

/** Of these accounts; whoever never played online has what everybody begins with. */
export async function ratingsOf(db: Database, ids: string[]): Promise<Map<string, number>> {
  const had = ids.length ? await db.read.select({ id: rating.userId, points: rating.points }).from(rating).where(sql`${rating.userId} = ANY(${list(ids)}::text[])`) : [], all = new Map(had.map(({ id, points }) => [id, points]));
  return new Map(ids.map((id) => [id, all.get(id) ?? START]));
}

/** On top of what is there; the same game only once. */
const onto = (its: typeof rating | typeof guestRating) => ({
  set: { points: sql`greatest(0, ${its.points} + excluded.points - ${START})`, games: sql`${its.games} + 1`, at: sql`excluded.at`, game: sql`excluded.game`, was: sql`${its.points}` },
  setWhere: sql`${its.game} <> excluded.game`,
});

/**
 * Adds what a game brought to what they have by now: another one may have ended meanwhile. Of an account that is gone nothing is kept.
 * The same game is added once, however often it is told. What comes back is what each of them had before it and has since, for those whose last game it is.
 */
export async function moveRatings(db: Database, game: string, moves: { userId: string; by: number }[], now: number): Promise<Map<string, [was: number, points: number]>> {
  if (!moves.length) return new Map();
  return db.write(async (orm) => {
    const there = await orm.select({ id: user.id }).from(user).where(sql`${user.id} = ANY(${list(moves.map((m) => m.userId))}::text[])`).for("key share");
    const rows = there.map(({ id }) => ({ userId: id, points: Math.max(0, START + moves.find((m) => m.userId === id)!.by), games: 1, at: now, game, was: START })).sort((a, b) => (a.userId < b.userId ? -1 : 1)); // in one order, so that two games never wait for each other
    if (!rows.length) return new Map();
    await orm.insert(rating).values(rows).onConflictDoUpdate({ target: rating.userId, ...onto(rating) });
    const moved = await orm.select({ id: rating.userId, was: rating.was, points: rating.points }).from(rating).where(and(sql`${rating.userId} = ANY(${list(rows.map((r) => r.userId))}::text[])`, eq(rating.game, game)));
    return new Map(moved.map(({ id, was, points }): [string, [number, number]] => [id, [was, points]]));
  });
}

/** Of those without an account, by the hashes of their keys. */
export async function guestRatingsOf(db: Database, guests: string[]): Promise<Map<string, number>> {
  const had = guests.length ? await db.read.select({ guest: guestRating.guest, points: guestRating.points }).from(guestRating).where(sql`${guestRating.guest} = ANY(${list(guests)}::text[])`) : [], all = new Map(had.map(({ guest, points }) => [guest, points]));
  return new Map(guests.map((guest) => [guest, all.get(guest) ?? START]));
}
/** As moveRatings. */
export async function moveGuests(db: Database, game: string, moves: { guest: string; by: number }[], now: number): Promise<Map<string, [was: number, points: number]>> {
  if (!moves.length) return new Map();
  return db.write(async (orm) => {
    const rows = moves.map(({ guest, by }) => ({ guest, points: Math.max(0, START + by), games: 1, at: now, game, was: START })).sort((a, b) => (a.guest < b.guest ? -1 : 1));
    await orm.insert(guestRating).values(rows).onConflictDoUpdate({ target: guestRating.guest, ...onto(guestRating) });
    const moved = await orm.select({ guest: guestRating.guest, was: guestRating.was, points: guestRating.points }).from(guestRating).where(and(sql`${guestRating.guest} = ANY(${list(rows.map((r) => r.guest))}::text[])`, eq(guestRating.game, game)));
    return new Map(moved.map(({ guest, was, points }): [string, [number, number]] => [guest, [was, points]]));
  });
}
/** They have an account now: what they won and lost without one is its own, where it has played nothing yet. Else it is gone: nobody keeps what they win signed out and forgets what they lose. */
export const claimGuest = (db: Database, userId: string, guest: string) => db.write(async (orm) => {
  const [had] = await orm.delete(guestRating).where(eq(guestRating.guest, guest)).returning();
  if (had) await orm.insert(rating).values({ userId, points: had.points, games: had.games, at: had.at, game: had.game, was: had.was }).onConflictDoNothing();
});
export const forgetGuests = async (db: Database, now: number) => void (await db.write((orm) => orm.delete(guestRating).where(lt(guestRating.at, now - GUEST_MS))));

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

/**
 * The best of all, for everybody to see, and in the same list whoever asks, however far down. Without a name (""): nobody else sees them there, as they have no account, took themselves off, or never played online.
 * The list that they see counts them too, as `ladderOf` does; nobody else's does. Whoever never played has what everybody begins with.
 */
export async function ranking(db: Database, { userId, guest }: { userId?: string; guest?: string }): Promise<Rung[]> {
  const best = db.read.select({ id: rating.userId, place: sql<string>`rank() OVER (ORDER BY ${rating.points} DESC)`.mapWith(Number), name: user.topName, points: rating.points }).from(rating).innerJoin(user, eq(user.id, rating.userId)).where(shown).orderBy(sql`${rating.points} DESC, ${rating.at}`).limit(SHOWN);
  const own = userId ? db.read.select({ points: rating.points, name: sql<string | null>`CASE WHEN ${shown} THEN ${user.topName} END` }).from(rating).innerJoin(user, eq(user.id, rating.userId)).where(eq(rating.userId, userId))
    : guest ? db.read.select({ points: guestRating.points, name: sql<string | null>`NULL` }).from(guestRating).where(eq(guestRating.guest, guest)) : [];
  const [top, [mine]] = await Promise.all([best, own]), all = top.map(({ id, place, name, points }): Rung => ({ place, name: name!, points, me: id === userId }));
  if (all.some((r) => r.me)) return all;
  const points = mine?.points ?? START, [ahead] = await db.read.select({ n: sql<string>`count(*)`.mapWith(Number) }).from(rating).innerJoin(user, eq(user.id, rating.userId)).where(and(shown, sql`${rating.points} > ${points}`));
  const at = all.findIndex((r) => r.points <= points), behind = all.map((r) => (r.points < points ? { ...r, place: r.place + 1 } : r));
  return behind.toSpliced(at < 0 ? all.length : at, 0, { place: ahead!.n + 1, name: mine?.name ?? "", points, me: true });
}

/** For the file with all that the site has about somebody. */
export const ratingOf = async (db: Database, userId: string) => (await db.read.select({ points: rating.points, games: rating.games, at: rating.at }).from(rating).where(eq(rating.userId, userId)))[0];
