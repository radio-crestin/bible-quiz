import { eq, sql } from "drizzle-orm";
import { quiz, site, user } from "../db/schema";
import { NAMED, isOwner } from "./auth";
import { allOf, hasMail, oneMore, send, waitingMail } from "./mail";

/** From this hour on, in Romania, so that no email comes at night. */
const FROM_HOUR = 8;
const hourOf = (now: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", hourCycle: "h23" }).format(now));
const keep = (env: Env, key: string, value: string) =>
  env.DB.write((db) => db.insert(site).values({ key, value }).onConflictDoUpdate({ target: site.key, set: { value }, setWhere: sql`${site.value} <> excluded.value` }));

/** The site's address as whoever shares a quiz sees it: for the link in the owner's email, which no page asks for. */
export const keepHome = (env: Env, home: string) => keep(env, "home", home);

/**
 * Every hour (vault.ts), for each domain: one email to its owners about the quizzes shared since the last one, at most one a day. Nothing new, no email.
 * It counts among the day's emails (mail.ts). If it can't be sent, it is not tried again that day: the next one names these too.
 */
export async function tellOwner(env: Env, now: number) {
  if (!hasMail(env) || hourOf(now) < FROM_HOUR) return;
  const results = await env.DB.read.select({
    at: sql<number>`${quiz.sharedAt}`, title: sql<string>`coalesce(nullif(${quiz.card}::json #>> '{title,ro}', ''), ${quiz.card}::json #>> '{title,en}', '')`,
    new: sql<boolean>`${quiz.sharedAt} > coalesce((SELECT ${site.value}::bigint FROM ${site} WHERE ${site.key} = 'told'), 0)`,
  }).from(quiz).where(eq(quiz.share, "waiting")).orderBy(quiz.sharedAt);
  const fresh = results.filter((q) => q.new);
  if (!fresh.length) return;
  // At another domain, whoever OWNER_EMAIL names hears of it only while nobody else looks after it, also before they have ever signed in there.
  const first = env.OWNER_EMAIL.trim();
  const owners = await env.DB.read.select({ email: user.email }).from(user).where(env.SITE ? NAMED : isOwner(first)).orderBy(user.createdAt);
  const to = owners.length || !env.SITE || !first ? owners.map((o) => o.email) : [first];
  if (!to.length) return;
  if (!(await oneMore(env, now, env.SITE ? `waiting ${env.SITE}` : "waiting", 1))) return;
  const [kept] = await env.DB.read.select({ home: site.value }).from(site).where(eq(site.key, "home"));
  let sent = false;
  for (const email of to) if (await oneMore(env, now, "all", allOf(env))) sent = (await send(env, waitingMail(email, env.APP_NAME, fresh.map((q) => q.title), results.length, `${kept?.home ?? env.MOVED_TO}/login?waiting`))) || sent;
  if (sent)
    await keep(env, "told", String(Math.max(...fresh.map((q) => q.at))));
}
