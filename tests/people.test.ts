import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, mock, setDefaultTimeout, test } from "bun:test";
import { readdirSync } from "node:fs";
import { dayOf } from "../src/worker/mail";
import { everythingAbout, forget } from "../src/worker/people";
import { Person } from "./support";

setDefaultTimeout(20_000);

const PASSWORD = "o-parola-buna";
const at = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;
const quiz = (title: string) => ({ format: "bible-quiz/1", title: { ro: title, en: title }, slides: [{ type: "info", text: "Salut" }] });

describe.concurrent("an account", () => {
  test("asks for no name: one that is sent is not kept, and the site gives a random one", async () => {
    const email = at("nume");
    const person = new Person();
    expect((await person.send("POST", "/api/auth/sign-up/email", { name: "Ion Popescu", image: "https://example.com/me.jpg", email, password: PASSWORD })).status).toBe(200);
    expect((await person.send("GET", "/api/me")).body).toEqual({ id: expect.any(String), name: "", email, password: true, owner: false, reports: 0 });
    for (const [lang, kind] of [["ro", "man"], ["en", "woman"]] as const) {
      const offered = (await person.send("GET", `/api/names?lang=${lang}`)).body;
      expect((await person.send("POST", "/api/me/name", { name: offered[kind] })).status).toBe(200);
      expect((await person.send("GET", "/api/me")).body.name).toBe(offered[kind]);
    }
    const { name } = (await person.send("GET", "/api/me")).body;
    expect((await person.send("POST", "/api/auth/update-user", { name: "Ion Popescu" })).status).toBe(404);
    for (const typed of ["Ion Popescu", "Ion7", "Miriam 27", "Miriam", "Miriam0", "Miriam999", "constructor1", ""]) expect((await person.send("POST", "/api/me/name", { name: typed })).status).toBe(422);
    expect((await person.send("GET", "/api/me")).body.name).toBe(name);
    const all = JSON.stringify((await person.send("GET", "/api/me/data")).body);
    expect(all).not.toMatch(/Popescu|me\.jpg/);
  });

  test("gives its person all their data, and nobody else's", async () => {
    const [email, other] = [at("ana"), at("dan")];
    const [ana, dan] = [await Person.signedUp("ana", email), await Person.signedUp("dan", other)];
    await ana.send("POST", "/api/quizzes", quiz("Al Anei"));
    await dan.send("POST", "/api/quizzes", quiz("Al lui Dan"));
    const { body } = await ana.send("GET", "/api/me/data");
    expect(body).toMatchObject({ account: { email, signInWith: [{ way: "password" }] }, quizzes: [{ public: false, quiz: { title: { ro: "Al Anei" } } }] });
    expect(body.signedIn).toHaveLength(1);
    expect(JSON.stringify(body)).not.toMatch(new RegExp(`${other}|lui Dan|token|hash|"password":`));
    // Ana's page, still open after Dan signed in from another window: nothing of Dan's is given, renamed or deleted by it.
    const { id } = (await ana.send("GET", "/api/me")).body;
    expect((await dan.send("GET", `/api/me/data?of=${id}`)).status).toBe(409);
    expect(await dan.send("POST", `/api/auth/delete-user?of=${id}`, { password: PASSWORD })).toMatchObject({ status: 409, body: { code: "OTHER_ACCOUNT" } });
    const { woman } = (await dan.send("GET", "/api/names?lang=ro")).body;
    expect((await dan.send("POST", `/api/me/name?of=${id}`, { name: woman })).status).toBe(409);
    expect((await dan.send("GET", "/api/me")).body).toMatchObject({ email: other, name: "" });
    expect((await ana.send("GET", `/api/me/data?of=${id}`)).body.account.email).toBe(email);
    for (const [method, path] of [["GET", "data"], ["POST", "name"]] as const) expect((await new Person().send(method, `/api/me/${path}`, method === "POST" ? { lang: "ro" } : undefined)).status).toBe(401);
  });

  test("is signed out where its person asks for it, for good, and stays signed in elsewhere", async () => {
    const email = at("iese");
    const person = await Person.signedUp("iese", email);
    const [elsewhere, copy] = [new Person(), new Person()];
    await elsewhere.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    for (const [name, value] of person["cookies"]) copy["cookies"].set(name, value); // what this browser kept until then opens nothing after
    for (const p of [person, elsewhere, copy]) expect((await p.send("GET", "/api/me")).body).toMatchObject({ email });
    expect((await person.send("POST", "/api/auth/sign-out", {})).status).toBe(200);
    for (const p of [person, copy]) expect((await p.send("GET", "/api/me")).body).toBeNull();
    expect((await person.send("GET", "/api/me/data")).status).toBe(401);
    expect((await elsewhere.send("GET", "/api/me")).body).toMatchObject({ email });
  });

  test("is deleted only with its password, and takes its quizzes and sign-ins with it", async () => {
    const email = at("pleaca");
    const person = await Person.signedUp("pleaca", email);
    const elsewhere = new Person();
    await elsewhere.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    const { id } = (await person.send("POST", "/api/quizzes", quiz("Pleacă"))).body;
    for (const body of [{}, { password: "" }, { password: "alta-parola" }]) expect(await person.send("POST", "/api/auth/delete-user", body)).toMatchObject({ status: 400, body: { code: "INVALID_PASSWORD" } });
    expect((await person.send("GET", `/api/quizzes/${id}`)).status).toBe(200);

    const again = new Person(); // the site allows three tries in ten seconds from one address
    await again.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    expect((await again.send("POST", "/api/auth/delete-user", { password: PASSWORD })).status).toBe(200);
    for (const p of [person, elsewhere, again]) expect((await p.send("GET", "/api/me")).body).toBeNull();
    expect((await new Person().send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD })).status).toBe(401);
    const back = await Person.signedUp("pleaca", email); // a new account, and an empty one
    expect((await back.send("GET", "/api/quizzes?mine")).body).toEqual([]);
    expect((await back.send("GET", `/api/quizzes/${id}`)).status).toBe(404);
  });
});

