/**
 * The email to somebody who was just named to look after a domain (admin.ts). Its link opens the page for a new password, as that of a forgotten one does, and proves in the same way that
 * the mailbox is theirs. But it also works for who has no account there yet: that is made as the password is chosen, and not before, so that they can come with Google instead.
 */
import { and, count, eq, sql } from "drizzle-orm";
import { owner, user, verification } from "../db/schema";
import { PROVEN, type authFor } from "./auth";
import { newSecret, secretHash } from "./hashes";
import { hasMail, inviteMail, send, takeFor } from "./mail";
import { INVITED } from "../shared/protocol";
import type { Lang } from "../shared/text";

const DAYS = 7;
const keyOf = (token: string) => `look-after:${secretHash(token)}`; // who reads the database cannot use the links
type Context = Awaited<ReturnType<typeof authFor>["$context"]>;

/** False when no email could go out: there is no sender, the day's are used up, or it was not taken. */
export async function invite(env: Env, email: string, lang: Lang, google: boolean, now = Date.now()): Promise<boolean> {
  if (!hasMail(env) || !(await takeFor(env, email, now))) return false;
  const token = `${INVITED}${newSecret()}`;
  await env.DB.write((db) => db.insert(verification).values({ id: crypto.randomUUID(), identifier: keyOf(token), value: email, expiresAt: new Date(now + DAYS * 86_400_000) }));
  return send(env, inviteMail(email, lang, env.APP_NAME, env.MOVED_TO, token, google));
}

/** Only while they are still named, and have not proven the email in another way since: by Google, by a new password, or by another such link. An old email opens nothing then. */
const stands = (token: string) => and(
  eq(verification.identifier, keyOf(token)), sql`${verification.expiresAt} > now()`, sql`${verification.value} IN (SELECT ${owner.email} FROM ${owner})`,
  sql`NOT EXISTS (SELECT 1 FROM ${user} WHERE lower(${user.email}) = ${verification.value} AND ${PROVEN})`,
);
export const isInvite = async (env: Env, token: string) => (await env.DB.read.select({ n: count() }).from(verification).where(stands(token)))[0]!.n > 0;

/** Used up, once: the key of a new password for the account with that email, which is made if there is none. Null: it is no such link. */
export async function takeInvite(env: Env, { internalAdapter }: Context, token: string): Promise<string | null> {
  const [taken] = await env.DB.write((db) => db.delete(verification).where(stands(token)).returning({ value: verification.value }));
  if (!taken) return null;
  const [known] = await env.DB.read.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, taken.value));
  const { id } = known ?? (await internalAdapter.createUser({ email: taken.value, name: "", emailVerified: false }, { method: "email-password" }));
  const key = newSecret();
  await internalAdapter.createVerificationValue({ identifier: `reset-password:${key}`, value: id, expiresAt: new Date(Date.now() + 60_000) });
  return key;
}
