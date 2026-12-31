import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { hosting } from "../db/schema";
import type { Way } from "../shared/protocol";
import type { Text } from "../shared/text";
import type { SignedIn, Viewer } from "./auth";
import { newSecret, secretHash } from "./hashes";
import { roomOf } from "./stubs";

/** A running game of somebody's account, for any device that is signed in to it. */
export interface Hosted { code: string; title: Text; way: Way; over: boolean }
const MOST = 20; // the newest: a room that nobody moves is gone after some hours
const GONE_MS = 48 * 3_600_000; // no room lives so long

/** A game was opened by somebody signed in: their other devices find it from now on. */
export async function keepHosting(env: Env, code: string, who: Viewer, now = Date.now()) {
  await env.DB.write(async (db) => {
    await db.insert(hosting).values({ code, userId: who.id, at: now }).onConflictDoUpdate({ target: hosting.code, set: { userId: sql`excluded.user_id`, at: sql`excluded.at` } });
    await db.delete(hosting).where(lt(hosting.at, now - GONE_MS));
  });
}

/** The games this account runs. Each room says itself whose it is: a code may have gone to another game since. */
export async function hostedBy(env: Env, who: Viewer): Promise<Hosted[]> {
  const rows = await env.DB.read.select({ code: hosting.code }).from(hosting).where(eq(hosting.userId, who.id)).orderBy(desc(hosting.at)).limit(MOST);
  const games = await Promise.all(rows.map(async ({ code }) => ({ code, game: await roomOf(env, code).hostedBy(who.id) })));
  const gone = games.filter((g) => !g.game).map((g) => g.code);
  if (gone.length) await env.DB.write((db) => db.delete(hosting).where(and(eq(hosting.userId, who.id), inArray(hosting.code, gone))));
  return games.flatMap(({ code, game }) => (game ? [{ code, ...game }] : []));
}

/** Another device of whoever opened the game gets a key of its own. Null to anybody else, as if there were no such game. */
export async function lendKey(env: Env, code: string, { who, from }: SignedIn): Promise<{ token: string; quizId?: string } | null> {
  const token = newSecret(), lent = await roomOf(env, code).lend(who.id, secretHash(token), from);
  return lent && { token, ...lent };
}

/** They signed out on a device (`from`: that sign-in), or everywhere, as after a new password: what was given to it opens none of their games any more. */
export async function takeKeys(env: Env, who: string, from?: string): Promise<void> {
  const rows = await env.DB.read.select({ code: hosting.code }).from(hosting).where(eq(hosting.userId, who));
  await Promise.all(rows.map(({ code }) => roomOf(env, code).takeBack(who, from)));
}