describe("the database", () => {
  let db: Database;
  /** The part of D1 that is used here, over a real SQLite with the site's own tables. */
  const d1 = () => ({
    prepare: (sql: string) => {
      const bound = (values: any[]) => ({ bind: (...v: any[]) => bound(v), all: () => ({ results: db.query(sql).all(...values) }) });
      return bound([]);
    },
    batch: async (all: { all: () => unknown }[]) => all.map((s) => s.all()),
  }) as unknown as D1Database;
  const tables = () => db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
  /** A row with only what its table must have, and these. */
  const add = (table: string, values: Record<string, string | number>) => {
    const row: Record<string, string | number> = { ...values };
    for (const c of db.query<{ name: string; type: string; notnull: number; dflt_value: unknown }, []>(`PRAGMA table_info("${table}")`).all())
      if (c.notnull && c.dflt_value === null && !(c.name in row)) row[c.name] = /int/i.test(c.type) ? 0 : `${table}-${crypto.randomUUID()}`;
    const names = Object.keys(row);
    db.query(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join()}) VALUES (${names.map(() => "?").join()})`).run(...Object.values(row));
  };

  beforeAll(async () => {
    db = new Database(":memory:");
    db.run("PRAGMA foreign_keys = ON"); // as D1 always has it
    for (const file of readdirSync("migrations").sort()) db.exec(await Bun.file(`migrations/${file}`).text());
  });

  test("an assistant connected before it was told less about people can no longer ask who they are, and stays connected", async () => {
    const before = new Database(":memory:");
    const files = readdirSync("migrations").sort(), change = files.indexOf("0006_assistants.sql");
    for (const file of files.slice(0, change)) before.exec(await Bun.file(`migrations/${file}`).text());
    const old = '["openid","profile","email","offline_access"]';
    before.exec(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('ana', '', 'ana@example.com', 0, 0, 0);
      INSERT INTO oauthClient (id, clientId, scopes, redirectUris) VALUES ('1', 'app', '${old}', '[]');
      INSERT INTO oauthConsent (id, clientId, userId, scopes, createdAt, updatedAt) VALUES ('1', 'app', 'ana', '${old}', 0, 0);
      INSERT INTO oauthRefreshToken (id, token, clientId, userId, scopes, rotationReplayResponse, expiresAt, createdAt) VALUES ('1', 't', 'app', 'ana', '${old}', '{"id_token":"x"}', 0, 0);
      INSERT INTO oauthAccessToken (id, token, clientId, userId, scopes, expiresAt, createdAt) VALUES ('1', 't', 'app', 'ana', '${old}', 0, 0);`);
    before.exec(await Bun.file(`migrations/${files[change]}`).text());
    const all = ["oauthClient", "oauthConsent", "oauthRefreshToken"].map((table) => before.query(`SELECT * FROM ${table}`).all());
    expect(all.map((rows) => rows.length)).toEqual([1, 1, 1]);
    expect(all.flat()).toEqual(all.flat().map(() => expect.objectContaining({ scopes: '["offline_access"]' })));
    expect(JSON.stringify(all)).not.toMatch(/openid|email|profile|id_token/);
    expect(before.query("SELECT count(*) AS n FROM oauthAccessToken").get()).toEqual({ n: 0 });
  });

  test("keeps no trace of a deleted person, in any table", async () => {
    for (const who of ["gone", "stays"]) {
      add("user", { id: who, email: `${who}@example.com` });
      add("oauthClient", { clientId: `app-of-${who}`, userId: who });
      // Every table with a column that points to a person gets a row: a new one that forgets to let go is caught here.
      for (const table of tables()) {
        const points = db.query<{ table: string; from: string }, []>(`PRAGMA foreign_key_list("${table}")`).all();
        const toUser = points.find((p) => p.table === "user");
        if (toUser && table !== "oauthClient") add(table, { [toUser.from]: who, ...(table === "quiz" && { data: "{}" }), ...(points.some((p) => p.from === "clientId") && { clientId: `app-of-${who}` }) });
      }
    }
    const traces = (who: string) => tables().filter((table) => JSON.stringify(db.query(`SELECT * FROM "${table}"`).all()).includes(who));
    expect(traces("gone")).toEqual(traces("stays"));
    expect(traces("gone").length).toBeGreaterThanOrEqual(7);
    expect((await everythingAbout(d1(), { id: "gone" } as never)).assistants).toHaveLength(1);
    const rows = () => traces("stays").map((table) => [table, db.query<{ n: number }, []>(`SELECT count(*) AS n FROM "${table}"`).get()!.n] as const);
    const before = rows();
    db.run("DELETE FROM user WHERE id = 'gone'");
    expect(traces("gone")).toEqual([]);
    expect(rows()).toEqual(before.map(([table, n]) => [table, n - 1])); // the rows themselves, not only the name on them
    expect(traces("stays").length).toBeGreaterThanOrEqual(7);
  });

  test("forgets addresses after an hour, and whatever has run out", async () => {
    const now = Date.now();
    const when = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
    add("rateLimit", { key: "203.0.113.7|/sign-in/email", lastRequest: now - 3_700_000 });
    add("rateLimit", { key: "203.0.113.8|/sign-in/email", lastRequest: now - 60_000 });
    for (const [id, expiresAt] of [["old", when(-1)], ["new", when(1)]] as const) {
      add("verification", { id, expiresAt });
      add("oauthClientAssertion", { id, expiresAt });
      add("session", { id: `s-${id}`, userId: "stays", expiresAt });
    }
    for (const day of [dayOf(now - 48 * 3_600_000), dayOf(now)]) add("mail", { day, what: "all", n: 1 });
    await forget(d1(), now);
    expect(db.query("SELECT day FROM mail").all()).toEqual([{ day: dayOf(now) }]);
    const ids = (table: string) => db.query<{ id: string }, []>(`SELECT id FROM "${table}"`).all().map((r) => r.id);
    expect(db.query("SELECT key FROM rateLimit").all()).toEqual([{ key: "203.0.113.8|/sign-in/email" }]);
    expect([ids("verification"), ids("oauthClientAssertion")]).toEqual([["new"], ["new"]]);
    expect(ids("session")).toContain("s-new");
    expect(ids("session")).not.toContain("s-old");
  });

  test("does so every hour: one clock, which a bad hour does not stop", async () => {
    mock.module("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: unknown, protected env: unknown) {} } }));
    const { Vault } = await import("../src/worker/vault");
    const alarms: number[] = [];
    const storage = { getAlarm: async () => alarms.at(-1) ?? null, setAlarm: async (at: number) => void alarms.push(at) };
    const clock = (db: unknown) => new Vault({ storage } as never, { DB: db } as never);
    await clock(d1()).tick();
    await clock(d1()).tick();
    expect(alarms).toEqual([expect.any(Number)]);
    expect(Math.abs(alarms[0]! - Date.now() - 3_600_000)).toBeLessThan(5000);
    add("rateLimit", { key: "203.0.113.9|/sign-in/email", lastRequest: Date.now() - 3_700_000 });
    const said = console.error;
    console.error = () => {};
    // The same clock brings the ready quizzes in, after the clean-up: when that fails, here for want of its table, the clean-up is done.
    const noShelf = { ...d1(), prepare: (sql: string) => { if (sql.includes("ready_part")) throw new Error("no shelf"); return (d1() as any).prepare(sql); } };
    await clock(noShelf).alarm();
    expect(db.query("SELECT 1 FROM rateLimit WHERE key LIKE '203.0.113.9%'").all()).toEqual([]);
    await clock({ prepare: () => ({ bind: () => null }), batch: () => Promise.reject(new Error("no database")) }).alarm();
    console.error = said;
    expect(alarms).toHaveLength(3);
  });
});
