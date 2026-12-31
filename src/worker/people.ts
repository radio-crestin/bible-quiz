import type { Database } from "../host/db";
import { PROVEN, type Viewer } from "./auth";
import { dayOf } from "./mail";
import { nameOf } from "../shared/names";
import { Refused } from "./quizzes";

/** The name that the person chose for their account. */
export async function rename(db: Database, who: Viewer, typed: string): Promise<string> {
  const name = nameOf(typed);
  if (!name) throw new Refused("invalid", "no name");
  await db.prepare('UPDATE "user" SET name = ?, "updatedAt" = ? WHERE id = ?').bind(name, new Date().toISOString(), who.id).run();
  return name;
}

/** Whether they want to be on the online leaderboards. What is there already stays until they remove it: src/worker/results.ts. */
export const setOnTop = (db: Database, who: Viewer, onTop: boolean) =>
  db.prepare('UPDATE "user" SET "onTop" = ?, "updatedAt" = ? WHERE id = ?').bind(onTop, new Date().toISOString(), who.id).run();

/** All the site holds about a person but their quizzes, for them to keep. What signs them in (the scrambled password, the cookies' keys) is only named. */
export async function everythingAbout(db: Database, who: Viewer) {
  const of = <T>(sql: string) => db.prepare(sql).bind(who.id);
  const [user, accounts, sessions, assistants, looksAfter, files] = await db.batch<Record<string, any>>([
    of('SELECT email, name, "onTop", "createdAt" FROM "user" WHERE id = ?'),
    of('SELECT "providerId", "accountId", "createdAt" FROM account WHERE "userId" = ?'),
    of('SELECT "createdAt", "expiresAt" FROM session WHERE "userId" = ?'),
    of('SELECT c.name, o.scopes::text AS scopes, o."createdAt" FROM "oauthConsent" o JOIN "oauthClient" c ON c."clientId" = o."clientId" WHERE o."userId" = ?'),
    of(`SELECT o.added_at AS at FROM owner o JOIN "user" u ON o.email = lower(u.email) WHERE u.id = ? AND ${PROVEN}`), // whoever only typed that email learns nothing from this
    of("SELECT id, kind, state, sent, made_at FROM media WHERE owner_id = ? ORDER BY made_at"),
  ]);
  const { email, name, onTop, createdAt } = user!.results[0]!;
  return {
    account: {
      email, nickname: name, onlineLeaderboard: onTop, createdAt,
      signInWith: accounts!.results.map((a) => (a.providerId === "credential" ? { way: "password", since: a.createdAt } : { way: a.providerId, id: a.accountId, since: a.createdAt })),
    },
    ...(looksAfter!.results[0] && { looksAfterThisDomainSince: new Date(looksAfter!.results[0].at) }),
    signedIn: sessions!.results.map((s) => ({ since: s.createdAt, until: s.expiresAt })),
    assistants: assistants!.results.map((a) => ({ name: a.name, mayDo: a.scopes, since: a.createdAt })),
    files: files!.results.map((f) => ({ id: f.id, kind: f.kind, state: f.state, bytes: f.sent, since: new Date(f.made_at).toISOString() })),
  };
}

/** The same with their quizzes, as a file in pieces. One quiz at a time: somebody may have 50 MB of them, and every game waits while a piece is made. */
export async function* fileAbout(db: Database, who: Viewer): AsyncGenerator<string> {
  yield `${JSON.stringify(await everythingAbout(db, who), null, 2).slice(0, -2)},\n  "quizzes": [`;
  const { results } = await db.prepare("SELECT id FROM quiz WHERE owner_id = ? ORDER BY updated_at DESC").bind(who.id).all<{ id: string }>();
  let before = "\n";
  for (const { id } of results) {
    const q = await db.prepare("SELECT public, share, share_why, created_at, updated_at, data FROM quiz WHERE id = ? AND owner_id = ?").bind(id, who.id).first<{ public: number; share: string | null; share_why: string | null; created_at: number; updated_at: number; data: string }>();
    if (!q) continue; // deleted meanwhile
    yield before + JSON.stringify({ id, public: Boolean(q.public), ...(q.share && { sharing: q.share }), ...(q.share_why && { refusedBecause: q.share_why }), createdAt: new Date(q.created_at).toISOString(), updatedAt: new Date(q.updated_at).toISOString(), quiz: JSON.parse(q.data) }, null, 2);
    before = ",\n";
  }
  yield "\n  ]\n}\n";
}

/**
 * After a new password through an emailed link: whatever was opened with the old one closes. The sessions went already (auth.ts), but for one that began at that very moment;
 * here the assistants, and the links of older emails. Whoever is left has read this mailbox, so the email is proven: all of it or nothing, as the site's owner is known by it.
 */
export async function lockOut(db: Database, id: string) {
  await db.batch([
    db.prepare('DELETE FROM session WHERE "userId" = ?').bind(id),
    ...["oauthAccessToken", "oauthRefreshToken", "oauthConsent"].map((table) => db.prepare(`DELETE FROM "${table}" WHERE "userId" = ?`).bind(id)),
    db.prepare("DELETE FROM verification WHERE value = ?").bind(id),
    db.prepare('UPDATE "user" SET "emailVerified" = true WHERE id = ?').bind(id),
  ]);
}

/**
 * Whether the person's yes to an assistant still stands, and came before its key. A key says by itself that it is good for an hour,
 * whatever has happened since: so each use asks here, and after a new password (lockOut) or a deleted account it opens nothing.
 */
export const stillAllowed = async (db: Database, { sub, azp, iat }: { sub?: string; azp?: unknown; iat?: number }) =>
  (await db.prepare('SELECT 1 FROM "oauthConsent" WHERE "userId" = ? AND "clientId" = ? AND "createdAt" <= ?').bind(sub ?? "", String(azp), new Date(((iat ?? 0) + 1) * 1000).toISOString()).first()) !== null; // a key's time is in whole seconds

export const HOUR = 3_600_000;
/** How long the history of games is kept. */
export const HISTORY_DAYS = 365;

/** Every hour (vault.ts): what has served its purpose goes. Live games delete themselves: room.ts. */
export async function forget(db: Database, now: number) {
  const past = new Date(now).toISOString();
  await db.batch([
    db.prepare('DELETE FROM "rateLimit" WHERE "lastRequest" < ?').bind(now - HOUR), // holds addresses
    db.prepare("DELETE FROM public.mail WHERE day < ?").bind(dayOf(now)),
    db.prepare("DELETE FROM public.wish WHERE day < ?").bind(dayOf(now)),
    db.prepare("DELETE FROM game WHERE began < ?").bind(now - HISTORY_DAYS * 24 * HOUR),
    ...["session", "verification", "oauthAccessToken", "oauthRefreshToken", "oauthClientAssertion"].map((table) => db.prepare(`DELETE FROM "${table}" WHERE "expiresAt" < ?`).bind(past)),
  ]);
}
