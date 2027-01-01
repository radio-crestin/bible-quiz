import { createHmac } from "node:crypto";
import { eq, lt, sql } from "drizzle-orm";
import { mail, user } from "../db/schema";
import { netOf } from "../host/held";
import { addressIn } from "../shared/address";
import { nameIn } from "../shared/listed";
import type { Lang } from "../shared/text";
import { Refused } from "./quizzes";

/** The site can send emails once it has the key for TELNYX_URL and an address to send from. A test site never does. */
export const hasMail = (env: Env) => Boolean(env.TELNYX_API_KEY && env.MAIL_FROM && !env.TRIAL_OF);

/** How many emails may be asked for in a day: by everyone together, for one email address, and from one internet address. All domains together: they count in the main one's table, public.mail.
 * `main`: how many of them only the main one may use, so that another domain never takes them all. */
export const A_DAY = { all: 100, to: 3, from: 10, main: 20 };

export const allOf = ({ SITE }: Pick<Env, "SITE">) => A_DAY.all - (SITE ? A_DAY.main : 0);

/** The day where most people here live: it ends for them at midnight. */
const inRomania = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" });
export const dayOf = (now: number) => inRomania.format(now);

/** One more of the day's `what`, unless there were `most` already: then false. One statement, so that of many who ask at the same moment, at any domain, no more get through than may. */
export const oneMore = async (env: Pick<Env, "DB">, now: number, what: string, most: number): Promise<boolean> =>
  (await env.DB.write((db) => db.insert(mail).values({ day: dayOf(now), what, n: 1 }).onConflictDoUpdate({ target: [mail.day, mail.what], set: { n: sql`${mail.n} + 1` }, setWhere: lt(mail.n, most) }).returning({ n: mail.n }))).length > 0;

/**
 * Takes one of the day's emails for `email`, and says whether there is an account to send it to.
 * Refused or not, the answer is the same with an account and without: whoever asks must not learn which addresses have one.
 */
export async function takeOne(env: Pick<Env, "DB" | "BETTER_AUTH_SECRET" | "SITE">, email: string, ip: string, now: number): Promise<boolean> {
  const hash = (of: string) => createHmac("sha256", env.BETTER_AUTH_SECRET).update(of).digest("base64url");
  // Counted for any address that is typed, with an account or without.
  if (!(await oneMore(env, now, `from:${hash(`from:${netOf(ip)}`)}`, A_DAY.from)) || !(await oneMore(env, now, `to:${hash(`to:${email}`)}`, A_DAY.to))) throw new Refused("mail-often");
  // An address without an account takes none of the day's emails: else made-up ones would use them up.
  const known = sql<number>`(SELECT count(*) FROM ${user} WHERE ${eq(user.email, email)})`;
  const [taken] = await env.DB.write((db) => db.insert(mail).values({ day: dayOf(now), what: "all", n: known })
    .onConflictDoUpdate({ target: [mail.day, mail.what], set: { n: sql`${mail.n} + excluded.n`, asked: sql`${mail.asked} + 1` }, setWhere: lt(mail.n, allOf(env)) }).returning({ known }));
  if (!taken) throw new Refused("mail-full");
  return taken.known > 0;
}

/** One of the day's emails, for somebody that an owner names: it counts for their address and among all, as above. */
export async function takeFor(env: Pick<Env, "DB" | "BETTER_AUTH_SECRET" | "SITE">, email: string, now: number): Promise<boolean> {
  return (await oneMore(env, now, `to:${createHmac("sha256", env.BETTER_AUTH_SECRET).update(`to:${email}`).digest("base64url")}`, A_DAY.to)) && (await oneMore(env, now, "all", allOf(env)));
}

