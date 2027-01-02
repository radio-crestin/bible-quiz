import { KNOWN } from "../shared/memory";
import { rememberedOf } from "./memory";
import { ratingOf } from "./rating";
import { and, count, desc, eq, lt, lte, sql } from "drizzle-orm";
import { account, game, hosting, mail, media, oauthAccessToken, oauthClient, oauthClientAssertion, oauthConsent, oauthRefreshToken, opinion, owner, quiz, rateLimit, result, session, user, verification, wish, wishLimit } from "../db/schema";
import type { Database } from "../host/db";
import { PROVEN, type Viewer } from "./auth";
import { dayOf } from "./mail";
import { likeRobot, nameOf } from "../shared/names";
import { keptGames } from "./solo";
import { Refused } from "./quizzes";

/** The name that the person chose for their account. `top`: the page said beside it that it is shown on the leaderboard, so there it is their name from now on, also on what they won before. */
export async function rename(db: Database, who: Viewer, typed: string, top = false): Promise<string> {
  const name = nameOf(typed);
  if (!name) throw new Refused("invalid", "no name");
  const shown = top && who.onTop !== false;
  if (shown && likeRobot(name)) throw new Refused("taken");
  await db.write(async (db) => {
    await db.update(user).set({ name, ...(shown && { topName: name }), updatedAt: new Date() }).where(eq(user.id, who.id));
    if (shown) await db.update(result).set({ name }).where(eq(result.userId, who.id));
  });
  return name;
}

/** A name typed for one game, where the page said beside it that it is shown on the leaderboard. It is the account's too, while that has none. */
export async function showAs(db: Database, who: Viewer, name: string) {
  if (likeRobot(name)) throw new Refused("taken");
  if (name !== who.topName) await db.write((db) => db.update(user).set({ topName: name, ...(!who.name && { name }), updatedAt: new Date() }).where(eq(user.id, who.id)));
}

/** Whether they want to be on the online leaderboards. */
export const setOnTop = (db: Database, who: Viewer, onTop: boolean) =>
  db.write((db) => db.update(user).set({ onTop, updatedAt: new Date() }).where(eq(user.id, who.id)));

/** All the site holds about a person but their quizzes, for them to keep. What signs them in (the scrambled password, the cookies' keys) is only named. */
export async function everythingAbout(db: Database, who: Viewer) {
  const { read } = db;
  const [[me], accounts, sessions, assistants, files, games, [looksAfter], [searches], alone, remembered, ranked, rated] = await Promise.all([
    read.select({ email: user.email, name: user.name, onTop: user.onTop, topName: user.topName, createdAt: user.createdAt }).from(user).where(eq(user.id, who.id)),
    read.select({ providerId: account.providerId, accountId: account.accountId, createdAt: account.createdAt }).from(account).where(eq(account.userId, who.id)),
    read.select({ createdAt: session.createdAt, expiresAt: session.expiresAt }).from(session).where(eq(session.userId, who.id)),
    read.select({ name: oauthClient.name, scopes: sql<string>`${oauthConsent.scopes}::text`, createdAt: oauthConsent.createdAt }).from(oauthConsent).innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId)).where(eq(oauthConsent.userId, who.id)),
    read.select({ id: media.id, kind: media.kind, state: media.state, bytes: media.sent, at: media.madeAt }).from(media).where(eq(media.ownerId, who.id)).orderBy(media.madeAt),
    read.select({ code: hosting.code, at: hosting.at }).from(hosting).where(eq(hosting.userId, who.id)).orderBy(hosting.at),
    read.select({ at: owner.addedAt }).from(owner).innerJoin(user, eq(owner.email, sql`lower(${user.email})`)).where(and(eq(user.id, who.id), PROVEN)), // whoever only typed that email learns nothing from this
    read.select({ n: wishLimit.searches }).from(wishLimit).where(eq(wishLimit.userId, who.id)),
    keptGames(db, who.id),
    rememberedOf(db, who.id),
    read.select({ quiz: quiz.id, name: result.name, points: result.score, right: result.hits, alone: result.alone, at: result.at }).from(result).innerJoin(quiz, eq(quiz.id, result.quizId)).where(eq(result.userId, who.id)).orderBy(desc(result.at)),
    ratingOf(db, who.id),
  ]);
  const { email, name, onTop, topName, createdAt } = me!;
  return {
    account: {
      email, nickname: name, onlineLeaderboard: onTop !== false, leaderboardName: topName, createdAt,
      signInWith: accounts.map((a) => (a.providerId === "credential" ? { way: "password", since: a.createdAt } : { way: a.providerId, id: a.accountId, since: a.createdAt })),
    },
    ...(looksAfter && { looksAfterThisDomainSince: new Date(looksAfter.at) }),
    ...(searches && { searchesADay: searches.n }),
    ...(remembered && { answers: { level: remembered.level, questions: Object.entries(remembered.known).map(([question, [right, day]]) => ({ question, known: right >= KNOWN, lastAnswer: new Date(day * 86_400_000).toISOString().slice(0, 10) })) } }),
    ...(rated && { rating: { points: rated.points, onlineGames: rated.games, lastGame: new Date(rated.at).toISOString() } }),
    signedIn: sessions.map((s) => ({ since: s.createdAt, until: s.expiresAt })),
    assistants: assistants.map((a) => ({ name: a.name, mayDo: a.scopes, since: a.createdAt })),
    gamesOpened: games.map((g) => ({ code: g.code, at: new Date(g.at).toISOString() })), // the last two days: src/worker/hosting.ts
    onLeaderboards: ranked.map(({ at, ...r }) => ({ ...r, at: new Date(at).toISOString() })),
    gamesAlone: alone.map(({ title, score, hits, questions, at }) => ({ quiz: title, points: score, right: hits, questions, at: new Date(at).toISOString() })),
    files: files.map(({ at, ...f }) => ({ ...f, since: new Date(at).toISOString() })),
  };
}

