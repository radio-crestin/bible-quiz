import { afterAll, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import type { PoolClient } from "pg";
import { mailbox } from "../scripts/local/mailbox";
import { Admin } from "../src/worker/admin";
import { LIMITS } from "../src/shared/limits";
import type { Question } from "../src/shared/quiz";
import type { WarmUp } from "../src/shared/warm-up";
import { Across } from "../src/host/locks";
import { Alone } from "../src/worker/alone";
import type { Doubts } from "../src/worker/doubts";
import { viewerById } from "../src/worker/auth";
import { HISTORY_DAYS, forget } from "../src/worker/people";
import { keepOpinion, opinions } from "../src/worker/opinions";
import { noteGame } from "../src/worker/plays";
import { Reports } from "../src/worker/reports";
import { tellOwner } from "../src/worker/waiting";
import { table, viewer } from "./database";
import { Person, READY, SITE, Seat, came, keyIn, mailsTo, sql } from "./support";

setDefaultTimeout(60_000);

/** What scripts/test-full.ts sets for the site under test. */
const OWNER = process.env.OWNER_EMAIL ?? "stapan@example.com";
const HOUR = 3_600_000, DAY = 24 * HOUR;
const t = (s: string) => ({ ro: s, en: s });
const ask = (text: string, id?: string) => ({ type: "question", ...(id && { id }), text: t(text), options: [{ text: t("Da"), correct: true }, { text: t("Nu"), correct: false }], seconds: 240, points: 1000, reference: t("Ioan 3:16"), showText: true });
const quiz = (title: string, slides: unknown[] = [ask("Una?"), ask("Alta?")]) => ({ format: "bible-quiz/1", title: t(title), description: t(""), autoAdvance: false, slides });
/** A word that no other test's quiz or person has: letters only, as a search takes it. */
const own = () => `z${crypto.randomUUID().replace(/[^a-z]/g, "")}${crypto.randomUUID().replace(/[^a-z]/g, "")}`;

const ADMIN = ["now", "days", "games", "opinions", "people", "quizzes", "doubts", "warm-up", "notes", "notes/list", `quizzes/${READY}`];
let owner: Person, ana: Person, thief: Person;
beforeAll(async () => {
  await sql("DELETE FROM mail");
  await sql(`DELETE FROM "user" WHERE email = '${OWNER}'`);
  [ana, thief] = await Promise.all([Person.signedUp("ana"), Person.signedUp("hotul", OWNER)]);
});

/** Their mailbox gives the link, and with it a password that whoever made the account doesn't know. */
async function proves(email: string) {
  const before = (await mailsTo(email)).length;
  await new Person().send("POST", "/api/forgot", { email, lang: "ro" });
  const [mail] = await came(email, before + 1); // the newest comes first
  expect((await new Person().send("POST", "/api/auth/reset-password", { token: keyIn(mail!), newPassword: "numai-a-mea" })).status).toBe(200);
  const person = new Person();
  expect((await person.send("POST", "/api/auth/sign-in/email", { email, password: "numai-a-mea" })).status).toBe(200);
  return person;
}

describe("whose the admin area is", () => {
  test("an account made with the owner's address is not the owner's: only the mailbox proves it, and then whoever made it is out", async () => {
    const nowhere = await new Person().send("GET", "/api/nothing-here");
    const refused = async (person: Person) => {
      for (const way of ["/api/", "/-/"]) for (const path of ADMIN) expect(await person.send("GET", `${way}admin/${path}`)).toEqual(nowhere);
      for (const act of ["approve", "refuse"]) expect(await person.send("POST", `/api/admin/quizzes/${READY}/${act}`, { version: 1 })).toEqual(nowhere);
      expect(await person.send("PUT", "/api/admin/warm-up", { on: true, questions: [ask("Una?")], version: 0 })).toEqual(nowhere);
      for (const act of ["decide", "undo"]) expect(await person.send("POST", `/api/admin/doubts/${act}`, { id: "rc-2011-05-69", decision: "out" })).toEqual(nowhere);
    };
    expect(nowhere).toMatchObject({ status: 404, body: { error: "missing" } });
    for (const person of [new Person(), ana, thief]) await refused(person);
    expect((await thief.send("GET", "/api/me")).body).toMatchObject({ email: OWNER, owner: false });

    owner = await proves(OWNER);
    expect((await owner.send("GET", "/api/me")).body).toMatchObject({ email: OWNER, owner: true, waiting: expect.any(Number) });
    for (const path of ADMIN) expect((await owner.send("GET", `/api/admin/${path}`)).status).toBe(200);
    expect((await thief.send("GET", "/api/me")).body).toBeNull();
    await refused(thief);
    // Another person's proven address opens nothing.
    const mail = `alta-${crypto.randomUUID()}@example.com`;
    await Person.signedUp("alta", mail);
    await refused(await proves(mail));
  });

  test("whoever made the account can't get back in by asking again and again while the real person sets a new password", async () => {
    const mail = `cursa-${crypto.randomUUID()}@example.com`;
    const first = await Person.signedUp("hotul", mail);
    await new Person().send("POST", "/api/forgot", { email: mail, lang: "ro" });
    const [link] = await came(mail, 1);
    const from = () => ({ "cf-connecting-ip": new Person().address });
    const tries: Promise<{ person: Person; status: number }>[] = [];
    // The old password was looked at before the new one is kept, and what it opens is written after.
    const timer = setInterval(() => {
      const other = new Person();
      tries.push(other.send("POST", "/api/auth/sign-in/email", { email: mail, password: "o-parola-buna" }).then(({ status }) => ({ person: other, status })));
      tries.push(first.send("POST", "/api/auth/change-password", { currentPassword: "o-parola-buna", newPassword: "o-parola-buna" }, from()).then(({ status }) => ({ person: first, status })));
    }, 15);
    await Bun.sleep(150);
    expect((await new Person().send("POST", "/api/auth/reset-password", { token: keyIn(link!), newPassword: "numai-a-mea" })).status).toBe(200);
    await Bun.sleep(150);
    clearInterval(timer);
    const all = await Promise.all(tries);
    expect(all.some((x) => x.status === 200)).toBe(true); // some were in time, and are out all the same
    for (const { person } of all) expect((await person.send("GET", "/api/me")).body).toBeNull();
    const signIn = async (password: string) => (await new Person().send("POST", "/api/auth/sign-in/email", { email: mail, password })).status;
    expect([await signIn("o-parola-buna"), await signIn("numai-a-mea")]).toEqual([401, 200]);
  });

  test("a new password is alone with nobody else signing in, yet any number of them, one after another, keep nobody out", async () => {
    const gate = new Alone(), inside = new Set<string>();
    const work = (who: string) => async () => {
      inside.add(who);
      if (who === "alone") expect(inside.size).toBe(1);
      await Bun.sleep(2);
      expect(inside.has("alone")).toBe(who === "alone");
      inside.delete(who);
    };
    let on = true;
    const flood = Array.from({ length: 5 }, async () => { while (on) await gate.alone(work("alone")); });
    const others = Promise.all(Array.from({ length: 20 }, (_, i) => gate.among(work(`${i}`)))).then(() => true);
    expect(await Promise.race([others, Bun.sleep(2000).then(() => false)])).toBe(true);
    on = false;
    await Promise.all([others, ...flood]);
    await expect(gate.alone(async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect(await gate.among(async () => "in")).toBe("in"); // one that fails leaves the way open
  });

  test("the same holds between the copies of the site, on one connection each: a new password at one is alone also with those who sign in at the others, and what a copy held goes with it", async () => {
    const { d1 } = await table(), across = [new Across(d1), new Across(d1), new Across(d1)], gates = across.map((one) => new Alone(one)), inside = new Set<string>();
    let together = 0, turns = 0;
    const work = (who: string) => async () => {
      inside.add(who);
      together = Math.max(together, inside.size);
      if (who.startsWith("alone")) expect(inside.size).toBe(1);
      await Bun.sleep(3);
      expect([...inside].some((one) => one.startsWith("alone") && one !== who)).toBe(false);
      inside.delete(who);
      turns++;
    };
    await Promise.all(Array.from({ length: 150 }, (_, i) => (i % 25 === 7 ? gates[i % 3]!.alone(work(`alone ${i}`)) : gates[i % 3]!.among(work(`${i}`)))));
    expect(turns).toBe(150);
    expect(together).toBeGreaterThan(gates.length); // many at a time, at one copy and between them
    expect((await d1.pool.query("SELECT count(DISTINCT pid)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND classid = 7015006")).rows).toEqual([{ n: 0 }]);
    // One that ends in the middle keeps nobody out.
    let begun = () => {};
    const began = new Promise<void>((ok) => (begun = ok));
    void gates[0]!.alone(async () => { begun(); await Bun.sleep(300); }).catch(() => {});
    await began;
    const waits = gates[1]!.among(async () => Date.now()), from = Date.now();
    await Bun.sleep(60);
    await across[0]!.close();
    expect((await waits) - from).toBeLessThan(290);
    await expect(gates[2]!.alone(async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect(await gates[1]!.among(async () => "in")).toBe("in");
    for (const one of across) await one.close();
  });

  test("a question to PostgreSQL that got no answer leaves no lock behind, and one that nobody ever gives back keeps nobody from signing in: whoever changes a password waits, then says so", async () => {
    const { d1 } = await table(), across = [new Across(d1), new Across(d1)], [a, b] = across.map((one) => new Alone(one)) as [Alone, Alone];
    const held = async () => (await d1.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND classid = 7015006")).rows[0]!.n;
    const soon = <T>(work: Promise<T>, ms = 2000) => Promise.race([work, Bun.sleep(ms).then(() => "still waits")]);
    // The database stalls: it does what it was asked, but later than anybody waits for it.
    let lost = "";
    const connect = d1.pool.connect.bind(d1.pool) as (...given: unknown[]) => Promise<PoolClient>, spy = spyOn(d1.pool, "connect").mockImplementation((async (...given: unknown[]) => {
      if (given.length) return connect(...given); // the pool's own
      const client = await connect(), query = client.query.bind(client) as (...given: unknown[]) => Promise<unknown>;
      client.query = (async (...given: unknown[]) => {
        const answer = await query(...given);
        if (!lost || !String(given[0]).includes(lost)) return answer;
        lost = "";
        throw new Error("Query read timeout");
      }) as never;
      return client;
    }) as never);
    try {
      for (const kind of ["among", "alone"] as const) for (const what of [kind === "alone" ? "try_advisory_lock($1, 0)" : "try_advisory_lock_shared($1, 0)", ...(kind === "alone" ? ["try_advisory_lock($1, 1)"] : []), "SELECT pg_advisory_unlock"]) {
        lost = what;
        const said = await a[kind](async () => "in").catch((error: Error) => error.message);
        expect([what, lost, said]).toEqual([what, "", what.startsWith("SELECT") ? "in" : "Query read timeout"]);
        expect(await soon(b.alone(async () => "changed"))).toBe("changed");
        expect(await a.among(async () => "in")).toBe("in");
        expect(await held()).toBe(0);
      }
      // Whoever is inside at that moment is so until they are out.
      let end = () => {}, out = false;
      const inside = a.among(() => new Promise<void>((ok) => (end = () => (out = true, ok()))));
      await Bun.sleep(50);
      lost = "try_advisory_lock_shared($1, 0)";
      await expect(a.among(async () => {})).rejects.toThrow("Query read timeout");
      const changes = b.alone(async () => out);
      expect(await soon(changes, 300)).toBe("still waits");
      end();
      expect(await soon(changes)).toBe(true);
      await inside;
    } finally { spy.mockRestore(); }
    // A copy whose whole server has gone: PostgreSQL still counts it as inside.
    const dead = await d1.pool.connect();
    await dead.query("SELECT pg_advisory_lock_shared(7015006, 1)");
    for (const one of across) one.doorFor = 200;
    const changes = b.alone(async () => "changed");
    await Bun.sleep(50);
    for (const gate of [a, b, a, b]) expect(await soon(gate.among(async () => "in"))).toBe("in");
    b.patience = 100;
    let ran = false;
    await expect(b.alone(async () => { ran = true; })).rejects.toThrow("another copy");
    expect(ran).toBe(false);
    dead.release(true);
    expect(await soon(changes)).toBe("changed");
    for (const one of across) await one.close();
    expect(await held()).toBe(0);
  });

  test("made-up links for a new password hold up nobody's sign-in, and no assistant's own address is asked while people wait", async () => {
    const mail = `grabit-${crypto.randomUUID()}@example.com`;
    await Person.signedUp("ana", mail);
    let on = true, sent = 0;
    const flood = Array.from({ length: 20 }, async () => { while (on) sent += Number((await new Person().send("POST", "/api/auth/reset-password", { token: "nu-exista", newPassword: "ceva-ceva-1" })).status === 400); });
    await Bun.sleep(200);
    const signIn = new Person().send("POST", "/api/auth/sign-in/email", { email: mail, password: "o-parola-buna" }).then((r) => r.status);
    const status = await Promise.race([signIn, Bun.sleep(5000).then(() => "still waits")]);
    on = false;
    await Promise.all(flood);
    expect(status).toBe(200);
    expect(sent).toBeGreaterThan(0);
    const name = own();
    const made = await fetch(`${SITE}/api/auth/oauth2/register`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": new Person().address }, body: JSON.stringify({ client_name: name, redirect_uris: ["https://client.example/cb"], token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"], backchannel_logout_uri: "https://client.example/out" }) });
    expect(made.status).toBe(201);
    expect(await sql(`SELECT "backchannelLogoutUri" AS told FROM "oauthClient" WHERE name = '${name}'`)).toEqual([{ told: null }]);
  });

  test("with the setting, whoever the old command named is the owner no more; without it, they are", async () => {
    const { d1, db } = await table(["ana", "dan"]);
    await db.run("INSERT INTO site (key, value) VALUES ('owner', 'dan')");
    const owns = async (id: string, OWNER_EMAIL: string) => (await viewerById({ DB: d1, OWNER_EMAIL } as unknown as Env, id))!.owner;
    expect([await owns("ana", ""), await owns("dan", "")]).toEqual([false, true]);
    expect([await owns("ana", " Ana@Example.com "), await owns("dan", "ana@example.com")]).toEqual([true, false]);
    await db.run(`UPDATE "user" SET "emailVerified" = false`);
    expect(await owns("ana", "ana@example.com")).toBe(false);
  });

  test("nothing in it is a password, a session's key or a sign-in code, nor the site's settings", async () => {
    const secrets = (await sql(`SELECT password AS s FROM account WHERE password IS NOT NULL UNION SELECT token FROM session UNION SELECT id FROM session UNION SELECT value FROM verification UNION SELECT identifier FROM verification`)).map((r) => r.s);
    expect(secrets.length).toBeGreaterThan(3);
    const said = (await Promise.all(ADMIN.map(async (path) => JSON.stringify((await owner.send("GET", `/api/admin/${path}`)).body)))).join();
    expect(secrets.filter((s) => said.includes(s))).toEqual([]);
    const { body } = await owner.send("GET", "/api/admin/people");
    expect(Object.keys(body.some[0]).sort()).toEqual(["apple", "createdAt", "email", "google", "name", "password", "quizzes", "searches", "signedIn", "since"]);
    for (const p of body.some) expect(typeof p.password).toBe("boolean");
    expect(JSON.stringify((await new Person().send("GET", "/api/site")).body)).not.toContain(OWNER);
  });
});

describe("what the owner sees", () => {
  test("every quiz, private ones too, found by its title or its maker, in the order asked for", async () => {
    const [word, mail] = [own(), `${own()}@example.com`];
    const maker = await Person.signedUp("autor", mail);
    await maker.send("POST", "/api/me/name", { name: "Ștefan" });
    const ids: string[] = [];
    for (const title of [`B ${word}`, `A ${word}`]) ids.push((await maker.send("POST", "/api/quizzes", quiz(title))).body.id);
    const find = async (of: string) => (await owner.send("GET", `/api/admin/quizzes?${of}`)).body;
    expect(await find(`search=${word}`)).toMatchObject({ total: 2, some: [{ id: ids[1], standing: "private", games: 0, questions: 2, maker: { name: "Ștefan", email: mail } }, { id: ids[0] }] });
    expect((await find(`search=${word}&sort=title`)).some.map((q: any) => q.id)).toEqual([ids[1], ids[0]]);
    expect((await find(`search=${encodeURIComponent(mail)}`)).total).toBe(2);
    expect((await find(`search=stefan ${word}`)).total).toBe(2); // without its Romanian letter
    expect(await find(`search=${word}&show=public`)).toEqual({ some: [], total: 0 });
    // Page after page, each is there once.
    const total = Number((await sql("SELECT count(*) AS n FROM quiz"))[0].n);
    const seen = new Set<string>();
    for (let from = 0; from < total; from += 40) for (const q of (await find(`from=${from}`)).some) seen.add(q.id);
    expect(seen.size).toBe(total);
    expect((await owner.send("GET", `/api/admin/quizzes/${ids[0]}`)).body.quiz.slides[0].options[0]).toMatchObject({ text: t("Da"), correct: true });
    expect((await owner.send("GET", "/api/admin/quizzes?sort=nope")).status).toBe(422);
    // Seeing it there gives the owner no more in the rest of the site, which their assistants reach too.
    expect((await owner.send("GET", `/api/quizzes/${ids[0]}`)).status).toBe(404);
  });

  test("how many quizzes a day somebody may describe: the owner alone changes it, for one person, within bounds, and it counts at once", async () => {
    const ana = await Person.signedUp("ana"), { email } = (await ana.send("GET", "/api/me")).body, at = "/api/admin/people/searches";
    const seen = async () => (await owner.send("GET", `/api/admin/people?search=${encodeURIComponent(email)}`)).body.some[0].searches;
    expect(await seen()).toBe(20);
    expect((await ana.send("PUT", at, { email, searches: 100 })).status).toBe(404);
    for (const searches of [0, -1, 1.5, 501, "30"]) expect((await owner.send("PUT", at, { email, searches })).status).toBe(422);
    expect((await owner.send("PUT", at, { email: "nobody-at-all@example.com", searches: 30 })).status).toBe(404);
    expect((await owner.send("PUT", at, { email, searches: 1 })).body).toEqual({ searches: 1 });
    const ask = async () => { const { status, body } = await ana.send("POST", "/api/wish", { wish: "Moise" }); return body.error ?? status; };
    expect([await seen(), await ask(), await ask()]).toEqual([1, 200, "ai-often"]);
    await owner.send("PUT", at, { email, searches: 2 });
    expect([await ask(), await ask(), (await ana.send("GET", "/api/me/data")).body.searchesADay]).toEqual([200, "ai-often", 2]);
  });

  test("the people, and who is signed in now", async () => {
    const [here, gone] = [own(), own()].map((w) => `${w}@example.com`) as [string, string];
    await Person.signedUp("aici", here);
    const left = await Person.signedUp("plecat", gone);
    await left.send("POST", "/api/auth/sign-out", {});
    const find = async (of: string) => (await owner.send("GET", `/api/admin/people?${of}`)).body;
    expect((await find(`search=${here}`)).some).toEqual([{ name: "", email: here, createdAt: expect.any(Number), google: false, apple: false, password: true, quizzes: 0, signedIn: 1, since: expect.any(Number), searches: 20 }]);
    expect((await find(`search=${gone}`)).some).toMatchObject([{ signedIn: 0, since: null }]);
    expect([(await find(`search=${here}&now=1`)).total, (await find(`search=${gone}&now=1`)).total]).toEqual([1, 0]);
  });

  test("a game: while it is played, among the live ones, and then in the history, with how it ended and nothing of who played", async () => {
    const word = own();
    const made = (await ana.send("POST", "/api/quizzes", quiz(word))).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id })).body;
    const live = async () => ((await owner.send("GET", "/api/admin/now")).body.games as any[]).find((g) => g.title.ro === word);
    const host = await Seat.open(code, { role: "host", token });
    const [one, two] = [await Seat.player(code, { name: "Numele Meu" }), await Seat.player(code)];
    expect(await live()).toBeUndefined(); // still in its lobby
    host.next();
    await Promise.all([host, one, two].map((s) => s.phase("open", 0)));
    expect(await live()).toEqual({ title: t(word), way: "hall", people: 2, playing: true, waiting: false, since: expect.any(Number) });
    const other = new URL(SITE).host.replace("127.0.0.1", "ebiblia.localhost"); // a site of its own: scripts/dev.ts
    expect((await owner.send("GET", `/api/admin/now?site=${other}`)).body).toMatchObject({ playing: { games: 0 }, waiting: { games: 0 }, games: [] }); // it is on nobody else's domain
    const { since } = await live();
    await Bun.sleep(Math.max(0, one.view!.opensAt - Date.now()) + 50);
    one.answer(0);
    two.answer(1);
    await host.phase("reveal", 0);
    expect((await live()).since).toBe(since); // when it began, not when it last moved
    two.leave();
    await host.until((s) => s.view!.players === 2);
    host.say({ t: "end" });
    await host.phase("podium");
    const history = async () => ((await owner.send("GET", "/api/admin/games")).body.some as any[]).find((g) => g.title?.ro === word);
    let game = await history();
    for (const end = Date.now() + 5000; !game?.ended && Date.now() < end; game = await history()) await Bun.sleep(50);
    expect(game).toEqual({ id: expect.any(String), title: t(word), way: "hall", began: since, ended: expect.any(Number), how: "stopped", players: 2, seen: 1, questions: 2, score: 500 });
    expect(await live()).toBeUndefined();
    const all = JSON.stringify([(await owner.send("GET", "/api/admin/games")).body, (await owner.send("GET", "/api/admin/now")).body]);
    expect(all).not.toContain("Numele Meu");
    expect(all).not.toContain(code);
    const { days } = (await owner.send("GET", "/api/admin/days")).body;
    expect(days).toHaveLength(84);
    expect(days.at(-1).players).toBeGreaterThanOrEqual(2);

    host.say({ t: "again" }); // the same people once more are another game
    await host.phase("lobby");
    await ana.send("DELETE", `/api/quizzes/${made.id}`);
    expect(((await owner.send("GET", "/api/admin/games")).body.some as any[]).find((g) => g.id === game.id)).toMatchObject({ title: null, players: 2 });
    host.say({ t: "end" });
  });

  test("days are Romania's, every one is there, and a year later a game is forgotten", async () => {
    const { d1 } = await table();
    const now = Date.parse("2026-07-10T12:00:00Z");
    const played = (id: string, began: number, players: number) => noteGame(d1, { id, quizId: "none", way: "alone", began, players, seen: 1, questions: 1, score: 1000 });
    await played("late", Date.parse("2026-07-09T21:30:00Z"), 3); // half past midnight on the 10th there
    await played("before", Date.parse("2026-07-09T20:30:00Z"), 5);
    await played("old", now - (HISTORY_DAYS + 1) * DAY, 1);
    const { days, first } = await new Admin(d1).days(now);
    expect(days).toHaveLength(84);
    expect(new Set(days.map((d) => d.day)).size).toBe(84);
    expect(days.slice(-3)).toEqual([{ day: "2026-07-08", games: 0, players: 0 }, { day: "2026-07-09", games: 1, players: 5 }, { day: "2026-07-10", games: 1, players: 3 }]);
    expect(first).toBe(now - (HISTORY_DAYS + 1) * DAY);
    for (const [id, at] of [["new", now - DAY], ["old", now - (HISTORY_DAYS + 1) * DAY]] as const) await keepOpinion(d1, { id, quizId: "none", way: "alone" }, { liked: "Da" }, at);
    await forget(d1, now);
    expect((await new Admin(d1).games()).total).toBe(2);
    expect((await opinions(d1)).some.map(({ id }) => id)).toEqual(["new"]);
  });

  test("a game's end is kept also when it comes to the database before its beginning", async () => {
    const { d1 } = await table();
    const note = { id: "g", quizId: "none", way: "hall" as const, began: 1000, players: 4, seen: 3, questions: 3, score: 700 };
    await noteGame(d1, { ...note, end: { at: 2000, how: "finished" } });
    await noteGame(d1, { ...note, players: 1, seen: 0, score: null });
    expect((await new Admin(d1).games()).some).toMatchObject([{ began: 1000, ended: 2000, how: "finished", players: 4, seen: 3, score: 700 }]);
  });
});

describe("what players say of the game at its end", () => {
  test("both answers of a player are one, without who they are; only who played the game may write, and only the owner reads it", async () => {
    const word = `Părere ${crypto.randomUUID()}`, made = (await ana.send("POST", "/api/quizzes", quiz(word, [ask("Una?")]))).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id })).body;
    const [host, one, two] = await Promise.all([Seat.open(code, { role: "host", token }), Seat.player(code, { name: "Numele Meu" }), Seat.player(code)]);
    const says = (seat: Seat, what: object, by: Partial<NonNullable<Seat["joined"]>> = {}) => new Person().send("POST", `/api/games/${code}/opinion`, { ...seat.joined!, ...by, ...what });
    const said = async () => ((await owner.send("GET", "/api/admin/opinions")).body.some as any[]).filter((o) => o.title?.ro === word);
    await host.until((s) => s.view!.players === 2);
    expect((await says(one, { liked: "Prea devreme" })).status).toBe(404); // no answer was seen yet
    host.next();
    await Promise.all([one.phase("open"), two.phase("open")]);
    await Bun.sleep(Math.max(0, one.view!.opensAt - Date.now()) + 50);
    one.answer(0);
    two.answer(1);
    await host.phase("reveal", 0);
    const late = await Seat.player(code); // came by the code once it was on, as anybody can, again and again
    expect(late.view!.me!.watches).toBe(true);
    host.say({ t: "end" });
    await host.phase("podium");

    expect((await says(late, { liked: "Doar am privit" })).status).toBe(404);
    expect((await says(one, { liked: "  Mi-a plăcut\n mult " })).status).toBe(204);
    host.say({ t: "again" }); // the next game waits for nobody, and what they write meanwhile is still of the last one
    await host.phase("lobby");
    expect((await says(one, { better: "x".repeat(400) })).status).toBe(204);
    expect((await says(two, { better: "Mai multe imagini" })).status).toBe(204);
    expect((await says(late, { better: "Nici după ce începe următorul" })).status).toBe(404);
    expect(await said()).toEqual([two, one].map((seat) => ({ id: expect.any(String), at: expect.any(Number), way: "hall", quizId: made.id, title: t(word), ...(seat === one ? { liked: "Mi-a plăcut mult", better: "x".repeat(300) } : { liked: null, better: "Mai multe imagini" }) })));
    expect([(await says(two, { liked: " \n " })).status, (await says(two, {})).status, (await says(two, { liked: "Nu" }, { token: "altul" })).status, (await says(two, { liked: "Nu" }, { id: one.joined!.id })).status]).toEqual([422, 422, 404, 404]);
    expect(await said()).toHaveLength(2);
    const all = JSON.stringify(await sql("SELECT * FROM opinion"));
    for (const secret of ["Numele Meu", code, one.joined!.id, one.joined!.token]) expect(all).not.toContain(secret);
    host.say({ t: "end" });
    await ana.send("DELETE", `/api/quizzes/${made.id}`);
  });
});

describe("the owner's own notes on questions", () => {
  const all = async () => (await owner.send("GET", "/api/admin/notes")).body as Record<string, { said: string; at: number }>;
  const write = (id: string, said: string, was = "", quiz?: string) => owner.send("PUT", "/api/admin/notes", { id, quiz, said, was });
  const listed = async (id: string) => (await owner.send("GET", "/api/admin/notes/list")).body.some.find((n: any) => n.id === id);

  test("written, changed and taken away on any question, a private quiz's too; listed with the question as it is now, the last written first", async () => {
    const title = own(), asked = ask("Cine?", crypto.randomUUID()), other = ask("Unde?", crypto.randomUUID());
    const { id } = (await ana.send("POST", "/api/quizzes", quiz(title, [asked, other]))).body, before = (await owner.send("GET", "/api/admin/notes/list")).body.total;
    expect(await write(asked.id!, "  De verificat.\nPentru tabără  ", "", id)).toMatchObject({ status: 200, body: { said: "De verificat.\nPentru tabără", at: expect.any(Number) } });
    await write(other.id!, "Prea grea", "", id);
    expect((await all())[asked.id!]!.said).toBe("De verificat.\nPentru tabără");
    const { some, total } = (await owner.send("GET", "/api/admin/notes/list")).body;
    expect([total, some.slice(0, 2).map((n: any) => n.id)]).toEqual([before + 2, [other.id, asked.id]]);
    // Its words are corrected: the note stays with it.
    const read = (await ana.send("GET", `/api/quizzes/${id}`)).body;
    expect((await ana.send("PUT", `/api/quizzes/${id}`, { version: read.version, quiz: { ...read.quiz, slides: [{ ...read.quiz.slides[0], text: t("Cine anume?") }, read.quiz.slides[1]] } })).status).toBe(200);
    expect(await listed(asked.id!)).toMatchObject({ said: "De verificat.\nPentru tabără", question: { text: t("Cine anume?") }, quiz: { id, title: t(title) } });
    expect((await write(asked.id!, "Verificat", "De verificat.\nPentru tabără")).body.said).toBe("Verificat");
    expect((await listed(asked.id!)).quiz.id).toBe(id); // where it was written is still known
    expect(await write(other.id!, " ", "Prea grea")).toMatchObject({ status: 200, body: null });
    expect(Object.keys(await all())).not.toContain(other.id!);
    // The quiz is deleted: what the owner wrote is not.
    await ana.send("DELETE", `/api/quizzes/${id}`);
    expect(await listed(asked.id!)).toMatchObject({ said: "Verificat", question: null, quiz: null });
    await write(asked.id!, "", "Verificat");
  });

  test("what another window wrote meanwhile is not lost, and the same words twice are no trouble", async () => {
    const id = crypto.randomUUID();
    await write(id, "Prima");
    expect(await write(id, "A doua")).toMatchObject({ status: 409, body: { error: "changed" } });
    expect((await write(id, "", "Alta")).status).toBe(409);
    expect((await write(id, "Prima")).status).toBe(200);
    expect((await all())[id]!.said).toBe("Prima");
    expect((await write(id, "", "Prima")).status).toBe(200);
    expect((await write(id, "Din nou", "Prima")).status).toBe(409); // deleted in the other one
    expect((await write(id, "x".repeat(2001))).status).toBe(422);
    expect((await write(id, "O\0 \u{1F54A}", "", "nu-exista")).body.said).toBe("O \u{1F54A}");
    await write(id, "", "O \u{1F54A}");
  });

  test("a question of the ready quizzes keeps its note once it is taken out of them, and is still shown", async () => {
    const id = crypto.randomUUID(), was = ask("Scoasă?", id);
    await write(id, "De ce am scos-o", "", READY);
    await sql(`INSERT INTO doubt (question, decision, decided_at, was) VALUES ('${id}', 'out', 1, '${JSON.stringify(was)}')`);
    expect(await listed(id)).toMatchObject({ said: "De ce am scos-o", question: { text: was.text }, quiz: null });
    await sql(`DELETE FROM doubt WHERE question = '${id}'`);
    await write(id, "", "De ce am scos-o");
  });
});

describe("sharing a quiz", () => {
  const everywhere = async (id: string, word: string) => {
    const guest = new Person();
    return [
      ((await guest.send("GET", `/api/quizzes?search=${word}`)).body as any[]).some((q) => q.id === id),
      ((await guest.send("GET", `/api/quizzes?ids=${id}`)).body as any[]).length > 0,
      (await guest.send("POST", "/api/games", { quizId: id })).status === 201,
      (await guest.send("POST", "/api/online", { quizId: id })).status === 200,
    ];
  };
  const [PUBLIC, HIDDEN] = [[true, true, true, true], [false, false, false, false]];

  test("it waits, unseen by anyone, until the owner approves the version they read; and changed again, it waits again", async () => {
    const word = own();
    const { id, version } = (await ana.send("POST", "/api/quizzes", quiz(word))).body;
    const standing = async () => (await ana.send("GET", "/api/quizzes?mine")).body.find((q: any) => q.id === id).shared;
    expect(await standing()).toEqual({ standing: "private", asked: false });
    for (const [person, status] of [[new Person(), 401], [await Person.signedUp("dan"), 404]] as const) expect((await person.send("PUT", `/api/quizzes/${id}/share`, true)).status).toBe(status);
    expect((await ana.send("PUT", `/api/quizzes/${id}/share`, true)).body).toMatchObject({ version, public: false, shared: { standing: "waiting" } });
    expect(await everywhere(id, word)).toEqual(HIDDEN);
    expect((await owner.send("GET", `/api/admin/quizzes?show=waiting&search=${word}`)).body).toMatchObject({ total: 1, some: [{ id, standing: "waiting" }] });
    expect((await owner.send("GET", "/api/me")).body.waiting).toBeGreaterThan(0);

    // Its maker changes it while the owner reads: what they read is not what would become public.
    const next = (await ana.send("PUT", `/api/quizzes/${id}`, { version, quiz: quiz(word, [ask("Alt text?")]) })).body;
    expect(next.shared.standing).toBe("waiting");
    expect((await owner.send("POST", `/api/admin/quizzes/${id}/approve`, { version })).status).toBe(409);
    expect(await everywhere(id, word)).toEqual(HIDDEN);
    expect((await owner.send("POST", `/api/admin/quizzes/${id}/approve`, { version: next.version })).body.standing).toBe("public");
    expect(await everywhere(id, word)).toEqual(PUBLIC);
    expect(await standing()).toEqual({ standing: "public", asked: true });

    // Saved as it is, it stays; with other words it goes back in line.
    const same = (await ana.send("PUT", `/api/quizzes/${id}`, { version: next.version, quiz: next.quiz })).body;
    expect(same.public).toBe(true);
    const other = (await ana.send("PUT", `/api/quizzes/${id}`, { version: same.version, quiz: { ...next.quiz, description: t("Ceva nou") } })).body;
    expect(other).toMatchObject({ public: false, shared: { standing: "waiting" } });
    expect(await everywhere(id, word)).toEqual(HIDDEN);

    expect((await owner.send("POST", `/api/admin/quizzes/${id}/refuse`, { version: other.version, why: "  Verifică a doua întrebare.  " })).status).toBe(200);
    expect(await standing()).toEqual({ standing: "refused", asked: true, why: "Verifică a doua întrebare." });
    expect((await owner.send("POST", `/api/admin/quizzes/${id}/approve`, { version: other.version })).status).toBe(409); // it is not asked for any more
    expect((await ana.send("PUT", `/api/quizzes/${id}/share`, true)).body.shared).toEqual({ standing: "waiting", asked: true });
    expect((await ana.send("PUT", `/api/quizzes/${id}/share`, false)).body.shared).toEqual({ standing: "private", asked: true });
    expect((await owner.send("GET", `/api/admin/quizzes?show=waiting&search=${word}`)).body.total).toBe(0);
  });

  test("an unfinished one can't be shared, and one left unfinished while it waits can't be approved", async () => {
    const half = { ...ask("Fără răspuns?"), options: [{ text: t("Da"), correct: false }, { text: t("Nu"), correct: false }] };
    const { id } = (await ana.send("POST", "/api/quizzes", quiz("Neterminat", [half]))).body;
    expect(await ana.send("PUT", `/api/quizzes/${id}/share`, true)).toMatchObject({ status: 422, body: { error: "problems" } });
    const good = (await ana.send("POST", "/api/quizzes", quiz("Bun"))).body;
    await ana.send("PUT", `/api/quizzes/${good.id}/share`, true);
    const { version } = (await ana.send("PUT", `/api/quizzes/${good.id}`, { version: good.version, quiz: quiz("Bun", [half]) })).body;
    expect((await owner.send("POST", `/api/admin/quizzes/${good.id}/approve`, { version })).body.error).toBe("problems");
  });

  test("a doubtful question is decided on the site: the next game has it so, everybody's list says so, and it can be taken back", async () => {
    const list = async () => (await owner.send("GET", "/api/admin/doubts")).body as Doubts;
    const before = await list(), waits = async () => (await owner.send("GET", "/api/me")).body.doubts as number;
    const { id, question, proposal, quiz: at, quizzes } = before.open[0]!;
    expect(await waits()).toBe(before.open.length);
    expect((await ana.send("GET", "/api/me")).body.doubts).toBeUndefined();
    const asked = async () => ((await ana.send("GET", `/api/quizzes/${at}`)).body.quiz.slides as Question[]).find((s) => s.id === id);
    expect((await owner.send("POST", "/api/admin/doubts/decide", { id, decision: "taken", was: question })).body.quizzes).toBeGreaterThanOrEqual(quizzes); // an untouched copy in somebody's account is corrected too
    expect((await asked())!.options).toEqual(proposal.options);
    expect(await waits()).toBe(before.open.length - 1);
    expect((await owner.send("POST", "/api/admin/doubts/decide", { id, decision: "kept", was: question })).status).toBe(409);
    expect((await owner.send("POST", "/api/admin/doubts/undo", { id })).status).toBe(200);
    expect((await owner.send("POST", "/api/admin/doubts/decide", { id, decision: "out", was: question })).body).toEqual({ quizzes });
    expect(await asked()).toBeUndefined();
    expect((await owner.send("POST", "/api/admin/doubts/undo", { id })).status).toBe(200);
    expect((await asked())!.options).toEqual(question.options);
    expect((await list()).open.map((d) => d.id)).toEqual(before.open.map((d) => d.id));
  });

  test("the owner's own is public at once, and leaves when they say so; a ready one can't be refused", async () => {
    const { id } = (await owner.send("POST", "/api/quizzes", quiz(own()))).body;
    expect((await owner.send("PUT", `/api/quizzes/${id}/share`, true)).body).toMatchObject({ public: true, shared: { standing: "public" } });
    const changed = (await owner.send("GET", `/api/quizzes/${id}`)).body;
    expect((await owner.send("PUT", `/api/quizzes/${id}`, { version: changed.version, quiz: quiz("Schimbat") })).body.public).toBe(true);
    expect((await owner.send("PUT", `/api/quizzes/${id}/share`, false)).body).toMatchObject({ public: false, shared: { standing: "private", asked: true } });
    const { version } = (await owner.send("GET", `/api/admin/quizzes/${READY}`)).body;
    expect((await owner.send("POST", `/api/admin/quizzes/${READY}/refuse`, { version })).status).toBe(409);
  });

  test("the owner changes anybody's quiz from the admin alone, and it stays its maker's and where it stood", async () => {
    const { id, version } = (await ana.send("POST", "/api/quizzes", quiz(own()))).body, at = `/api/admin/quizzes/${id}`;
    const change = (by: Person, path: string, version: number, title: string, slides?: unknown[]) => by.send("PUT", path, { version, quiz: quiz(title, slides) });
    const other = await Person.signedUp("altul");
    for (const [by, path] of [[ana, at], [other, at], [new Person(), at], [owner, `/api/quizzes/${id}`]] as const) expect((await change(by, path, version, "Luat")).status).toBe(404);
    const stands = async () => { const { mine, public: listed, shared, quiz } = (await ana.send("GET", `/api/quizzes/${id}`)).body; return [mine, listed, shared.standing, quiz.title.ro]; };
    const first = await change(owner, at, version, "Corectat");
    expect([first.status, await stands()]).toEqual([200, [true, false, "private", "Corectat"]]);
    expect((await change(owner, at, version, "Peste")).status).toBe(409); // not over what was changed meanwhile
    await ana.send("PUT", `/api/quizzes/${id}/share`, true);
    const waiting = await change(owner, at, first.body.version, "Tot așteaptă");
    expect(await stands()).toEqual([true, false, "waiting", "Tot așteaptă"]);
    const { version: listed } = (await owner.send("POST", `${at}/approve`, { version: waiting.body.version })).body;
    expect((await change(owner, at, listed, "Neterminat", [{ ...ask("Una?"), options: [{ text: t("Da"), correct: false }, { text: t("Nu"), correct: false }] }])).body.error).toBe("problems");
    expect((await change(owner, at, listed, "Public")).status).toBe(200);
    expect(await stands()).toEqual([true, true, "public", "Public"]);
    expect((await new Person().send("GET", `/api/quizzes/${id}`)).status).toBe(401);
    for (const path of ["share", "public"]) expect((await owner.send("PUT", `/api/quizzes/${id}/${path}`, false)).status).toBe(404);
    expect((await owner.send("DELETE", `/api/quizzes/${id}`)).status).toBe(404); // to correct it is all
  });

  /** In a database of its own, with one public quiz of Dan's. */
  async function dans() {
    const tables = await table();
    const slide = ask("Una?", "q1");
    await tables.db.query("INSERT INTO quiz (id, owner_id, public, questions, data, created_at, updated_at) VALUES ('q', 'dan', 1, 1, ?, 0, 0)").run(JSON.stringify(quiz("Al lui Dan", [slide])));
    const stands = () => tables.db.query("SELECT public, share FROM quiz WHERE id = 'q'").get();
    return { ...tables, slide, stands };
  }

  test("a change that is written just as the owner approves the quiz never reaches the public list", async () => {
    const { db, d1, by, right, stands } = await dans();
    await db.run("UPDATE quiz SET public = 0, share = 'waiting' WHERE id = 'q'");
    // Dan's change was made knowing the version, and read the quiz while it still waited; the yes comes in between.
    right(/^SELECT .*FROM quiz WHERE id/, () => new Admin(d1).approve("q", 1));
    await by("dan").update("q", 1, quiz("Alte cuvinte")).catch(() => {});
    expect(await stands()).toEqual({ public: 0, share: "waiting" });
  });

  test("a correction to a reported question of a public quiz waits too, unless the owner makes it", async () => {
    for (const [owns, after] of [[false, { public: 0, share: "waiting" }], [true, { public: 1, share: null }]] as const) {
      const { d1, slide, stands } = await dans();
      if (owns) await d1.pool.query("INSERT INTO quiz (id, public, questions, data, created_at, updated_at) SELECT 'ready', 1, 1, data, 0, 0 FROM quiz");
      const { quizzes } = await new Reports(d1, { ...viewer, id: owns ? "ana" : "dan", owner: owns }).correct(owns ? "ready" : "q", slide as never, { ...slide, text: t("Corectată?") });
      expect(quizzes).toBe(owns ? 2 : 1);
      expect(await stands()).toEqual(after);
    }
  });
});

describe("the email about quizzes that wait", () => {
  const at = (day: number, hour: number) => Date.parse(`2026-07-0${day}T00:00:00+03:00`) + hour * HOUR; // Romania's own time

  test("at most one a day, only about new ones, with their names and a link", async () => {
    const box = mailbox(0);
    try {
      const { db, d1 } = await table();
      const env = { APP_NAME: "Concurs Biblic", DB: d1, OWNER_EMAIL: "ana@example.com", TELNYX_API_KEY: "local", TELNYX_URL: box.url.origin, MAIL_FROM: "concurs@example.com", CONTACT: "", MOVED_TO: "https://quiz.example.org" } as unknown as Env;
      const mails = async () => (await (await fetch(`${box.url.origin}/mails`)).json()) as { to: string[]; subject: string; text_body: string; html_body: string }[];
      const share = (id: string, title: string, when: number) => db.query("INSERT INTO quiz (id, owner_id, questions, data, created_at, updated_at, share, shared_at) VALUES (?, 'dan', 1, ?, 0, 0, 'waiting', ?)").run(id, JSON.stringify(quiz(title)), when);
      const tick = async (when: number) => (await tellOwner(env, when), (await mails()).length);

      expect(await tick(at(1, 9))).toBe(0); // none waits
      await share("a", "Ioan & <b>Marcu</b>\nBcc: x", at(1, 10));
      expect(await tick(at(2, 7))).toBe(0); // too early in the day
      await Promise.all([tellOwner(env, at(2, 8)), tellOwner(env, at(2, 8))]);
      const [first] = await mails();
      expect(await mails()).toHaveLength(1);
      expect(first).toMatchObject({ to: ["ana@example.com"], subject: "Un concurs nou așteaptă aprobarea ta" });
      expect(first!.text_body).toContain("- Ioan & <b>Marcu</b> Bcc: x\n");
      expect(first!.html_body).not.toContain("<b>Marcu");
      expect(first!.text_body).toContain("https://quiz.example.org/login?waiting");

      await share("b", "Al doilea", at(2, 10));
      expect(await tick(at(2, 23))).toBe(1); // there was one today
      expect(await tick(at(3, 8))).toBe(2);
      const [second] = await mails();
      expect(second!.subject).toBe("Un concurs nou așteaptă aprobarea ta");
      expect(second!.text_body).toContain("Al doilea");
      expect(second!.text_body).not.toContain("Ioan");
      expect(second!.text_body).toContain("așteaptă 2 în total");
      expect(await tick(at(4, 9))).toBe(2); // both still wait, but neither is new

      // The day's 100 emails are used up: these are told the day after.
      for (let i = 0; i < 21; i++) await share(`c${i}`, `Numărul ${i}.`, at(4, 10));
      await db.query("INSERT INTO mail (day, what, n) VALUES ('2026-07-05', 'all', 100)").run();
      expect(await tick(at(5, 9))).toBe(2);
      expect(await tick(at(6, 9))).toBe(3);
      const [third] = await mails();
      expect(third!.subject).toBe("21 de concursuri noi așteaptă aprobarea ta");
      expect(third!.text_body).toContain("- și încă 11\n");

      // To nobody whose mailbox is not proven to be the owner's.
      await share("d", "Ultimul", at(6, 10));
      await db.run(`UPDATE "user" SET "emailVerified" = false`);
      expect(await tick(at(7, 9))).toBe(3);
    } finally {
      await box.stop(true);
    }
  });
});

describe("warm-up questions", () => {
  const now = async () => (await owner.send("GET", "/api/admin/warm-up")).body as WarmUp;
  const put = (more: Partial<WarmUp>, was: WarmUp) => owner.send("PUT", "/api/admin/warm-up", { ...was, ...more });
  const texts = (w: WarmUp) => w.questions.map((q) => q.text.ro);
  afterAll(async () => void (await put({ on: false, questions: [] }, await now()))); // the other tests' games have none

  test("off and none at first; the owner writes, orders, changes and removes them, and what is not complete or was changed elsewhere is refused", async () => {
    await sql("DELETE FROM site WHERE key = 'warm-up'"); // as on a new site, whichever tests ran before
    expect(await now()).toEqual({ on: false, questions: [], version: 0 });
    expect((await put({ on: true }, await now())).body).toMatchObject({ on: false }); // there is nothing to turn on
    const first = await now();
    const { body: two } = await put({ questions: [ask("Una?", "u"), ask("Alta?", "a")] as Question[] }, first);
    expect(two).toMatchObject({ on: false, questions: [{ text: t("Una?") }, { text: t("Alta?") }] });
    expect(await put({ questions: [] }, first)).toMatchObject({ status: 409, body: { error: "changed" } });
    const { body: turned } = await put({ on: true, questions: [two.questions[1], { ...two.questions[0], text: t("Prima?") }] }, two);
    expect([turned.on, texts(turned)]).toEqual([true, ["Alta?", "Prima?"]]);
    for (const bad of [{ ...ask("Fără răspuns?"), options: [{ text: t("Da") }, { text: t("Nu") }] }, ask(""), { ...ask("Cu fișier?"), media: { id: "a".repeat(32), kind: "picture" } }])
      expect((await put({ questions: [bad] as Question[] }, turned)).status).toBe(422);
    expect((await put({ questions: Array.from({ length: LIMITS.warmUpSet + 1 }, (_, i) => ask(`A ${i}-a?`)) as Question[] }, turned)).status).toBe(422);
    expect(await now()).toEqual(turned);
    expect((await put({ questions: [] }, turned)).body).toMatchObject({ on: false, questions: [] });
  });

  /** What a player who asks for the warm-up in this game's lobby is given; null where there is none. */
  const given = async (quizId: string, how: object = {}, by = new Person()) => {
    const { code, token } = (await by.send("POST", "/api/games", { quizId, ...how })).body;
    const player = await Seat.player(code, { host: "friends" in how ? token : undefined });
    return { code, token, player, asked: await warmed(player) };
  };
  const warmed = async (player: Seat): Promise<string[] | null> => {
    if (player.view!.warmUp === undefined) return null;
    const before = player.heard.length, of = () => player.heard.slice(before).map((m) => JSON.parse(m)).find((m) => m.t === "warmUp");
    player.say({ t: "warmUp" });
    await player.until(() => of() !== undefined);
    expect(of().questions.every((q: Question) => q.id === undefined && q.options.some((o) => o.correct))).toBe(true);
    return of().questions.map((q: Question) => q.text.ro);
  };

  test("a quiz's own come before the site's, of which each game draws some at random; off for the quiz or for the site, there are none", async () => {
    const set = Array.from({ length: LIMITS.warmUp + 5 }, (_, i) => `Site ${i}?`);
    await put({ on: true, questions: set.map((q) => ask(q)) as Question[] }, await now());
    const make = async (warmUp?: object) => (await ana.send("POST", "/api/quizzes", { ...quiz(own(), [ask("Una?")]), warmUp })).body.id as string;
    const [without, its, none] = [await make(), await make({ on: true, questions: [ask("A mea?"), ask("Și a mea?")] }), await make({ on: false, questions: [ask("Oprită?")] })];
    const drawn = [(await given(without, {}, ana)).asked!, (await given(READY)).asked!, (await given(READY, { friends: true })).asked!];
    for (const some of drawn) {
      expect(new Set(some).size).toBe(LIMITS.warmUp);
      expect(set).toEqual(expect.arrayContaining(some));
    }
    expect(new Set(drawn.map((some) => some.join())).size).toBe(3); // each game has others, in another order
    expect((await given(its, {}, ana)).asked).toEqual(["A mea?", "Și a mea?"]);
    expect((await given(none, {}, ana)).asked).toBeNull();
    const { code } = (await new Person().send("POST", "/api/online", { quizId: READY })).body;
    expect(await warmed(await Seat.player(code))).toHaveLength(LIMITS.warmUp);
    await put({ on: false }, await now());
    expect((await given(READY)).asked).toBeNull();
    expect((await given(its, {}, ana)).asked).toEqual(["A mea?", "Și a mea?"]);
  });

  test("a question that the game asks for points is never in its warm-up, the site's or the quiz's own, however it is written", async () => {
    const real = ask("Cine a construit corabia?"), again = { ...ask("x"), text: { ro: "cine a construit  corabia", en: "Another" } };
    await put({ on: true, questions: [real, again, ask("Caldă?")] as Question[] }, await now());
    const make = async (warmUp?: object) => (await ana.send("POST", "/api/quizzes", { ...quiz(own(), [ask("Una?"), real]), warmUp })).body.id as string;
    expect((await given(await make(), {}, ana)).asked).toEqual(["Caldă?"]);
    expect((await given(await make({ on: true, questions: [again, ask("A mea?")] }), {}, ana)).asked).toEqual(["A mea?"]);
    expect((await given(await make({ on: true, questions: [real] }), {}, ana)).asked).toBeNull(); // and not the site's instead
  });

  test("nor when the same people play again and other questions are drawn", async () => {
    const all = await sql(`SELECT DISTINCT s.data::jsonb -> 'text' ->> 'ro' AS ro FROM quiz q, jsonb_array_elements(q.data::jsonb -> 'slides') s(data) WHERE q.id ~ '^rc-people-titus(-[0-9]+)?$'`) as { ro: string }[];
    await put({ on: true, questions: [...all.map(({ ro }) => ask(ro)), ask("Caldă?")] as Question[] }, await now());
    const { player, asked } = await given("random-10-people-titus", { friends: true });
    expect([all.length, asked!.length]).toEqual([20, 11]); // the ten that this game doesn't ask, and the one of no game
    player.next();
    await player.until((s) => s.view!.phase !== "lobby");
    player.say({ t: "end" });
    await player.phase("podium");
    player.say({ t: "again" });
    await player.phase("lobby");
    expect(await warmed(player)).toEqual(["Caldă?"]); // it asks those ten now
  });

  test("whoever leads sends everybody there, also who comes later; once the game starts nobody is given them, and it counts as any other", async () => {
    const id = (await ana.send("POST", "/api/quizzes", { ...quiz(own(), [ask("Una?")]), warmUp: { on: true, questions: [ask("Caldă?")] } })).body.id;
    const { code, token, player } = await given(id, {}, ana), host = await Seat.open(code, { role: "host", token }), screen = await Seat.open(code, { role: "screen" });
    await host.until((s) => s.view?.players === 1);
    for (const seat of [player, screen]) { // not theirs to say: once the site has answered what they said after it, nothing has changed
      seat.say({ t: "warmAll", on: true });
      seat.say({ t: "clock", c: 5 });
      await seat.until((s) => s.heard.some((m) => m.includes('"t":"clock","c":5')));
      expect([player, host, screen].flatMap((s) => s.heard.filter((m) => m.includes('"warmUp":true')))).toEqual([]);
    }
    host.say({ t: "warmAll", on: true });
    await Promise.all([player, host, screen].map((s) => s.until((s) => s.view?.warmUp === true)));
    expect((await Seat.player(code)).view!.warmUp).toBe(true);
    await host.until((s) => s.view!.players === 2);
    host.next();
    await player.phase("ready");
    expect(player.view).toMatchObject({ index: 0, slide: { text: t("Una?") } });
    expect(player.view!.warmUp).toBeUndefined();
    const heard = player.heard.length;
    player.say({ t: "warmUp" });
    player.say({ t: "clock", c: 7 });
    await player.until((s) => s.heard.slice(heard).some((m) => m.includes('"t":"clock"')));
    expect(player.heard.slice(heard).filter((m) => m.includes('"t":"warmUp"'))).toEqual([]);
  });
});
