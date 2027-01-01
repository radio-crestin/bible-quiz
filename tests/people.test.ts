import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Database } from "../src/host/db";
import { dayOf } from "../src/worker/mail";
import { everythingAbout, forget } from "../src/worker/people";
import { Media } from "../src/worker/media";
import { Vault } from "../src/worker/vault";
import { table } from "./database";
import { Person } from "./support";

setDefaultTimeout(20_000);

const PASSWORD = "o-parola-buna";
const at = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;
const quiz = (title: string) => ({ format: "bible-quiz/1", title: { ro: title, en: title }, slides: [{ type: "info", text: "Salut" }] });

describe.concurrent("an account", () => {
  test("keeps no name that comes with the sign-up, only the one its person then chooses", async () => {
    const email = at("nume");
    const person = new Person();
    expect((await person.send("POST", "/api/auth/sign-up/email", { name: "Ion Popescu", image: "https://example.com/me.jpg", email, password: PASSWORD })).status).toBe(200);
    expect((await person.send("GET", "/api/me")).body).toEqual({ id: expect.any(String), name: "", onTop: null, topName: null, email, password: true, owner: false, reports: 0 });
    expect((await person.send("POST", "/api/me/name", { name: "  Cămila\u200b   Grăbită " })).body).toEqual({ name: "Cămila Grăbită" });
    expect((await person.send("POST", "/api/auth/update-user", { name: "Ion Popescu" })).status).toBe(404);
    for (const nothing of ["", " \n", "\u200b", "…", 7]) expect((await person.send("POST", "/api/me/name", { name: nothing })).status).toBe(422);
    expect((await person.send("GET", "/api/me")).body.name).toBe("Cămila Grăbită");
    const all = JSON.stringify((await person.send("GET", "/api/me/data")).body);
    expect(all).not.toMatch(/Popescu|me\.jpg/);
  });

  test("gives its person all their data, and nobody else's", async () => {
    const [email, other] = [at("ana"), at("dan")];
    const [ana, dan] = [await Person.signedUp("ana", email), await Person.signedUp("dan", other)];
    for (const title of ["Al Anei", "Al doilea", "Al treilea"]) await ana.send("POST", "/api/quizzes", quiz(title));
    await dan.send("POST", "/api/quizzes", quiz("Al lui Dan"));
    const { body } = await ana.send("GET", "/api/me/data");
    expect(body).toMatchObject({ account: { email, signInWith: [{ way: "password" }] }, quizzes: ["Al treilea", "Al doilea", "Al Anei"].map((ro) => ({ id: expect.any(String), public: false, updatedAt: expect.stringContaining("T"), quiz: { title: { ro } } })) });
    expect(body.signedIn).toHaveLength(1);
    expect(JSON.stringify(body)).not.toMatch(new RegExp(`${other}|lui Dan|token|hash|"password":`));
    // Ana's page, still open after Dan signed in from another window: nothing of Dan's is given, renamed or deleted by it.
    const { id } = (await ana.send("GET", "/api/me")).body;
    expect((await dan.send("GET", `/api/me/data?of=${id}`)).status).toBe(409);
    expect(await dan.send("POST", `/api/auth/delete-user?of=${id}`, { password: PASSWORD })).toMatchObject({ status: 409, body: { code: "OTHER_ACCOUNT" } });
    expect((await dan.send("POST", `/api/me/name?of=${id}`, { name: "Ana" })).status).toBe(409);
    expect((await dan.send("POST", `/api/me/top?of=${id}`, { onTop: true })).status).toBe(409);
    expect((await dan.send("GET", "/api/me")).body).toMatchObject({ email: other, name: "", onTop: null });
    expect((await ana.send("GET", `/api/me/data?of=${id}`)).body.account.email).toBe(email);
    for (const [method, path] of [["GET", "data"], ["POST", "name"]] as const) expect((await new Person().send(method, `/api/me/${path}`, method === "POST" ? { lang: "ro" } : undefined)).status).toBe(401);
  });

  test("remembers whether its person wants to be on the leaderboard, in every browser, and says so in their data", async () => {
    const email = at("clasament"), person = await Person.signedUp("clasament", email), elsewhere = new Person();
    await elsewhere.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    for (const onTop of [true, false]) {
      expect((await person.send("POST", "/api/me/top", { onTop })).status).toBe(204);
      expect((await elsewhere.send("GET", "/api/me")).body.onTop).toBe(onTop);
      expect((await person.send("GET", "/api/me/data")).body.account.onlineLeaderboard).toBe(onTop);
    }
    for (const odd of ["yes", null, 1]) expect((await person.send("POST", "/api/me/top", { onTop: odd })).status).toBe(422);
    expect((await new Person().send("POST", "/api/me/top", { onTop: true })).status).toBe(401);
  });

  test("remembers what its person got right and wrong, puts together what each of their devices knows, and tells only them", async () => {
    const email = at("raspunsuri"), person = await Person.signedUp("raspunsuri", email), elsewhere = new Person(), other = await Person.signedUp("altul");
    await elsewhere.send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    const phone = { level: 0.6, at: 200, known: { "rc-1": [3, 20_000], "rc-2": [0, 20_003] } }, computer = { level: 0.3, at: 100, known: { "rc-1": [0, 20_002], "eb-3": [1, 19_999] } };
    const all = { level: 0.6, at: 200, known: { "rc-1": [0, 20_002], "rc-2": [0, 20_003], "eb-3": [1, 19_999] } }, nothing = { level: 0.35, at: 0, known: {} };
    expect((await person.send("POST", "/api/me/memory", phone)).body).toEqual(phone);
    expect((await elsewhere.send("POST", "/api/me/memory", computer)).body).toEqual(all);
    expect((await person.send("POST", "/api/me/memory", nothing)).body).toEqual(all);
    expect((await other.send("POST", "/api/me/memory", nothing)).body).toEqual(nothing);
    expect((await person.send("GET", "/api/me/data")).body.answers).toEqual({ level: 0.6, questions: expect.arrayContaining([{ question: "rc-1", known: false, lastAnswer: "2024-10-06" }]) });
    const { id } = (await person.send("GET", "/api/me")).body;
    expect((await other.send("POST", `/api/me/memory?of=${id}`, nothing)).status).toBe(409);
    expect((await new Person().send("POST", "/api/me/memory", nothing)).status).toBe(401);
    for (const odd of [{ level: 2 }, { at: -1 }, { known: { "<b>": [0, 1] } }, { known: { "rc-1": [9, 1] } }, { known: { "rc-1": "x" } }]) expect((await person.send("POST", "/api/me/memory", { ...nothing, ...odd })).status).toBe(422);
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
  let db: Awaited<ReturnType<typeof table>>["db"], d1: Database;
  const all = (name: string) => db.query(`SELECT * FROM "${name}"`).all();
  const tables = async () => (await (await db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1").all())).map((r) => r.name as string);
  /** A row with only what its table must have, and these. */
  const add = async (name: string, values: Record<string, unknown>) => {
    const row: Record<string, unknown> = { ...values };
    const columns = await (await db.query("SELECT column_name AS name, data_type AS type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? AND is_nullable = 'NO' AND column_default IS NULL AND is_identity = 'NO' AND is_generated = 'NEVER'").all(name));
    for (const c of columns) if (!(c.name in row)) row[c.name] = /int|double/.test(c.type) ? 0 : c.type === "boolean" ? false : c.type === "jsonb" ? "[]" : c.type.startsWith("timestamp") ? new Date(0) : `${name}-${crypto.randomUUID()}`;
    const names = Object.keys(row);
    await (await db.query(`INSERT INTO "${name}" (${names.map((n) => `"${n}"`).join()}) VALUES (${names.map(() => "?").join()})`).run(...Object.values(row)));
  };
  beforeAll(async () => void ({ db, d1 } = await table(["nobody"])));

  test("keeps no trace of a deleted person, in any table", async () => {
    for (const who of ["gone", "stays"]) {
      await add("user", { id: who, email: `${who}@example.com` });
      await add("oauthClient", { clientId: `app-of-${who}`, userId: who });
      // Every table with a column that points to a person gets a row: a new one that forgets to let go is caught here.
      for (const { name, column } of await (await db.query(`SELECT c.conrelid::regclass::text AS name, a.attname AS column FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = '"user"'::regclass ORDER BY 1`).all())) {
        const bare = name.replaceAll('"', "");
        const toApp = (await (await db.query("SELECT 1 FROM information_schema.columns WHERE table_name = ? AND column_name = 'clientId'").get(bare))) !== null;
        if (bare !== "oauthClient") await add(bare, { [column]: who, ...(bare === "quiz" && { data: "{}" }), ...(bare === "solo_game" && { title: "{}" }), ...(bare === "memory" && { known: "{}" }), ...(bare === "result" && { quiz_id: (await db.query("SELECT id FROM quiz WHERE owner_id = ?").get(who))!.id }), ...(toApp && { clientId: `app-of-${who}` }) });
      }
    }
    const traces = async (who: string) => { const found = []; for (const name of await tables()) if (JSON.stringify(await all(name)).includes(who)) found.push(name); return found; };
    expect(await traces("gone")).toEqual(await traces("stays"));
    expect((await traces("gone")).length).toBeGreaterThanOrEqual(7);
    expect((await everythingAbout(d1, { id: "gone" } as never)).assistants).toHaveLength(1);
    const rows = async () => { const counted: [string, number][] = []; for (const name of await traces("stays")) counted.push([name, (await all(name)).length]); return counted; };
    const before = await rows();
    await db.run(`DELETE FROM "user" WHERE id = 'gone'`);
    expect(await traces("gone")).toEqual([]);
    expect(await rows()).toEqual(before.map(([table, n]) => [table, table === "media" ? n : n - 1])); // the rows themselves, not only the name on them; a file's row stays without the name until the file itself is deleted, within the hour (media.test.ts)
    expect((await traces("stays")).length).toBeGreaterThanOrEqual(7);
  });

  test("forgets addresses after an hour, and whatever has run out", async () => {
    const now = Date.now();
    const when = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
    await add("rateLimit", { key: "203.0.113.7|/sign-in/email", lastRequest: now - 3_700_000 });
    await add("rateLimit", { key: "203.0.113.8|/sign-in/email", lastRequest: now - 60_000 });
    for (const [id, expiresAt] of [["old", when(-1)], ["new", when(1)]] as const) {
      await add("verification", { id, expiresAt });
      await add("oauthClientAssertion", { id, expiresAt });
      await add("session", { id: `s-${id}`, userId: "stays", expiresAt });
    }
    for (const day of [dayOf(now - 48 * 3_600_000), dayOf(now)]) await add("mail", { day, what: "all", n: 1 });
    await forget(d1, now);
    expect((await db.query("SELECT day FROM mail").all())).toEqual([{ day: dayOf(now) }]);
    const ids = async (name: string) => (await all(name)).map((r) => r.id);
    expect((await db.query("SELECT key FROM \"rateLimit\"").all())).toEqual([{ key: "203.0.113.8|/sign-in/email" }]);
    expect([await ids("verification"), await ids("oauthClientAssertion")]).toEqual([["new"], ["new"]]);
    expect(await ids("session")).toContain("s-new");
    expect(await ids("session")).not.toContain("s-old");
  });

  test("does so every hour: one clock, which a bad hour does not stop", async () => {
    const alarms: number[] = [];
    const storage = { getAlarm: async () => alarms.at(-1) ?? null, setAlarm: async (at: number) => void alarms.push(at) };
    const clock = (db: unknown) => new Vault({ storage } as never, { DB: db, MEDIA: new Media(db as never, "", "") } as never);
    await clock(d1).tick();
    await clock(d1).tick();
    expect(alarms).toEqual([expect.any(Number)]);
    expect(Math.abs(alarms[0]! - Date.now() - 3_600_000)).toBeLessThan(5000);
    await add("rateLimit", { key: "203.0.113.9|/sign-in/email", lastRequest: Date.now() - 3_700_000 });
    const said = console.error;
    console.error = () => {};
    await clock(d1).alarm();
    expect((await db.query("SELECT 1 FROM \"rateLimit\" WHERE key LIKE '203.0.113.9%'").all())).toEqual([]);
    await clock({ prepare: () => ({ bind: () => null }), batch: () => Promise.reject(new Error("no database")) }).alarm();
    console.error = said;
    expect(alarms).toHaveLength(3);
  });
});