const INVITE = {
  ro: {
    subject: "Acces la administrarea concursurilor de pe {host}",
    why: "Primești acces la administrarea site-ului {host}: vezi conturile, concursurile și jocurile de acolo și hotărăști ce intră în lista publică.",
    button: "Alege o parolă",
    google: "Adresa aceasta este un cont Google? Poți intra și direct cu Google, fără parolă:",
    ends: "Linkul pentru parolă e valabil 7 zile și îl poți folosi o singură dată.",
    not: "Nu știi despre ce este vorba? Nu trebuie să faci nimic. Nu da linkul nimănui.",
  },
  en: {
    subject: "You can now look after the quizzes on {host}",
    why: "You were given access to the admin area of {host}: you see its accounts, quizzes and games, and decide what goes in the public list.",
    button: "Choose a password",
    google: "Is this address a Google account? You can also sign in with Google, without a password:",
    ends: "The password link works once, for 7 days.",
    not: "Don't know what this is about? You don't need to do anything. Don't give the link to anyone.",
  },
};
/** `ro`: the site's name in Romanian. `home`: the domain they are to look after. `google`: whether one can sign in with Google there. */
export function inviteMail(to: string, lang: Lang, ro: string, home: string, token: string, google: boolean): Mail {
  const { host } = new URL(home), words = Object.fromEntries(Object.entries(INVITE[lang]).map(([k, w]) => [k, w.replace("{host}", host)])) as (typeof INVITE)["ro"];
  const { subject, why, button, ends, not } = words, { copy } = RESET[lang], name = nameIn(lang, ro);
  const link = `${home}${addressIn(lang, "/new-password")}#${token}`, signIn = `${home}${addressIn(lang, "/login")}`;
  const html = letter(lang, subject, name, link, `${p(why)}
${linkButton(link, button)}
${google ? bareLink(signIn, words.google).replace("margin-bottom:0;", "margin-bottom:16px;") : ""}
${p(`<b>${ends}</b>`)}
${p(not)}
${bareLink(link, copy)}`);
  return { to, name, subject, html, text: `${name}, ${host}\n\n${why}\n\n${button}:\n${link}\n\n${google ? `${words.google}\n${signIn}\n\n` : ""}${ends}\n\n${not}\n` };
}

const RESET = {
  ro: {
    subject: "Alege o parolă nouă pentru {name}",
    why: "Am primit o cerere de schimbare a parolei pentru contul tău.",
    button: "Alege parola nouă",
    copy: "Dacă butonul nu merge, deschide această adresă:",
    ends: "Linkul e valabil o oră și îl poți folosi o singură dată.",
    not: "Nu ai cerut schimbarea parolei? Nu trebuie să faci nimic. Parola rămâne aceeași. Nu da linkul nimănui.",
  },
  en: {
    subject: "Choose a new password for {name}",
    why: "We received a request to change your account password.",
    button: "Choose a new password",
    copy: "If the button doesn't work, open this address:",
    ends: "The link works once, for one hour.",
    not: "Wasn't it you? You don't need to do anything: your password stays the same. Don't give the link to anyone.",
  },
};

export interface Mail { to: string; name: string; subject: string; text: string; html: string }

const safe = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const p = (inside: string, more = "") => `<p style="margin:0 0 16px;${more}">${inside}</p>`;
/** Which of our domains it is about: the sender may be the same for several. */
const hostOf = (link: string) => new URL(link).host;
/** An email in the site's look. Everything in it is HTML already. */
const letter = (lang: Lang, subject: string, name: string, link: string, body: string) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f1f4fc;color:#121735;font:16px/1.5 Arial,Helvetica,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:28px 24px;background:#ffffff;border-radius:12px">
${p(`${safe(name)}<br><span style="font-size:14px;font-weight:normal;color:#505d79">${hostOf(link)}</span>`, "font-size:20px;font-weight:bold;color:#132998")}
${body}
</div></body></html>`;
const linkButton = (link: string, words: string) => p(`<a href="${link}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:#2432bd;color:#ffffff;font-weight:bold;text-decoration:none">${words}</a>`, "padding:4px 0");
const bareLink = (link: string, words: string) => p(`${words}<br><a href="${link}" style="color:#2432bd;word-break:break-all">${link}</a>`, "margin-bottom:0;font-size:14px;color:#505d79");

/** `link` is made by this site alone, of letters, digits and - only: nothing in it needs escaping. */
export function resetMail(to: string, lang: Lang, ro: string, link: string): Mail {
  const name = nameIn(lang, ro), subject = RESET[lang].subject.replace("{name}", () => name), { why, button, copy, ends, not } = RESET[lang];
  const html = letter(lang, subject, name, link, `${p(why)}
