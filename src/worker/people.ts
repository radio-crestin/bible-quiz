import type { Viewer } from "./auth";
import { isOurs } from "./names";
import { Refused } from "./quizzes";

/** Another nickname for an account, one of those that names.ts offers: like a player's, nobody types one. */
export async function rename(db: D1Database, who: Viewer, name: string): Promise<string> {
  if (!isOurs(name)) throw new Refused("invalid", "not a name that the site gives");
  await db.prepare("UPDATE user SET name = ?, updatedAt = ? WHERE id = ?").bind(name, new Date().toISOString(), who.id).run();
  return name;
}

/** All the site holds about a person, for them to keep. What signs them in (the scrambled password, the cookies' keys) is only named. */
export async function everythingAbout(db: D1Database, who: Viewer) {
  const of = <T>(sql: string) => db.prepare(sql).bind(who.id);
  const [user, accounts, sessions, assistants, quizzes] = await db.batch<Record<string, any>>([
    of("SELECT email, name, createdAt FROM user WHERE id = ?"),
    of("SELECT providerId, accountId, createdAt FROM account WHERE userId = ?"),
    of("SELECT createdAt, expiresAt FROM session WHERE userId = ?"),
    of("SELECT c.name, o.scopes, o.createdAt FROM oauthConsent o JOIN oauthClient c ON c.clientId = o.clientId WHERE o.userId = ?"),
    of("SELECT id, public, created_at, updated_at, data FROM quiz WHERE owner_id = ? ORDER BY updated_at DESC"),
  ]);
  const { email, name, createdAt } = user!.results[0]!;
  return {
    account: {
      email, nickname: name, createdAt,
      signInWith: accounts!.results.map((a) => (a.providerId === "credential" ? { way: "password", since: a.createdAt } : { way: a.providerId, id: a.accountId, since: a.createdAt })),
    },
    signedIn: sessions!.results.map((s) => ({ since: s.createdAt, until: s.expiresAt })),
    assistants: assistants!.results.map((a) => ({ name: a.name, mayDo: a.scopes, since: a.createdAt })),
    quizzes: quizzes!.results.map((q) => ({ id: q.id, public: Boolean(q.public), createdAt: new Date(q.created_at).toISOString(), updatedAt: new Date(q.updated_at).toISOString(), quiz: JSON.parse(q.data) })),
  };
}

export const HOUR = 3_600_000;

/** Every hour (vault.ts): what has served its purpose goes. Live games delete themselves: room.ts. */
export async function forget(db: D1Database, now: number) {
  const past = new Date(now).toISOString();
  await db.batch([
    db.prepare("DELETE FROM rateLimit WHERE lastRequest < ?").bind(now - HOUR), // holds addresses
    ...["session", "verification", "oauthAccessToken", "oauthRefreshToken", "oauthClientAssertion"].map((table) => db.prepare(`DELETE FROM ${table} WHERE expiresAt < ?`).bind(past)),
  ]);
}
