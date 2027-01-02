import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { mailbox } from "../scripts/local/mailbox";
import * as schema from "../src/db/schema";
import { migrate } from "../src/host/migrate";
import { TestDatabase, freshDatabase } from "../src/host/testing";
import { INVITED } from "../src/shared/protocol";
import { secretOf, sitesIn } from "../src/sites";
import { WISHES } from "../src/worker/choose";
import { Media } from "../src/worker/media";
import { tellOwner } from "../src/worker/waiting";
import { cloudflare } from "./cloudflare";
import { table, viewer } from "./database";
import { Person, READY, SITE, Seat, came, keyIn, mailsTo, sql } from "./support";

setDefaultTimeout(60_000);

/** The other domains of the site under test: scripts/dev.ts. */
const { port } = new URL(SITE);
const EBIBLIA = `ebiblia.localhost:${port}`, RESURSE = `resurse.localhost:${port}`;
const [EB, RC] = [`http://${EBIBLIA}`, `http://${RESURSE}`];
const OWNER = process.env.OWNER_EMAIL ?? "stapan@example.com";
const t = (s: string) => ({ ro: s, en: s });
const quiz = (title: string) => ({ format: "bible-quiz/1", title: t(title), description: t(""), autoAdvance: false, slides: [{ type: "question", text: t(`${title}?`), options: [{ text: t("Da"), correct: true }, { text: t("Nu"), correct: false }], seconds: 240, points: 1000, reference: t("Ioan 3:16"), showText: true }] });
const word = () => `z${crypto.randomUUID().replace(/[^a-z]/g, "")}${crypto.randomUUID().replace(/[^a-z]/g, "")}`;
const at = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;
const me = async (person: Person) => (await person.send("GET", "/api/me")).body;

/** Whoever reads that mailbox chooses a password at that domain, which proves the email there. */
async function proves(email: string, site: string) {
  const link = () => mailsTo(email).then((all) => all.filter((m) => m.text_body.includes(`${site}/`)));
  const before = (await link()).length;
  await Person.signedUp("cineva", email, site).catch(() => {}); // there may be one already
  expect((await new Person(site).send("POST", "/api/forgot", { email, lang: "ro" })).status).toBe(204);
  await came(email, (await mailsTo(email)).length + (before === (await link()).length ? 1 : 0));
  const [mail] = await link();
  expect((await new Person(site).send("POST", "/api/auth/reset-password", { token: keyIn(mail!), newPassword: "numai-a-mea" })).status).toBe(200);
  const person = new Person(site);
  expect((await person.send("POST", "/api/auth/sign-in/email", { email, password: "numai-a-mea" })).status).toBe(200);
  return person;
}

const ADMIN = ["now", "days", "games", "opinions", "people", "quizzes", "warm-up", "notes", "notes/list", `quizzes/${READY}`];
let boss: Person, maria: Person;
const MARIA = at("maria");
beforeAll(async () => {
  await sql("DELETE FROM mail");
  boss = await proves(OWNER, SITE);
  maria = await proves(MARIA, EB);
  expect((await boss.send("POST", `/api/admin/owners?site=${EBIBLIA}`, { email: MARIA })).status).toBe(200);
});