${linkButton(link, button)}
${p(`<b>${ends}</b>`)}
${p(not)}
${bareLink(link, copy)}`);
  return { to, name, subject, html, text: `${name}, ${hostOf(link)}\n\n${why}\n\n${button}:\n${link}\n\n${ends}\n\n${not}\n` };
}

const NAMED = 10;
/** To the site's owner, in the site's first language: the quizzes that people have shared since the last such email, by their names, and how many wait in all. */
export function waitingMail(to: string, name: string, titles: string[], all: number, link: string): Mail {
  const n = titles.length, button = "Citește și aprobă";
  const count = (k: number) => (k === 1 ? "Un concurs nou așteaptă" : `${k}${k % 100 > 0 && k % 100 < 20 ? "" : " de"} concursuri noi așteaptă`);
  const subject = `${count(n)} aprobarea ta`;
  const why = `${count(n)} aprobarea ta pentru lista publică:`;
  // Whoever made the quiz wrote its title: one line of plain words, whatever is in it.
  const lines = [...titles.slice(0, NAMED).map((title) => title.replace(/[\p{C}\p{Z}]+/gu, " ").trim() || "Concurs fără titlu"), ...(n > NAMED ? [`și încă ${n - NAMED}`] : [])];
  const total = all > n ? `Cu cele de dinainte, așteaptă ${all} în total.` : "";
  const html = letter("ro", subject, name, link, `${p(why)}
<ul style="margin:0 0 16px;padding-left:22px">${lines.map((l) => `<li style="margin:0 0 6px">${safe(l)}</li>`).join("")}</ul>
${total && p(total)}
${linkButton(link, button)}
${bareLink(link, RESET.ro.copy)}`);
  return { to, name, subject, html, text: `${name}, ${hostOf(link)}\n\n${why}\n${lines.map((l) => `- ${l}`).join("\n")}\n\n${total && `${total}\n\n`}${button}:\n${link}\n` };
}

/** To the site's owner, in the site's first language: `used` of the `all` quizzes that the AI may choose in a day were asked for, at all domains together. `home`: the main one. */
export function nearlyMail(to: string, name: string, used: number, all: number, home: string): Mail {
  const [some, most] = [used, all].map((n) => n.toLocaleString("ro-RO"));
  const subject = `Azi s-au cerut deja ${some} din cele ${most} de concursuri cu AI`;
  const lines = [
    `Astăzi s-au cerut deja ${some} din cele ${most} de concursuri pe care AI-ul le poate alege într-o zi, pe toate site-urile împreună.`,
    `Dacă se ajunge la ${most}, până la miezul nopții concursurile se mai pot face doar căutând întrebările. Mâine numărătoarea începe din nou.`,
    "Nu trebuie să faci nimic. Primești cel mult un astfel de email pe zi.",
  ];
  return { to, name, subject, html: letter("ro", subject, name, home, lines.map((l) => p(l)).join("\n")), text: `${name}, ${hostOf(home)}\n\n${lines.join("\n\n")}\n` };
}

/** Handed in at TELNYX_URL, to Telnyx or a proxy that takes the same calls: https://developers.telnyx.com/docs/messaging/email/send-email. A second try with the same key never sends the email twice. Whoever asked has their answer by then, so what goes wrong is said in the log: thrown, the sign-in library would keep the reason to itself. True once it is handed in. */
export async function send(env: Env, { to, name, subject, text, html }: Mail): Promise<boolean> {
  const init = {
    method: "POST",
    headers: { authorization: `Bearer ${env.TELNYX_API_KEY}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    // Not followed: a link that Telnyx counts goes through its own address, and this one opens an account.
    body: JSON.stringify({ from: env.MAIL_FROM, from_name: name, to: [to], ...(env.CONTACT && { reply_to: env.CONTACT }), subject, text_body: text, html_body: html, tracking_settings: { open_tracking: false, click_tracking: false } }),
  };
  for (let last = false; ; last = true) {
    // The key and the link go to that address only, never on to where it points.
    const answer = await fetch(`${env.TELNYX_URL}/email_messages`, { ...init, redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch((error: Error) => error);
    if (answer instanceof Response && answer.ok) return await answer.body?.cancel(), true;
    if (last || (answer instanceof Response && answer.status < 500)) return console.error(`An email was not taken: ${answer instanceof Response ? `${answer.status} ${await codesOf(answer)}` : answer.name}`), false;
  }
}
/** Why, without the rest of the answer: that can hold the person's email, and this goes to the log. */
const codesOf = async (answer: Response) => {
  const said = (await answer.json().catch(() => null)) as { errors?: { code?: unknown }[] } | null;
  const errors = said?.errors;
  return Array.isArray(errors) ? errors.map((e) => String(e?.code)).join(" ") : "";
};
