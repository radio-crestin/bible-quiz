import { NAMED, OWNER } from "./auth";
import { allOf, dayOf, hasMail, send, waitingMail } from "./mail";

/** From this hour on, in Romania, so that no email comes at night. */
const FROM_HOUR = 8;
const hourOf = (now: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", hourCycle: "h23" }).format(now));
const keep = "INSERT INTO site (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value";

/** The site's address as whoever shares a quiz sees it: for the link in the owner's email, which no page asks for. */
export const keepHome = (env: Env, home: string) => env.DB.prepare(`${keep} WHERE site.value <> excluded.value`).bind("home", home).run();

/**
 * Every hour (vault.ts), for each domain: one email to its owners about the quizzes shared since the last one, at most one a day. Nothing new, no email.
 * It counts among the day's emails (mail.ts). If it can't be sent, it is not tried again that day: the next one names these too.
 */
export async function tellOwner(env: Env, now: number) {
  if (!hasMail(env) || hourOf(now) < FROM_HOUR) return;
  const { results } = await env.DB.prepare(
    `SELECT shared_at AS at, coalesce(nullif(card::json #>> '{title,ro}', ''), card::json #>> '{title,en}', '') AS title,
       shared_at > coalesce((SELECT value::bigint FROM site WHERE key = 'told'), 0) AS new
     FROM quiz WHERE share = 'waiting' ORDER BY shared_at`,
  ).all<{ at: number; title: string; new: boolean }>();
  const fresh = results.filter((q) => q.new);
  if (!fresh.length) return;
  // At another domain, whoever OWNER_EMAIL names hears of it only while nobody else looks after it, also before they have ever signed in there.
  const first = env.OWNER_EMAIL.trim();
  const { results: owners } = await env.DB.prepare(`SELECT email FROM "user" u WHERE ${env.SITE ? `?1::text IS NOT NULL AND ${NAMED}` : OWNER} ORDER BY "createdAt"`).bind(first).all<{ email: string }>();
  const to = owners.length || !env.SITE || !first ? owners.map((o) => o.email) : [first];
  if (!to.length) return;
  // One statement for each count, so that two who ask at the same moment never send two.
  const one = (what: string, most: number) =>
    env.DB.prepare("INSERT INTO public.mail (day, what, n) VALUES (?1, ?2, 1) ON CONFLICT (day, what) DO UPDATE SET n = mail.n + 1 WHERE mail.n < ?3 RETURNING n").bind(dayOf(now), what, most).first();
  if (!(await one(env.SITE ? `waiting ${env.SITE}` : "waiting", 1))) return;
  const home = (await env.DB.prepare("SELECT value FROM site WHERE key = 'home'").first<{ value: string }>())?.value ?? env.MOVED_TO;
  let sent = false;
  for (const email of to) if (await one("all", allOf(env))) sent = (await send(env, waitingMail(email, fresh.map((q) => q.title), results.length, `${home}/login?waiting`))) || sent;
  if (sent)
    await env.DB.prepare(keep).bind("told", String(Math.max(...fresh.map((q) => q.at)))).run();
}