describe("each domain is a site of its own", () => {
  test("the same person has another account at each, and what signs them in at one is nothing at another", async () => {
    const email = at("ana");
    const [here, there] = [await Person.signedUp("ana", email), await Person.signedUp("ana", email, EB)];
    expect((await me(here)).id).not.toBe((await me(there)).id);
    expect((await new Person(RC).send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" })).status).toBe(401);
    // The very cookies of one, sent to another.
    const cookies = (person: Person) => [...(person as any).cookies].map(([k, v]: [string, string]) => `${k}=${v}`).join("; ");
    for (const [from, to] of [[here, EB], [there, SITE], [there, RC]] as const) expect((await new Person(to).send("GET", "/api/me", undefined, { cookie: cookies(from) })).body).toBeNull();
    // Assistants: other keys, and each domain names itself.
    const [a, b] = await Promise.all([SITE, EB].map(async (site) => (await fetch(`${site}/api/auth/jwks`)).json() as any));
    expect(a.keys.map((k: any) => k.kid).filter((kid: string) => b.keys.some((k: any) => k.kid === kid))).toEqual([]);
    expect(((await (await fetch(`${EB}/.well-known/oauth-protected-resource/mcp`)).json()) as any).resource).toBe(`${EB}/mcp`);
  });

  test("a quiz is found, opened and played only where it was made; the ready ones are everywhere", async () => {
    const title = word(), dan = await Person.signedUp("dan", at("dan"), EB);
    const { body: { id } } = await dan.send("POST", "/api/quizzes", quiz(title));
    expect((await dan.send("PUT", `/api/quizzes/${id}/share`, true)).status).toBe(200);
    const waiting = (await maria.send("GET", `/api/admin/quizzes/${id}`)).body;
    expect((await maria.send("POST", `/api/admin/quizzes/${id}/approve`, { version: waiting.version })).body.standing).toBe("public");
    const found = async (site: string) => (await new Person(site).send("GET", `/api/quizzes?search=${title}`)).body.map((q: any) => q.id);
    expect(await Promise.all([EB, SITE, RC].map(found))).toEqual([[id], [], []]);
    for (const site of [SITE, RC]) {
      const other = await Person.signedUp("eva", at("eva"), site);
      expect((await other.send("GET", `/api/quizzes/${id}`)).status).toBe(404);
      expect((await other.send("POST", "/api/games", { quizId: id })).status).toBe(404);
      expect((await other.send("GET", `/api/quizzes/${READY}`)).status).toBe(200);
    }
    // A room is of the domain where it was opened.
    const { code, token } = (await dan.send("POST", "/api/games", { quizId: id })).body;
    expect((await new Person(EB).send("GET", `/api/games/${code}`)).status).toBe(200);
    for (const site of [SITE, RC]) expect((await new Person(site).send("GET", `/api/games/${code}`)).status).toBe(404);
    const [host, phone] = [await Seat.open(code, { role: "host", token }, EB), await Seat.player(code, {}, EB)];
    await host.until((s) => s.view?.names?.[0]?.name === phone.name);
    host.next();
    await phone.phase("ready");
    const playing = async (person: Person, site = "") => (await person.send("GET", `/api/admin/now${site && `?site=${site}`}`)).body.games.filter((g: any) => g.title.ro === title).length;
    expect(await Promise.all([playing(maria), playing(boss, EBIBLIA), playing(boss), playing(boss, RESURSE)])).toEqual([1, 1, 0, 0]);
    host.say({ t: "end" });
  });

  test("an email for a new password has the domain's name, link and sender, and its link works nowhere else", async () => {
    const [here, there] = [at("uitat"), at("uitat")];
    await Promise.all([Person.signedUp("uitat", here, EB), Person.signedUp("uitat", here), Person.signedUp("uitat", there, RC)]);
    await new Person(EB).send("POST", "/api/forgot", { email: here, lang: "ro" });
    await new Person(RC).send("POST", "/api/forgot", { email: there, lang: "en" });
    const [[eb], [rc]] = await Promise.all([came(here, 1), came(there, 1)]);
    expect(eb).toMatchObject({ from: "concurs@ebiblia.example", reply_to: "contact@ebiblia.example" });
    expect(rc).toMatchObject({ from: "concurs@versete-biblice.ro", reply_to: "contact@radiocrestin.ro" }); // no sender of its own yet
    for (const [mail, host, page] of [[eb!, EBIBLIA, "/new-password"], [rc!, RESURSE, "/en/new-password"]] as const) for (const body of [mail.text_body, mail.html_body]) {
      expect(body).toContain(`http://${host}${page}#`);
      expect(body.replaceAll(`http://${host}`, "")).toContain(host); // said, and not only in the link
      expect(body).not.toContain(new URL(SITE).host);
    }
    for (const site of [SITE, RC]) expect((await new Person(site).send("POST", "/api/auth/reset-password", { token: keyIn(eb!), newPassword: "alta-parola" })).body.code).toBe("INVALID_TOKEN");
    expect((await new Person(EB).send("POST", "/api/auth/reset-password", { token: keyIn(eb!), newPassword: "alta-parola" })).status).toBe(200);
    expect((await new Person().send("POST", "/api/auth/sign-in/email", { email: here, password: "o-parola-buna" })).status).toBe(200); // the other account with this email is as it was
  });

  test("the day's emails are one limit for all domains, and the last 20 are the main one's", async () => {
    await sql("DELETE FROM mail");
    const [here, there] = [at("multi"), at("multi")];
    await Promise.all([Person.signedUp("multi", here), Person.signedUp("multi", there, EB)]);
    const ask = async (site: string, email: string) => (await new Person(site).send("POST", "/api/forgot", { email, lang: "ro" })).status;
    expect(await ask(EB, there)).toBe(204);
    expect(await sql("SELECT n FROM mail WHERE what = 'all'")).toEqual([{ n: 1 }]);
    await sql("UPDATE mail SET n = 80 WHERE what = 'all'");
    expect([await ask(EB, there), await ask(SITE, here)]).toEqual([429, 204]);
    await sql("UPDATE mail SET n = 100 WHERE what = 'all'");
    expect(await ask(SITE, here)).toBe(429);
    await sql("DELETE FROM mail");
  });

  test("the day's wishes for a quiz are one limit for all domains too: one owner pays for them", async () => {
    await sql("DELETE FROM wish");
    const ask = (site: string) => new Person(site).send("POST", "/api/wish", { wish: "5 despre Moise" });
    expect((await ask(EB)).status).toBe(200);
    expect(await sql("SELECT n FROM wish WHERE who = 'all'")).toEqual([{ n: 1 }]);
    await sql(`UPDATE wish SET n = ${WISHES.all} WHERE who = 'all'`);
    for (const site of [SITE, EB, RC]) expect(await ask(site)).toMatchObject({ status: 429, body: { error: "ai-full" } });
    await sql("DELETE FROM wish");
  });

  test("a shared link's picture and other addresses are those of its domain", async () => {
    const page = await (await fetch(`${EB}/en/privacy`)).text();
    expect(page).toContain(`content="${EB}/share.png"`);
    expect(page).toContain(`hreflang="ro" href="${EB}/privacy"`);
    expect((await new Person(EB).send("GET", "/api/site")).body.contact).toBe("contact@ebiblia.example");
    const foreign = await new Person(EB).send("POST", "/api/quizzes/check", {}, { origin: SITE });
    expect([foreign.status, foreign.body.error]).toEqual([403, "origin"]); // the main one is as foreign here as any other
  });

  test("a domain has a name of its own in Romanian, wherever the site says it; in English, and at the others, it is as it was", async () => {
    const ours = "Joc Biblic", [ro, en] = ["ro", "en"], ask = async (site: string, path: string, lang = ro!) => (await fetch(site + path, { headers: { "accept-language": lang, "x-forwarded-for": "198.51.100.61" } })).text();
    const pages = ["/", "/login", "/privacy", "/terms", "/assistants", "/quizzes", "/quizzes/people", `/quiz/${READY}`, "/offline", "/index.md", "/terms.md", "/assistants.md", "/site.webmanifest", "/llms.txt"];
    for (const [site, its, not] of [[RC, ours, "Concurs Biblic"], [EB, "Concurs Biblic", ours], [SITE, "Concurs Biblic", ours]] as const) for (const path of pages) {
      const said = (await ask(site, path)).replace(`"name":"Concurs Biblic","item":"${SITE}/"`, ""); // the ready quizzes' lists stand at the main one for a search: below
      expect([site, path, said.includes(its), said.includes(not)]).toEqual([site, path, true, false]);
    }
    const first = await ask(RC, "/"), one = (pattern: RegExp) => pattern.exec(first)?.[1];
    expect([one(/<title>([^<]*)</), one(/og:title" content="([^"]*)/), one(/og:site_name" content="([^"]*)/), one(/web-app-title" content="([^"]*)/), one(/og:image" content="([^"]*)/), one(/data-name="([^"]*)/)])
      .toEqual([...Array(2).fill(`${ours}: concursuri cu întrebări din Biblie`), ours, ours, `${RC}/share-joc.png`, ours]);
    expect(await ask(RC, `/quiz/${READY}`)).toContain(`"name":"Concurs Biblic","item":"${SITE}/"`);
    for (const path of ["/share-joc.png", "/share-plain.png"]) expect((await fetch(RC + path)).headers.get("content-type")).toBe("image/png");
    const english = await ask(RC, "/en/", en), app = JSON.parse(await ask(RC, "/site.webmanifest"));
    expect([/<title>([^<]*)</.exec(english)?.[1], /web-app-title" content="([^"]*)/.exec(english)?.[1], JSON.parse(await ask(RC, "/site.en.webmanifest")).name]).toEqual(["Bible Quiz: free games with Bible questions", "Bible Quiz", "Bible Quiz"]);
    expect([app.name, app.short_name, app.start_url, app.icons.length]).toEqual([ours, ours, "/?app=ro", 4]);
    const email = at("cu-nume");
    await Person.signedUp("ana", email, RC);
    await sql("DELETE FROM mail");
    for (const lang of ["ro", "en"]) expect((await new Person(RC).send("POST", "/api/forgot", { email, lang })).status).toBe(204);
    const mails = await came(email, 2), of = (link: string) => mails.find((m) => m.text_body.includes(`${RC}${link}`))!;
    expect(of("/new-password")).toMatchObject({ from_name: ours, subject: `Alege o parolă nouă pentru ${ours}` });
    expect(of("/en/new-password")).toMatchObject({ from_name: "Bible Quiz", subject: "Choose a new password for Bible Quiz" });
    expect(JSON.stringify(mails)).not.toContain("Concurs Biblic");
  });

  test("nothing that the site asks its database names another part of it, but for the counts of emails and wishes, the Bible, the site's own questions by category, and the games being played", async () => {
    const shared = Object.values(schema).flatMap((t) => (is(t, PgTable) && getTableConfig(t).schema ? [getTableConfig(t).name] : []));
    expect(shared.sort()).toEqual(["live", "live_alarm", "mail", "question_rank", "verse", "wish"]);
    const named = new Set<string>();
    for await (const file of new Bun.Glob("**/*.ts").scan({ cwd: "src/worker", absolute: true })) for (const [, what] of (await Bun.file(file).text()).matchAll(/\bpublic\.("?\w+)/g)) named.add(what!);
    expect([...named].sort()).toEqual(["mail", "wish"]);
    const parts = await sql(`SELECT table_schema AS part, count(*)::int AS n FROM information_schema.tables WHERE table_schema IN ('public', '${EBIBLIA}', '${RESURSE}') AND table_name NOT LIKE 'live%' GROUP BY 1 ORDER BY 1`);
    expect(parts.map((p) => p.part)).toEqual([EBIBLIA, "public", RESURSE]);
    expect(new Set(parts.map((p) => p.n)).size).toBe(1);
  });
});

describe("who looks after a domain", () => {
  const nowhere = { status: 404, body: { error: "missing" } };

  test("sees and changes that one alone, whatever they ask for", async () => {
    expect((await boss.send("POST", `/api/admin/owners?site=${EBIBLIA}`, { email: MARIA.toUpperCase() })).body.owners).toContainEqual({ email: MARIA, name: "", state: "proven" });
    expect(await me(maria)).toMatchObject({ owner: true, email: MARIA });
    expect(await me(maria)).not.toHaveProperty("all");
    for (const path of ADMIN) expect([path, (await maria.send("GET", `/api/admin/${path}`)).status]).toEqual([path, 200]);
    const mail = at("doar-aici");
    await Person.signedUp("ion", mail);
    expect((await boss.send("GET", `/api/admin/people?search=${mail}`)).body.total).toBe(1);
    expect((await maria.send("GET", `/api/admin/people?search=${mail}`)).body.total).toBe(0);
    // Not by naming a domain, theirs among them: for them there is no such thing.
    for (const site of [new URL(SITE).host, RESURSE, EBIBLIA, "", "x"]) for (const way of ["/api/", "/-/"]) {
      for (const path of [...ADMIN, "sites", "owners"]) expect(await maria.send("GET", `${way}admin/${path}?site=${site}`)).toMatchObject(nowhere);
      for (const act of ["approve", "refuse"]) expect(await maria.send("POST", `${way}admin/quizzes/${READY}/${act}?site=${site}`, { version: 1 })).toMatchObject(nowhere);
      expect(await maria.send("PUT", `${way}admin/quizzes/${READY}?site=${site}`, { version: 1, quiz: quiz("Luat") })).toMatchObject(nowhere);
      for (const method of ["POST", "DELETE"]) expect(await maria.send(method, `${way}admin/owners?site=${site}`, { email: MARIA })).toMatchObject(nowhere);
    }
    for (const [method, path] of [["GET", "sites"], ["POST", "owners"], ["DELETE", "owners"]] as const) expect(await maria.send(method, `/api/admin/${path}`, method === "GET" ? undefined : { email: MARIA })).toMatchObject(nowhere);
    // Anybody's quiz there, and none made elsewhere; nor does the user change one there from here, the ready ones with the same name among them.
    const [here, there] = await Promise.all([SITE, EB].map(async (site) => (await (await Person.signedUp("autor", undefined, site)).send("POST", "/api/quizzes", quiz(word()))).body.id));
    const change = async (by: Person, id: string, site = "") => (await by.send("PUT", `/api/admin/quizzes/${id}${site}`, { version: 1, quiz: quiz("Corectat") })).status;
    expect([await change(maria, here), await change(boss, there), await change(boss, there, `?site=${EBIBLIA}`), await change(boss, READY, `?site=${EBIBLIA}`)]).toEqual([404, 404, 404, 404]);
    expect([await change(maria, there), await change(boss, here)]).toEqual([200, 200]);
    // The same person elsewhere is nobody.
    const elsewhere = await proves(MARIA, RC);
    expect(await me(elsewhere)).toMatchObject({ owner: false });
    for (const path of ADMIN) expect(await elsewhere.send("GET", `/api/admin/${path}`)).toMatchObject(nowhere);
  });

  test("the user sees every domain, from the main one alone", async () => {
    expect(await me(boss)).toMatchObject({ owner: true, all: true });
    const { body: sites } = await boss.send("GET", "/api/admin/sites");
    expect(sites.map((s: any) => [s.site, s.main, s.sender])).toEqual([[new URL(SITE).host, true, "concurs@versete-biblice.ro"], [EBIBLIA, false, "concurs@ebiblia.example"], [RESURSE, false, "concurs@versete-biblice.ro"]]);
    for (const { site, totals } of sites) expect((await boss.send("GET", `/api/admin/now?site=${site}`)).body.totals).toEqual(totals);
    for (const path of ADMIN) expect((await boss.send("GET", `/api/admin/${path}?site=${RESURSE}`)).status).toBe(200);
    for (const site of ["x", "", "public", "__proto__"]) expect(await boss.send("GET", `/api/admin/now?site=${site}`)).toMatchObject(nowhere);
    // At another domain the same email, proven there too, is that one's owner and nothing more.
    const there = await proves(OWNER, RC);
    expect(await me(there)).toMatchObject({ owner: true });
    expect(await me(there)).not.toHaveProperty("all");
    for (const path of ["sites", `now?site=${EBIBLIA}`, `people?site=${new URL(SITE).host}`]) expect(await there.send("GET", `/api/admin/${path}`)).toMatchObject(nowhere);
    expect(await there.send("POST", "/api/admin/owners", { email: at("x") })).toMatchObject(nowhere);
  });

  test("one who is named has to prove the email first, and is out at once when taken off", async () => {
    const email = at("noul"), named = async (site: string) => (await boss.send("GET", "/api/admin/sites")).body.find((s: any) => s.site === site).owners.find((o: any) => o.email === email)?.state;
    const send = (method: string, body: unknown = { email }) => boss.send(method, `/api/admin/owners?site=${RESURSE}`, body);
    expect((await send("POST")).status).toBe(200);
    expect((await send("POST")).body.owners.filter((o: any) => o.email === email)).toHaveLength(1); // twice is once
    expect([await named(RESURSE), await named(EBIBLIA)]).toEqual(["none", undefined]);
    const thief = await Person.signedUp("hotul", email, RC);
    expect(await named(RESURSE)).toBe("unproven");
    expect(await me(thief)).toMatchObject({ owner: false });
    expect(await thief.send("GET", "/api/admin/now")).toMatchObject(nowhere);
    const real = await proves(email, RC);
    expect(await named(RESURSE)).toBe("proven");
    expect((await real.send("GET", "/api/admin/people")).status).toBe(200);
    expect(await me(thief)).toBeNull();
    // An owner of the main one, too, is an owner of that one alone.
    const second = at("al-doilea"), here = await proves(second, SITE);
    expect((await boss.send("POST", "/api/admin/owners", { email: second })).status).toBe(200);
    expect((await here.send("GET", "/api/admin/now")).status).toBe(200);
    for (const path of ["sites", `now?site=${EBIBLIA}`]) expect(await here.send("GET", `/api/admin/${path}`)).toMatchObject(nowhere);

    expect((await send("DELETE")).body.owners.some((o: any) => o.email === email)).toBe(false);
    expect((await boss.send("DELETE", "/api/admin/owners", { email: second })).status).toBe(200);
    for (const person of [real, here]) {
      expect(await me(person)).toMatchObject({ owner: false });
      expect(await person.send("GET", "/api/admin/people")).toMatchObject(nowhere);
    }
    // Who deletes the account goes off the list too, but not by deleting one that only claims the email.
    for (const [email, person, left] of [[MARIA + "x", await Person.signedUp("x", MARIA + "x", RC), true], [second, await proves(second, RC), false]] as const) {
      await send("POST", { email });
      expect("looksAfterThisDomainSince" in (await person.send("GET", "/api/me/data")).body).toBe(!left); // whoever only typed that email does not learn that it is on the list
      expect((await person.send("POST", "/api/auth/delete-user", { password: left ? "o-parola-buna" : "numai-a-mea" })).status).toBe(200);
      expect((await boss.send("GET", "/api/admin/sites")).body.find((s: any) => s.site === RESURSE).owners.some((o: any) => o.email === email)).toBe(left);
    }
    for (const wrong of [{ email: "nu-e-email" }, {}, []]) expect((await send("POST", wrong)).status).toBe(422);
  });

  test("who is named gets an email whose link makes them its owner, once, there alone, and only while they are named", async () => {
    await sql("DELETE FROM mail");
    const email = at("invitat"), name = (method: string, lang = "ro") => boss.send(method, `/api/admin/owners?site=${EBIBLIA}`, { email, lang });
    const choose = async (site: string, token: string, newPassword = "aleasa-de-mine") => (await new Person(site).send("POST", "/api/auth/reset-password", { token, newPassword })).status;
    const works = async (site: string, token: string) => (await new Person(site).send("POST", "/api/forgot/link", { token })).body.works;
    expect((await name("POST")).body).toEqual({ owners: expect.arrayContaining([{ email, name: "", state: "none" }]), told: true });
    const [first] = await came(email, 1);
    expect(first).toMatchObject({ from: "concurs@ebiblia.example", to: [email], subject: `Acces la administrarea concursurilor de pe ${EBIBLIA}` });
    expect(first!.text_body).toContain(`${EB}/new-password#`);
    expect(first!.text_body).not.toContain("Google"); // there is none here
    // Nothing is made before it is used, and nobody finds the key in the database.
    expect(await sql(`SELECT 1 FROM "${EBIBLIA}"."user" WHERE email = '${email}'`)).toEqual([]);
    const key = keyIn(first!);
    expect(key).toStartWith(INVITED); // by this the page says, once it is over, whom to ask for another
    expect(JSON.stringify(await sql(`SELECT * FROM "${EBIBLIA}".verification WHERE value = '${email}'`))).not.toContain(key);
    expect([await works(EB, key), await works(SITE, key), await works(RC, key)]).toEqual([true, false, false]);
    for (const site of [SITE, RC]) expect(await choose(site, key)).toBe(400);
    expect(await choose(EB, key, "scurta")).toBe(400);
    // Somebody signed up with their email meanwhile: whoever has the mailbox gets in, and the other one is out.
    const thief = await Person.signedUp("hotul", email, EB);
    expect(await choose(EB, key)).toBe(200);
    expect([await works(EB, key), await choose(EB, key, "inca-o-parola")]).toEqual([false, 400]);
    expect(await me(thief)).toBeNull();
    const person = new Person(EB);
    expect((await person.send("POST", "/api/auth/sign-in/email", { email, password: "aleasa-de-mine" })).status).toBe(200);
    expect(await me(person)).toMatchObject({ owner: true });
    expect((await name("POST")).body.told).toBeNull(); // they have what they need

    // Who proved the email in another way first has no use for the link any more, and an old email must not open their account.
    const other = at("altfel");
    await boss.send("POST", `/api/admin/owners?site=${EBIBLIA}`, { email: other });
    const [unused] = await came(other, 1);
    const owner = await proves(other, EB);
    expect([await works(EB, keyIn(unused!)), await choose(EB, keyIn(unused!), "a-hotului")]).toEqual([false, 400]);
    expect(await me(owner)).toMatchObject({ owner: true });

    // Taken off before they opened it, or named anew: the older link is dead.
    const late = at("tarziu"), send = (method: string) => boss.send(method, `/api/admin/owners?site=${RESURSE}`, { email: late, lang: "en" });
    await send("POST");
    const [mail] = await came(late, 1);
    expect(mail!.text_body).toContain(`${RC}/en/new-password#`);
    await send("DELETE");
    await send("POST");
    const [newer] = await came(late, 2);
    expect([await works(RC, keyIn(mail!)), await choose(RC, keyIn(mail!)), await works(RC, keyIn(newer!))]).toEqual([false, 400, true]);
    await sql(`UPDATE "${RESURSE}".verification SET "expiresAt" = now() - interval '1 second' WHERE value = '${late}'`);
    expect([await works(RC, keyIn(newer!)), await choose(RC, keyIn(newer!))]).toEqual([false, 400]);
    await sql("UPDATE mail SET n = 80 WHERE what = 'all'"); // the day's are used up: they are on the list all the same, and the answer says so
    expect((await boss.send("POST", `/api/admin/owners?site=${RESURSE}`, { email: at("fara") })).body.told).toBe(false);
    await sql("DELETE FROM mail");
  });

  test("hears of quizzes that wait there; the user does only while nobody else would", async () => {
    const { d1, db } = await table(["ana", "dan", "olga"]);
    const box = mailbox(0);
    try {
      const env = { APP_NAME: "Joc Biblic", DB: d1, SITE: "quiz.example.net", OWNER_EMAIL: "stapan@example.com", TELNYX_API_KEY: "local", TELNYX_URL: box.url.origin, MAIL_FROM: "concurs@example.com", CONTACT: "", MOVED_TO: "https://quiz.example.net" } as unknown as Env;
      const on = (day: number) => Date.UTC(2026, 6, day, 9);
      const told = async () => ((await (await fetch(`${box.url.origin}/mails`)).json()) as { to: string[]; text_body: string }[]);
      const share = (id: string, when: number) => db.query("INSERT INTO quiz (id, owner_id, questions, data, created_at, updated_at, share, shared_at) VALUES (?, 'dan', 1, ?, 0, 0, 'waiting', ?)").run(id, JSON.stringify(quiz(id)), when);
      await share("unu", on(1));
      await tellOwner(env, on(2));
      const [first] = await told();
      expect(first!.to).toEqual(["stapan@example.com"]);
      expect(first!.text_body).toContain("https://quiz.example.net/login?waiting");
      await db.run(`INSERT INTO owner (email, added_at) VALUES ('ana@example.com', 0), ('olga@example.com', 0)`);
      await db.run(`UPDATE "user" SET "emailVerified" = false WHERE id = 'olga'`); // named, not proven
      await share("doi", on(3));
      await tellOwner(env, on(4));
      expect((await told()).map((m) => m.to)).toEqual([["ana@example.com"], ["stapan@example.com"]]); // the newest first
    } finally { await box.stop(true); }
  });
});

test("the AI's quizzes of a day are counted for all domains together, and the user hears once when 80% of them were asked for", async () => {
  const day = "to_char(now() AT TIME ZONE 'Europe/Bucharest', 'YYYY-MM-DD')", about = async () => (await mailsTo(OWNER)).filter((m) => m.subject.includes("concursuri cu AI"));
  const wish = async (site: string) => expect((await new Person(site).send("POST", "/api/wish", { wish: "3 despre Moise" })).status).toBe(200);
  await sql("DELETE FROM mail");
  await sql(`INSERT INTO wish (day, who, n) VALUES (${day}, 'all', 798) ON CONFLICT (day, who) DO UPDATE SET n = 798`);
  const before = (await about()).length;
  await wish(SITE);
  await wish(EB);
  await wish(RC);
  for (const end = Date.now() + 20_000; Date.now() < end && (await about()).length === before; ) await Bun.sleep(50);
  expect((await sql("SELECT n FROM wish WHERE who = 'all'"))[0].n).toBe(801);
  expect((await about()).slice(0, -before || undefined).map((m) => m.to)).toEqual([[OWNER]]);
  await sql("DELETE FROM wish");
  await sql("DELETE FROM mail");
});

describe("the setting", () => {
  test("names each domain as a browser does, never twice, and nothing it doesn't know", () => {
    expect(sitesIn(" ", ["a.example"])).toEqual([]);
    expect(sitesIn('{"b.example": {}, "c.example:81": {"MAIL_FROM": "x@c.example", "APP_NAME": "Joc Biblic"}}', ["a.example"])).toEqual([{ host: "b.example", settings: {} }, { host: "c.example:81", settings: { MAIL_FROM: "x@c.example", APP_NAME: "Joc Biblic" } }]);
    for (const wrong of ["b.example", "[]", '{"https://b.example": {}}', '{"B.example": {}}', '{"b.example/": {}}', '{"public": {}}', '{"b.example\\"": {}}', `{"${"b".repeat(60)}.example": {}}`, '{"b.example": {"OWNER_EMAIL": "x@b.example"}}', '{"b.example": {"MAIL_FROM": "nu"}}', '{"b.example": {"APP_NAME": " "}}', '{"a.example": {}}'])
      expect(() => sitesIn(wrong, ["a.example"])).toThrow();
    const secrets = ["", "b.example", "c.example"].map((SITE) => secretOf({ SITE, BETTER_AUTH_SECRET: "s".repeat(32) }));
    expect(secrets[0]).toBe("s".repeat(32)); // whoever is signed in at the main one stays so
    expect(new Set(secrets).size).toBe(3);
  });
});

describe("pictures and videos", () => {
  test("a file belongs to the domain where it was sent: its quiz has it there, and nobody of another domain can use it or take it away", async () => {
    const [ana, dan] = [await Person.signedUp("ana", at("ana"), EB), await Person.signedUp("dan")];
    const bytes = new Uint8Array(Bun.spawnSync(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x200:d=0.04", "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"]).stdout);
    const { id } = (await ana.send("POST", "/-/media", { size: bytes.length })).body;
    expect((await dan.send("PUT", `/-/media/${id}?at=0`, bytes)).status).toBe(404);
    expect((await ana.send("PUT", `/-/media/${id}?at=0`, bytes)).body).toEqual({ at: bytes.length });
    const where = async () => (await sql(`SELECT (SELECT count(*)::int FROM "${EBIBLIA}".media WHERE id = '${id}') AS there, (SELECT count(*)::int FROM public.media WHERE id = '${id}') AS here`))[0];
    expect(await where()).toEqual({ there: 1, here: 0 });
    const stand = async (who: Person) => (await who.send("GET", `/-/media?ids=${id}`)).body[id];
    for (const end = Date.now() + 20_000; (await stand(ana)).state !== "ready"; await Bun.sleep(100)) if (Date.now() > end) throw new Error("not made ready");
    expect(await stand(dan)).toBeUndefined();

    const media = { id, kind: "picture" }, whole = quiz("Cu o poză"), withIt = { ...whole, slides: [{ ...whole.slides[0], media }] };
    const made = (await ana.send("POST", "/api/quizzes", withIt)).body;
    expect(made.quiz.slides[0].media).toEqual(media);
    expect((await dan.send("POST", "/api/quizzes", withIt)).body.quiz.slides[0].media).toBeUndefined();
    await dan.send("DELETE", `/api/media/${id}`);
    expect(await where()).toEqual({ there: 1, here: 0 });
    // In a game there, and for whoever looks after them all, who reads it before it is for everyone.
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id })).body;
    const [host, phone] = [await Seat.open(code, { role: "host", token }, EB), await Seat.player(code, {}, EB)];
    await host.until((s) => s.view?.players === 1);
    host.next();
    await phone.until((s) => s.view!.slide?.type === "question");
    expect((phone.view!.slide as any).media).toMatchObject({ kind: "picture", width: 320, height: 200 });
    for (const seat of [host, phone]) seat.leave();
    expect(JSON.stringify((await boss.send("GET", `/api/admin/quizzes/${made.id}?site=${EBIBLIA}`)).body)).toContain(`/media/${id}/`);
  });

  test("the room for all the files is one, whichever domain they were sent at; a person's is their own", async () => {
    const { db, url } = await freshDatabase("migrations"), HOST = "b.example";
    await migrate(db, "migrations", [HOST]);
    const there = new TestDatabase(url, { schema: HOST });
    const who = { ...viewer, id: "ana", owner: false };
    for (const part of [db, there]) await part.prepare('INSERT INTO "user" (id, name, email, "emailVerified") VALUES (?, ?, ?, false)').bind("ana", "ana", "ana@example.com").run();
    const [one, two] = [db, there].map((part) => new Media(part, "http://127.0.0.1:9", "known", { person: 3000, all: 4000 }, ["public", HOST]));
    await one!.begin(who, 1000); // each may grow to 1,500
    await two!.begin(who, 1000);
    await expect(two!.begin(who, 1000)).rejects.toBeDefined();
    await expect(one!.begin(who, 1000)).rejects.toBeDefined();
    expect(await Promise.all([db, there].map(async (part) => (await part.prepare("SELECT count(*)::int AS n FROM media").first<{ n: number }>())!.n))).toEqual([1, 1]);
    await Promise.all([db.close(), there.close()]);
  });
});

test("the questions to look at are each domain's own: what is decided at one stays there", async () => {
  const list = async (site?: string) => (await boss.send("GET", `/api/admin/doubts${site ? `?site=${site}` : ""}`)).body;
  const [here, there] = [await list(), await list(EBIBLIA)], [one] = there.open;
  expect(there.open.length).toBeGreaterThan(0);
  expect((await maria.send("GET", "/api/admin/doubts")).body.open.length).toBe(there.open.length);
  expect((await maria.send("GET", `/api/admin/doubts?site=${EBIBLIA}`)).status).toBe(404); // as every address with another domain in it
  expect((await boss.send("POST", `/api/admin/doubts/decide?site=${EBIBLIA}`, { id: one.id, decision: "kept", was: one.question })).status).toBe(200);
  expect([(await list(EBIBLIA)).open.length, (await list()).open.length]).toEqual([there.open.length - 1, here.open.length]);
  expect((await boss.send("POST", `/api/admin/doubts/undo?site=${EBIBLIA}`, { id: one.id })).status).toBe(200);
  expect((await list(EBIBLIA)).open.length).toBe(there.open.length);
});

test("a note on a question is of the domain where it was written, also on a question that every domain has", async () => {
  const [mine, theirs] = [at("nota-mea"), at("nota-lor")], notes = async (person: Person, site = "") => (await person.send("GET", `/api/admin/notes${site}`)).body[id]?.said;
  const id = (await sql(`SELECT data::json #>> '{slides,0,id}' AS id FROM quiz WHERE id = '${READY}'`))[0].id, write = (person: Person, said: string, was = "", site = "") => person.send("PUT", `/api/admin/notes${site}`, { id, quiz: READY, said, was });
  expect((await write(boss, mine)).status).toBe(200);
  expect(await notes(maria)).toBeUndefined();
  expect((await write(maria, theirs)).status).toBe(200);
  expect((await write(maria, "", mine, `?site=${new URL(SITE).host}`)).status).toBe(404);
  // The site's owner sees theirs when they look at that domain, as all else there.
  expect([await notes(boss), await notes(maria), await notes(boss, `?site=${EBIBLIA}`), await notes(boss, `?site=${RESURSE}`)]).toEqual([mine, theirs, theirs, undefined]);
  expect([(await write(boss, "", mine)).status, (await write(maria, "", theirs)).status]).toEqual([200, 200]);
});

describe("through its owner's Cloudflare, as they find it", () => {
  let edge: Awaited<ReturnType<typeof cloudflare>>;
  beforeAll(async () => void (edge = await cloudflare({ to: SITE })));
  afterAll(() => edge.stop());
  const page = async (path: string, host: string) => (await fetch(`${edge.origin}${path}`, { headers: { host } })).text();

  test("no page of another domain is changed on its way: not its emails, nor its scripts", async () => {
    for (const path of ["/", "/en", "/privacy", "/en/privacy", "/login", "/admin", "/offline"]) {
      const sent = await (await fetch(`${EB}${path}`)).text();
      expect(sent).toMatch(path === "/offline" ? /<html/ : /<script data-cfasync="false" type="module"[^>]* src=/);
      expect([path, await page(path, EBIBLIA)]).toEqual([path, sent]);
      expect((await fetch(`${SITE}${path}`)).headers.get("cache-control")).not.toContain("no-transform"); // the main one is ours, with settings of its own
    }
    // Were nothing said, it would be: this is what the check above would see.
    const ours = await page("/en/privacy", `127.0.0.1:${port}`);
    expect(ours).toContain("email-protection");
    expect(ours).toContain("beacon.min.js");
  });

  test("an account, its emails and a game work, each at that domain", async () => {
    const way = edge.origin, from = { host: EBIBLIA, origin: EB }, email = at("oaspete");
    const person = new Person(way), send = (method: string, path: string, body?: unknown) => person.send(method, path, body, from);
    expect((await send("POST", "/api/auth/sign-up/email", { name: "oaspete", email, password: "o-parola-buna" })).status).toBe(200);
    expect((await send("GET", "/api/me")).body.email).toBe(email);
    expect((await send("POST", "/api/forgot", { email, lang: "ro" })).status).toBe(204);
    const [mail] = await came(email, 1);
    expect(mail!.text_body).toContain(`${EB}/new-password#`);
    expect((await send("POST", "/api/auth/reset-password", { token: keyIn(mail!), newPassword: "alta-parola-buna" })).status).toBe(200);
    expect((await send("POST", "/api/auth/sign-in/email", { email, password: "alta-parola-buna" })).status).toBe(200);
    const { body } = await send("POST", "/api/games", { quizId: READY });
    const host = await Seat.open(body.code, { role: "host", token: body.token }, way, { from });
    const player = await Seat.player(body.code, { from }, way);
    await host.until((s) => s.view?.players === 1);
    host.next();
    await player.until((s) => s.view!.phase !== "lobby");
    for (const seat of [host, player]) seat.leave();
  });
});

describe("behind a proxy, at real names", () => {
  let running: Bun.Subprocess<"ignore", "pipe", "inherit">, site = "";
  const MAIN = "concurs.principal.test", OTHER = "concurs.altul.test";
  beforeAll(async () => {
    const { db, url } = await freshDatabase("migrations");
    await migrate(db, "migrations", [OTHER]);
    await db.close();
    const env = { ...process.env, DATABASE_URL: url, PORT: "0", HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: "tests", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret", HOSTS: MAIN, MOVED_FROM: "", MOVED_TO: `https://${MAIN}`, SITES: JSON.stringify({ [OTHER]: {} }) };
    running = Bun.spawn(["bun", "--preload", "./tests/google-fake.ts", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
    let said = "";
    for await (const chunk of running.stdout.pipeThrough(new TextDecoderStream())) if ((site = (said += chunk).match(/is at (\S+)$/m)?.[1] ?? "")) break;
    expect(site).not.toBe("");
  });
  afterAll(async () => (running.kill(), void (await running.exited)));
  const as = (host: string) => ({ host, origin: `https://${host}`, "x-forwarded-proto": "https" });

  test("Google sends each person back to the domain they came from, and they are signed in there alone", async () => {
    const who = { sub: "g-1", email: at("google"), email_verified: true };
    for (const host of [MAIN, OTHER]) {
      const person = new Person(site);
      const { body } = await person.send("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL: "/panel", errorCallbackURL: "/login" }, as(host));
      const google = new URL(body.url), state = google.searchParams.get("state")!;
      expect(google.searchParams.get("redirect_uri")).toBe(`https://${host}/api/auth/callback/google`);
      const back = `/api/auth/callback/google?${new URLSearchParams({ state, code: JSON.stringify(who) })}`;
      // The same answer from Google, brought to the other domain: nothing.
      const wrong = host === MAIN ? OTHER : MAIN;
      await person.send("GET", back, undefined, { ...as(wrong), "sec-fetch-mode": "navigate" });
      expect((await person.send("GET", "/api/me", undefined, as(wrong))).body).toBeNull();
      const { location } = await person.send("GET", back, undefined, { ...as(host), "sec-fetch-mode": "navigate" });
      expect(new URL(location!, `https://${host}`).href).toBe(`https://${host}/panel`);
      expect((await person.send("GET", "/api/me", undefined, as(host))).body).toMatchObject({ email: who.email });
    }
  });

  test("Google's word on who somebody is, brought by a page, signs nobody in: a page of another domain could have got it", async () => {
    for (const host of [MAIN, OTHER]) {
      const { status, body } = await new Person(site).send("POST", "/api/auth/sign-in/social", { provider: "google", idToken: { token: "a.b.c" } }, as(host));
      expect([status, body.code]).toEqual([404, "ID_TOKEN_NOT_SUPPORTED"]); // it was not even read
      const person = new Person(site);
      await person.send("POST", "/api/auth/sign-up/email", { name: "x", email: at("lipit"), password: "o-parola-buna" }, as(host));
      const linked = await person.send("POST", "/api/auth/link-social", { provider: "google", idToken: { token: "a.b.c" } }, as(host));
      expect([linked.status, linked.body.code]).toEqual([404, "ID_TOKEN_NOT_SUPPORTED"]);
    }
  });

  test("an address that is on neither list is refused, whatever it asks for", async () => {
    for (const host of ["concurs.strain.test", "altul.test", `x.${OTHER}`, `${OTHER}.evil.test`, `${OTHER}.`, "127.0.0.1", "localhost"]) for (const path of ["/", "/api/site", "/api/auth/jwks", "/mcp"])
      expect([host, path, (await new Person(site).send("GET", path, undefined, as(host))).status]).toEqual([host, path, 421]);
    for (const host of [MAIN, OTHER]) expect((await new Person(site).send("GET", "/api/site", undefined, as(host))).status).toBe(200);
  });
});
