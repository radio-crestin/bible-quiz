import { beforeEach, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { netOf } from "../src/host/held";
import { dayOf, resetMail, send } from "../src/worker/mail";
import { OLD_SITE, Person, SITE, came, keyIn, mailsTo, sql } from "./support";

setDefaultTimeout(60_000);

const [OLD, NEW] = ["o-parola-buna", "alta-parola-buna"];
const at = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;
const ask = (email: string, lang = "ro", person = new Person()) => person.send("POST", "/api/forgot", { email, lang });
const change = (token: string, newPassword = NEW) => new Person().send("POST", "/api/auth/reset-password", { token, newPassword });
const works = async (token: string) => (await new Person().send("POST", "/api/forgot/link", { token })).body.works;
const signIn = async (email: string, password: string) => (await new Person().send("POST", "/api/auth/sign-in/email", { email, password })).status;

beforeEach(async () => void (await sql("DELETE FROM mail"))); // each test has a day of its own

describe("a forgotten password", () => {
  test("a link by email sets a new one, once; the old one and everyone signed in with it are out", async () => {
    const email = at("uitat");
    const before = await Person.signedUp("uitat", email);
    const { body: { id } } = await before.send("GET", "/api/me");
    await sql(`INSERT INTO "oauthClient" (id, "clientId", scopes, "redirectUris") VALUES ('${id}', '${id}', '[]', '[]')`);
    await sql(`INSERT INTO "oauthConsent" (id, "clientId", "userId", scopes, "createdAt", "updatedAt") VALUES ('${id}', '${id}', '${id}', '[]', now(), now())`);
    await sql(`INSERT INTO "oauthRefreshToken" (id, token, "clientId", "userId", scopes, "expiresAt", "createdAt") VALUES ('${id}', '${id}', '${id}', '${id}', '[]', '2999-01-01', now())`);

    expect((await ask("fara-adresa")).status).toBe(422);
    expect(await ask(email.toUpperCase())).toMatchObject({ status: 204, body: "" });
    const [first] = await came(email, 1);
    expect((await ask(email, "en")).status).toBe(204);
    const [second] = await came(email, 2);
    const both = [first!, second!].map(keyIn);
    expect(new Set(both).size).toBe(2);
    expect(JSON.stringify(await sql(`SELECT * FROM verification WHERE value = '${id}'`))).not.toMatch(new RegExp(both.join("|"))); // only their hashes

    expect([await works(both[0]!), await works(both[1]!), await works("x"), await works("")]).toEqual([true, true, false, false]);
    expect((await change(both[0]!, "scurta")).body.code).toBe("PASSWORD_TOO_SHORT");
    expect(await signIn(email, OLD)).toBe(200);
    expect((await change(both[0]!)).status).toBe(200);
    expect([await signIn(email, OLD), await signIn(email, NEW)]).toEqual([401, 200]);
    expect((await before.send("GET", "/api/me")).body).toBeNull();
    expect(await sql(`SELECT id FROM "oauthConsent" WHERE "userId" = '${id}' UNION SELECT id FROM "oauthRefreshToken" WHERE "userId" = '${id}'`)).toEqual([]);
    for (const token of [both[0]!, both[1]!, "x"]) {
      expect(await works(token)).toBe(false);
      expect((await change(token, "a-treia-parola")).body.code).toBe("INVALID_TOKEN");
    }
    expect(await signIn(email, NEW)).toBe(200);
  });

  test("whoever has only ever come by Google chooses a password by it, as in the app, and is in the same account", async () => {
    const email = at("google");
    const { body: { id } } = await (await Person.signedUp("google", email)).send("GET", "/api/me");
    await sql(`UPDATE account SET "providerId" = 'google', password = NULL WHERE "userId" = '${id}'`);
    expect(await signIn(email, OLD)).toBe(401);
    await ask(email);
    const [mail] = await came(email, 1);
    expect((await change(keyIn(mail!))).status).toBe(200);
    const person = new Person();
    expect((await person.send("POST", "/api/auth/sign-in/email", { email, password: NEW })).status).toBe(200);
    expect((await person.send("GET", "/api/me")).body).toMatchObject({ id, email, password: true });
    expect((await sql(`SELECT "providerId" FROM account WHERE "userId" = '${id}' ORDER BY 1`)).map((a) => a.providerId)).toEqual(["credential", "google"]);
  });

  test("the link stops working after an hour", async () => {
    const email = at("tarziu");
    const { body: { id } } = await (await Person.signedUp("tarziu", email)).send("GET", "/api/me");
    await ask(email);
    const [mail] = await came(email, 1);
    const [{ expiresAt }] = await sql(`SELECT "expiresAt" FROM verification WHERE value = '${id}'`);
    expect(Math.abs(Date.parse(expiresAt) - Date.now() - 3_600_000)).toBeLessThan(60_000);
    await sql(`UPDATE verification SET "expiresAt" = '${new Date(Date.now() - 1000).toISOString()}' WHERE value = '${id}'`);
    expect(await works(keyIn(mail!))).toBe(false);
    expect((await change(keyIn(mail!))).body.code).toBe("INVALID_TOKEN");
    expect(await signIn(email, OLD)).toBe(200);
  });

  test("the email is in the page's language, and its link leads to the site's address now, also when asked for at the old one", async () => {
    const email = at("limba");
    await Person.signedUp("limba", email);
    expect((await ask(email, "ro", new Person(OLD_SITE))).status).toBe(204);
    const [ro] = await came(email, 1);
    await ask(email, "en");
    const [en] = await came(email, 2);
    expect(ro).toMatchObject({ from_name: "Concurs Biblic", to: [email], subject: "Alege o parolă nouă pentru Concurs Biblic", tracking_settings: { click_tracking: false, open_tracking: false } });
    expect(en).toMatchObject({ from_name: "Bible Quiz", from: ro!.from, subject: "Choose a new password for Bible Quiz" });
    for (const [mail, page] of [[ro!, "/new-password"], [en!, "/en/new-password"]] as const) {
      const link = `${SITE}${page}#${keyIn(mail)}`;
      expect(mail.html_body.split(`href="${link}"`)).toHaveLength(3);
      expect(mail.text_body).toContain(link);
    }
  });

  test("nothing tells whether an address has an account, and one without gets no email", async () => {
    const [known, unknown] = [at("are"), at("nuare")];
    await Person.signedUp("are", known);
    const answers = [];
    for (const email of [known, unknown]) for (let i = 0; i < 4; i++) answers.push(await ask(email));
    expect(answers.slice(0, 4)).toEqual(answers.slice(4));
    expect(answers.map((a) => a.status)).toEqual([204, 204, 204, 429, 204, 204, 204, 429]); // three a day for one address
    expect(answers[3]!.body).toEqual({ error: "mail-often" });
    expect(await came(known, 3)).toHaveLength(3);
    expect(await mailsTo(unknown)).toEqual([]);
    expect((await sql("SELECT n FROM mail WHERE what = 'all'"))[0].n).toBe(3);
    // Neither the address nor who asked can be read in what is counted.
    expect(JSON.stringify(await sql("SELECT * FROM mail"))).not.toMatch(/example|\d+\.\d+\.\d+/);
  });

  test("the sign-in library's own way to ask, which counts nothing, is closed; so is another site's page", async () => {
    const email = at("ocolit");
    await Person.signedUp("ocolit", email);
    for (const path of ["request-password-reset", "request-password-reset/", "forget-password"]) expect((await new Person().send("POST", `/api/auth/${path}`, { email })).status).toBe(404);
    expect((await new Person().send("POST", "/api/forgot", { email, lang: "ro" }, { origin: "https://example.com" })).status).toBe(403);
    expect(await sql("SELECT * FROM mail")).toEqual([]);
  });
});

describe("a hundred emails a day", () => {
  test("of many who ask at once exactly 100 get theirs, the others are told to wait, and the next day it works again", async () => {
    const run = `multi-${crypto.randomUUID()}`;
    const emails = Array.from({ length: 130 }, (_, i) => `${run}-${i}@example.com`);
    await sql(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ${emails.map((email) => `('${email}', '', '${email}', false, now(), now())`).join()}`);
    const answers = await Promise.all(emails.map((email) => ask(email)));
    const refused = answers.filter((a) => a.status !== 204);
    expect(refused).toEqual(refused.map(() => expect.objectContaining({ status: 429, body: { error: "mail-full" } })));
    expect(refused).toHaveLength(30);
    expect(await came(run, 100)).toHaveLength(100);
    // An address without an account is told the same.
    expect(await ask(at("nimeni"))).toEqual(refused[0]!);

    const late = emails[answers.findIndex((a) => a.status === 429)]!;
    await sql(`UPDATE mail SET day = '${dayOf(Date.now() - 24 * 3_600_000)}'`);
    expect((await ask(late)).status).toBe(204);
    expect(await came(late, 1)).toHaveLength(1);
    expect(await mailsTo(run)).toHaveLength(101); // nobody who was refused got one after all
    await sql(`DELETE FROM "user" WHERE id LIKE '${run}%'`);
  });

  test("one internet address may ask ten times, also for addresses without an account; those take nothing from the others", async () => {
    const one = new Person();
    const answers = [];
    for (let i = 0; i < 12; i++) answers.push((await ask(at("ghicit"), "ro", one)).status);
    expect(answers).toEqual([...Array(10).fill(204), 429, 429]);
    expect((await sql("SELECT n FROM mail WHERE what = 'all'"))[0].n).toBe(0);
    expect((await ask(at("altul"))).status).toBe(204);
  });

  test("the day is Romania's, and an IPv6 network counts as one", () => {
    expect(["2026-12-28T21:59:59Z", "2026-12-28T22:00:00Z", "2027-06-30T20:59:59Z", "2027-06-30T21:00:00Z"].map((when) => dayOf(Date.parse(when)))).toEqual(["2026-12-28", "2026-12-29", "2027-06-30", "2027-07-01"]);
    expect(["203.0.113.7", "2A02:2f0E:1:2:3:4:5:6", "2a02:2f0e:1:ffff::1", "2a02:2f0e::1", "2a02::1"].map(netOf)).toEqual(["203.0.113.7", "2a02:2f0e:1", "2a02:2f0e:1", "2a02:2f0e:0", "2a02:0:0"]);
  });
});

test("the email goes to the address in the settings, with the key and the sender there, and the key to no other address; the log says why one was not taken", async () => {
  const took: { at: string; path: string; key: string | null; from?: string }[] = [];
  const service = (at: string, answer: () => Response) => Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (request) => {
    const { from } = (await request.json().catch(() => ({}))) as { from?: string };
    took.push({ at, path: new URL(request.url).pathname, key: request.headers.get("authorization"), from });
    return answer();
  } });
  const other = service("other", () => Response.json({}, { status: 202 }));
  let answer = () => Response.json({}, { status: 202 });
  const own = service("own", () => answer());
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    const go = () => send({ TELNYX_URL: `${own.url.origin}/v2`, TELNYX_API_KEY: "a-key", MAIL_FROM: "from@example.com" } as Env, resetMail("a@example.com", "ro", "Concurs Biblic", "https://example.com/new-password#x"));
    const right = { at: "own", path: "/v2/email_messages", key: "Bearer a-key", from: "from@example.com" };
    await go();
    expect(took).toEqual([right]);
    for (const status of [301, 302, 303, 307, 308]) {
      took.length = 0;
      answer = () => Response.redirect(`${other.url.origin}/v2/email_messages`, status);
      await go();
      expect(took).toEqual([right]);
      expect(log.mock.lastCall![0]).toContain(`not taken: ${status}`);
    }
    // The log tells a wrong key from a service that is down, and nobody's address.
    answer = () => Response.json({ errors: [{ code: "10009", detail: "a@example.com" }] }, { status: 401 });
    await go();
    expect(log.mock.lastCall).toEqual(["An email was not taken: 401 10009"]);
    took.length = 0;
    answer = () => new Response("a@example.com", { status: 503 });
    await go();
    expect(took).toEqual([right, right]); // tried once more
    expect(log.mock.lastCall![0].trim()).toBe("An email was not taken: 503");
    expect(log).toHaveBeenCalledTimes(7);
  } finally {
    log.mockRestore();
    await Promise.all([own.stop(true), other.stop(true)]);
  }
});

test("no word of one language in the other's email", () => {
  const [ro, en] = (["ro", "en"] as const).map((lang) => resetMail("a@example.com", lang, "Concurs Biblic", "https://example.com/new-password#x"));
  expect([ro!.html, ro!.text].join()).not.toMatch(/quiz|password(?!#)/i);
  expect([en!.html, en!.text].join()).not.toMatch(/concurs|parol/i);
});
