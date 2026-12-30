import { OWNER } from "./auth";
import { A_DAY, dayOf, hasMail, send, waitingMail } from "./mail";

/** From this hour on, in Romania, so that no email comes at night. */
const FROM_HOUR = 8;
const hourOf = (now: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", hourCycle: "h23" }).format(now));
const keep = "INSERT INTO site (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value";

/** The site's address as whoever shares a quiz sees it: for the link in the owner's email, which no page asks for. */
export const keepHome = (env: Env, home: string) => env.DB.prepare(`${keep} WHERE site.value <> excluded.value`).bind("home", home).run();

/**
 * Every hour (vault.ts): one email to the site's owner about the quizzes shared since the last one, at most one a day. Nothing new, no email.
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
  const owner = await env.DB.prepare(`SELECT email FROM "user" u WHERE ${OWNER}`).bind(env.OWNER_EMAIL.trim()).first<{ email: string }>();
  if (!owner) return;
  // One statement for each count, so that two who ask at the same moment never send two.
  const one = (what: string, most: number) =>
    env.DB.prepare("INSERT INTO mail (day, what, n) VALUES (?1, ?2, 1) ON CONFLICT (day, what) DO UPDATE SET n = mail.n + 1 WHERE mail.n < ?3 RETURNING n").bind(dayOf(now), what, most).first();
  if (!(await one("waiting", 1)) || !(await one("all", A_DAY.all))) return;
  const home = (await env.DB.prepare("SELECT value FROM site WHERE key = 'home'").first<{ value: string }>())?.value ?? env.MOVED_TO;
  if (await send(env, waitingMail(owner.email, fresh.map((q) => q.title), results.length, `${home}/admin/quizzes?show=waiting`)))
    await env.DB.prepare(keep).bind("told", String(Math.max(...fresh.map((q) => q.at)))).run();
}
