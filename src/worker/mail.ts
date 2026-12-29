import { createHmac } from "node:crypto";
import type { Lang } from "../shared/text";
import { Refused } from "./quizzes";

/** The site can send emails once it has the key for TELNYX_URL and an address to send from. */
export const hasMail = (env: Env) => Boolean(env.TELNYX_API_KEY && env.MAIL_FROM);

/** How many emails may be asked for in a day: by everyone together, for one email address, and from one internet address. */
export const A_DAY = { all: 100, to: 3, from: 10 };

/** The day where most people here live: it ends for them at midnight. */
const inRomania = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" });
export const dayOf = (now: number) => inRomania.format(now);

/** An IPv6 address changes by itself within its network, so the network counts as one. */
export function netOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  return [...ip.toLowerCase().split("::")[0]!.split(":"), "0", "0"].slice(0, 3).join(":");
}

/**
 * Takes one of the day's emails for `email`, and says whether there is an account to send it to.
 * Each count is one statement, so that of many who ask at the same moment no more get through than may.
 * Refused or not, the answer is the same with an account and without: whoever asks must not learn which addresses have one.
 */
export async function takeOne(env: Pick<Env, "DB" | "BETTER_AUTH_SECRET">, email: string, ip: string, now: number): Promise<boolean> {
  const day = dayOf(now);
  const hash = (of: string) => createHmac("sha256", env.BETTER_AUTH_SECRET).update(of).digest("base64url");
  const count = (what: string, max: number) =>
    env.DB.prepare("INSERT INTO mail (day, what, n) VALUES (?, ?, 1) ON CONFLICT (day, what) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n").bind(day, what, max).first();
  // Counted for any address that is typed, with an account or without.
  if (!(await count(`from:${hash(`from:${netOf(ip)}`)}`, A_DAY.from)) || !(await count(`to:${hash(`to:${email}`)}`, A_DAY.to))) throw new Refused("mail-often");
  // An address without an account takes none of the day's emails: else made-up ones would use them up.
  const taken = await env.DB.prepare(
    `INSERT INTO mail (day, what, n) VALUES (?1, 'all', (SELECT count(*) FROM user WHERE email = ?2))
     ON CONFLICT (day, what) DO UPDATE SET n = n + excluded.n, asked = asked + 1 WHERE n < ?3
     RETURNING (SELECT count(*) FROM user WHERE email = ?2) AS known`,
  ).bind(day, email, A_DAY.all).first<{ known: number }>();
  if (!taken) throw new Refused("mail-full");
  return taken.known > 0;
}

const RESET = {
  ro: {
    name: "Concurs Biblic",
    subject: "Alege o parolă nouă pentru Concurs Biblic",
    why: "Cineva, probabil tu, a cerut o parolă nouă pentru contul cu acest email.",
    button: "Alege parola nouă",
    copy: "Dacă butonul nu merge, deschide această adresă:",
    ends: "Linkul merge o singură dată, timp de o oră.",
    not: "Nu ai cerut tu? Nu trebuie să faci nimic: parola ta rămâne aceeași. Nu da linkul nimănui.",
  },
  en: {
    name: "Bible Quiz",
    subject: "Choose a new password for Bible Quiz",
    why: "Someone, probably you, asked for a new password for the account with this email.",
    button: "Choose a new password",
    copy: "If the button doesn't work, open this address:",
    ends: "The link works once, for one hour.",
    not: "Wasn't it you? You don't need to do anything: your password stays the same. Don't give the link to anyone.",
  },
};

export interface Mail { to: string; name: string; subject: string; text: string; html: string }

/** `link` is made by this site alone, of letters, digits and - only: nothing in it needs escaping. */
export function resetMail(to: string, lang: Lang, link: string): Mail {
  const { name, subject, why, button, copy, ends, not } = RESET[lang];
  const p = (inside: string, more = "") => `<p style="margin:0 0 16px;${more}">${inside}</p>`;
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${subject}</title></head>
<body style="margin:0;padding:24px 12px;background:#f4f2f9;color:#1c1433;font:16px/1.5 Arial,Helvetica,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:28px 24px;background:#ffffff;border-radius:12px">
${p(name, "font-size:20px;font-weight:bold;color:#3a1a93")}
${p(why)}
${p(`<a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:#4925ac;color:#ffffff;font-weight:bold;text-decoration:none">${button}</a>`, "padding:4px 0")}
${p(`<b>${ends}</b>`)}
${p(not)}
${p(`${copy}<br><a href="${link}" style="color:#4925ac;word-break:break-all">${link}</a>`, "margin-bottom:0;font-size:14px;color:#5f5876")}
</div></body></html>`;
  return { to, name, subject, html, text: `${why}\n\n${button}:\n${link}\n\n${ends}\n\n${not}\n` };
}

/** Handed to the proxy at TELNYX_URL, which has Telnyx deliver it and takes the same calls: https://developers.telnyx.com/docs/messaging/email/send-email. A second try with the same key never sends the email twice. Whoever asked has their answer by then, so what goes wrong is said in the log: thrown, the sign-in library would keep the reason to itself. */
export async function send(env: Env, { to, name, subject, text, html }: Mail): Promise<void> {
  const init = {
    method: "POST",
    headers: { authorization: `Bearer ${env.TELNYX_API_KEY}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    // Not followed: a link that Telnyx counts goes through its own address, and this one opens an account.
    body: JSON.stringify({ from: env.MAIL_FROM, from_name: name, to: [to], ...(env.CONTACT && { reply_to: env.CONTACT }), subject, text_body: text, html_body: html, tracking_settings: { open_tracking: false, click_tracking: false } }),
  };
  for (let last = false; ; last = true) {
    // The key and the link go to that address only, never on to where it points.
    const answer = await fetch(`${env.TELNYX_URL}/email_messages`, { ...init, redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch((error: Error) => error);
    if (answer instanceof Response && answer.ok) return void (await answer.body?.cancel());
    if (last || (answer instanceof Response && answer.status < 500)) return console.error(`An email was not taken: ${answer instanceof Response ? `${answer.status} ${await codesOf(answer)}` : answer.name}`);
  }
}
/** Why, without the rest of the answer: that can hold the person's email, and this goes to the log. */
const codesOf = async (answer: Response) => {
  const said = (await answer.json().catch(() => null)) as { errors?: { code?: unknown }[] } | null;
  const errors = said?.errors;
  return Array.isArray(errors) ? errors.map((e) => String(e?.code)).join(" ") : "";
};