/** The same with their quizzes, as a file in pieces. One quiz at a time: somebody may have 50 MB of them, and every game waits while a piece is made. */
export async function* fileAbout(db: Database, who: Viewer): AsyncGenerator<string> {
  yield `${JSON.stringify(await everythingAbout(db, who), null, 2).slice(0, -2)},\n  "quizzes": [`;
  const all = await db.read.select({ id: quiz.id }).from(quiz).where(eq(quiz.ownerId, who.id)).orderBy(desc(quiz.updatedAt));
  let before = "\n";
  for (const { id } of all) {
    const [q] = await db.read.select({ public: quiz.public, share: quiz.share, why: quiz.shareWhy, linked: quiz.linked, hidden: quiz.hidden, createdAt: quiz.createdAt, updatedAt: quiz.updatedAt, data: quiz.data }).from(quiz).where(and(eq(quiz.id, id), eq(quiz.ownerId, who.id)));
    if (!q) continue; // deleted meanwhile
    yield before + JSON.stringify({ id, public: Boolean(q.public), ...(q.share && { sharing: q.share }), ...(q.why && { refusedBecause: q.why }), ...(q.linked && { openByLink: true }), ...(q.hidden && { hiddenByTheSite: true }), createdAt: new Date(q.createdAt).toISOString(), updatedAt: new Date(q.updatedAt).toISOString(), quiz: JSON.parse(q.data) }, null, 2);
    before = ",\n";
  }
  yield "\n  ]\n}\n";
}

/**
 * After a new password through an emailed link: whatever was opened with the old one closes. The sessions went already (auth.ts), but for one that began at that very moment;
 * here the assistants, the links of older emails, and a sign-in on its way into the app for phones (in-app.ts): what is kept for either begins with the account's id. Whoever is left has read this mailbox, so the email is proven: all of it or nothing, as the site's owner is known by it.
 */
export async function lockOut(db: Database, id: string) {
  await db.write(async (db) => {
    for (const table of [session, oauthAccessToken, oauthRefreshToken, oauthConsent]) await db.delete(table).where(eq(table.userId, id));
    await db.delete(verification).where(eq(sql`split_part(${verification.value}, ' ', 1)`, id));
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, id));
  });
}

/**
 * Whether the person's yes to an assistant still stands, and came before its key. A key says by itself that it is good for an hour,
 * whatever has happened since: so each use asks here, and after a new password (lockOut) or a deleted account it opens nothing.
 */
export const stillAllowed = async (db: Database, { sub, azp, iat }: { sub?: string; azp?: unknown; iat?: number }) =>
  (await db.read.select({ n: count() }).from(oauthConsent)
    .where(and(eq(oauthConsent.userId, sub ?? ""), eq(oauthConsent.clientId, String(azp)), lte(oauthConsent.createdAt, new Date(((iat ?? 0) + 1) * 1000)))))[0]!.n > 0; // a key's time is in whole seconds

export const HOUR = 3_600_000;
/** How long the history of games is kept, and what players said of them. */
export const HISTORY_DAYS = 365;

/** Every hour (vault.ts): what has served its purpose goes. Live games delete themselves: room.ts. */
export async function forget(db: Database, now: number) {
  const past = new Date(now);
  await db.write(async (db) => {
    await db.delete(rateLimit).where(lt(rateLimit.lastRequest, now - HOUR)); // holds addresses
    for (const counted of [mail, wish]) await db.delete(counted).where(lt(counted.day, dayOf(now)));
    await db.delete(game).where(lt(game.began, now - HISTORY_DAYS * 24 * HOUR));
    await db.delete(opinion).where(lt(opinion.at, now - HISTORY_DAYS * 24 * HOUR));
    for (const table of [session, verification, oauthAccessToken, oauthRefreshToken, oauthClientAssertion]) await db.delete(table).where(lt(table.expiresAt, past));
  });
}
