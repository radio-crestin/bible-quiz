import { createHash } from "node:crypto";
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { inTurns } from "../scripts/local/several";
import { freshDatabase, startRedis } from "../src/host/testing";
import { everyReady } from "../scripts/quizzes/load";
import { putReady } from "../src/worker/shelf";
import { Person, READY, Seat } from "./support";

setDefaultTimeout(60_000);
const running: Bun.Subprocess[] = [];
afterAll(async () => { for (const p of running) p.kill("SIGKILL"); });

/** The site as it runs online, on a database of its own. */
async function start(url: string, port = "0", more: Record<string, string> = {}) {
  const env = { ...process.env, DATABASE_URL: url, PORT: port, HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: "tests", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", REDIS_URL: "", ...more };
  const site = Bun.spawn(["bun", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  running.push(site);
  let said = "", at = "";
  for await (const chunk of site.stdout.pipeThrough(new TextDecoderStream())) if ((at = (said += chunk).match(/is at (\S+)$/m)?.[1] ?? "")) break;
  return { at, port: new URL(at).port, stop: async (how: "SIGTERM" | "SIGKILL" = "SIGTERM") => (site.kill(how), site.exited) };
}

test("a hall's game goes on after a new version of the site: everyone keeps their place, answers and points, and the question its time", async () => {
  const { db, url } = await freshDatabase("migrations");
  await putReady(db, (await everyReady()).filter((r) => r.id === READY));
  const before = await start(url);
  const { code, token } = (await new Person(before.at).send("POST", "/api/games", { quizId: READY })).body;
  const host = await Seat.open(code, { role: "host", token }, before.at);
  const seats = await Promise.all(Array.from({ length: 5 }, async (_, i) => {
    const seat = await Seat.open(code, { role: "player" }, before.at);
    seat.say({ t: "join", name: `Ana ${i}` });
    await seat.until((s) => s.joined !== null);
    return seat;
  }));
  const open = async (seat: Seat) => { while (seat.view!.phase !== "open") { seat.next(); const was = seat.view!.phase; await seat.until((s) => s.view!.phase !== was, 20_000); } };
  await host.until((s) => s.view?.players === 5);
  await open(host);
  await seats[0]!.phase("open");
  await Bun.sleep(host.view!.opensAt - host.view!.now + 100);
  seats[0]!.answer(0);
  await host.until((s) => s.heard.some((m) => m.includes('"answered":1')));
  const left = host.view!.closesAt - host.view!.now;

  expect(await before.stop()).toBe(0);
  await Promise.all([host, ...seats].map((s) => s.until((x) => x.closed === 1012)));
  await Bun.sleep(1500);
  const after = await start(url, before.port);

  const again = await Seat.open(code, { role: "host", token }, after.at);
  await again.until((s) => s.view !== null);
  expect(again.view).toMatchObject({ phase: "open", index: host.view!.index, players: 5, answered: 1 });
  expect(again.view!.closesAt - again.view!.now).toBeWithin(left - 1000, left + 6000); // the time the site was away is given back
  const back = await Promise.all(seats.map((s) => Seat.open(code, { role: "player", id: s.joined!.id, token: s.joined!.token }, after.at)));
  await Promise.all(back.map((s, i) => s.until((x) => x.view?.me?.name === seats[i]!.name)));
  await Bun.sleep(Math.max(0, again.view!.opensAt - again.view!.now + 100));
  for (const seat of back.slice(1)) seat.answer(0);
  await again.phase("reveal");
  expect(again.view!.answered).toBe(5);
  expect(await after.stop()).toBe(0);
  await db.close();
});

test("a game also goes on after the site dies in the middle of a question, with no moment to save anything", async () => {
  const { db, url } = await freshDatabase("migrations");
  await putReady(db, (await everyReady()).filter((r) => r.id === READY));
  const before = await start(url);
  const { code, token } = (await new Person(before.at).send("POST", "/api/games", { quizId: READY })).body;
  const host = await Seat.open(code, { role: "host", token }, before.at);
  const seat = await Seat.open(code, { role: "player" }, before.at);
  seat.say({ t: "join", name: "Dan" });
  await host.until((s) => s.view?.players === 1);
  while (host.view!.phase !== "open") { host.next(); const was = host.view!.phase; await host.until((s) => s.view!.phase !== was, 20_000); }
  // Not answered yet, or the question would be over: the only player's place and the question itself are what must be there again.
  const kept = async () => (await db.prepare("SELECT 1 FROM live WHERE kind = 'room' AND name = ? AND key = 'state' AND value LIKE '%\"phase\":\"open\"%'").bind(code).first()) !== null;
  for (const end = Date.now() + 5000; !(await kept()) && Date.now() < end;) await Bun.sleep(25);
  expect(await kept()).toBe(true); // saved while it is played, not only when it stops

  await before.stop("SIGKILL");
  const after = await start(url, before.port);
  const again = await Seat.open(code, { role: "host", token }, after.at);
  const back = await Seat.open(code, { role: "player", id: seat.joined!.id, token: seat.joined!.token }, after.at);
  await again.until((s) => s.view !== null);
  await back.until((s) => s.view?.me !== undefined);
  expect(again.view).toMatchObject({ phase: "open", index: host.view!.index, players: 1 });
  expect(back.name).toBe(seat.name);
  await Bun.sleep(Math.max(0, again.view!.opensAt - again.view!.now + 100));
  back.answer(0);
  await again.phase("reveal");
  expect(again.view!.answered).toBe(1);
  expect(await after.stop()).toBe(0);
  await db.close();
});

test("from one copy to three and back, step by step as on the servers, and without Redis for a while: the same game goes on, with everyone's place and answers", async () => {
  const { db, url } = await freshDatabase("migrations"), ready = await everyReady();
  await putReady(db, ready.filter((r) => r.id === READY));
  const { slides } = ready.find((r) => r.id === READY)!.quiz, rightOf = (index: number) => { const s = slides[index]!; return s.type === "question" ? s.options.findIndex((o) => o.correct) : -1; };
  const redis = startRedis(), shared = { REDIS_URL: redis.url };
  type Site = Awaited<ReturnType<typeof start>>;
  let sites: Site[] = [await start(url)];
  const door = inTurns(0, () => sites.map((s) => Number(s.port))), at = `http://127.0.0.1:${door.port}`; // each connection to the next copy
  /** As a phone does it: until it comes to the copy that has the game. */
  const come = async (hello: Parameters<typeof Seat.open>[1]) => {
    for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(100)) {
      const seat = await Seat.open(code, hello, at).catch(() => null);
      if (await seat?.until((s) => s.view !== null, 2000).then(() => true, () => false)) return seat!;
    }
    throw new Error("the game was not found again");
  };
  const { code, token } = (await new Person(at).send("POST", "/api/games", { quizId: READY })).body;
  let host = await come({ role: "host", token }), seats = await Promise.all(Array.from({ length: 6 }, () => Seat.player(code, {}, at)));
  const passes = seats.map((s) => s.joined!);
  let answers = 0;
  /** Everybody finds their place again, and a whole question goes well. */
  const goesOn = async () => {
    host = await come({ role: "host", token });
    seats = await Promise.all(passes.map(({ id, token }) => come({ role: "player", id, token })));
    expect(seats.map((s) => s.view!.me?.hits)).toEqual(passes.map(() => answers));
    while (host.view!.phase !== "open") { const { phase, index } = host.view!; host.next(); await host.until((s) => s.view!.phase !== phase || s.view!.index !== index, 20_000); }
    const { index, opensAt, now } = host.view!;
    await Promise.all(seats.map((s) => s.phase("open", index)));
    await Bun.sleep(Math.max(0, opensAt - now) + 100);
    for (const seat of seats) seat.answer(rightOf(index));
    await Promise.all([host, ...seats].map((s) => s.phase("reveal", index)));
    answers++;
    expect(seats.map((s) => s.view!.me!.hits)).toEqual(passes.map(() => answers));
  };
  await goesOn();

  await sites[0]!.stop(); // still one copy, and the old one goes first
  sites = [await start(url, "0", shared)];
  await goesOn();
  sites.push(...(await Promise.all([start(url, "0", shared), start(url, "0", shared)])));
  await goesOn();

  await sites.shift()!.stop(); // a copy goes: the other two have its games
  await goesOn();

  redis.stop();
  await goesOn(); // each phone tries until it is at the right copy
  const made = await Promise.all(Array.from({ length: 12 }, (_, i) => new Person(sites[i % 2]!.at).send("POST", "/api/games", { quizId: READY })));
  expect(made.map((m) => m.status)).toEqual(Array(12).fill(201)); // whichever copy is asked makes it, under a code of its own
  const looks = await Promise.all(sites.map((s) => new Person(s.at).send("GET", `/api/games/${code}`)));
  expect(looks.map((l) => l.status).sort()).toEqual([200, 503]);
  expect(looks.find((l) => l.status === 503)!.body).toEqual({ error: "server", again: true }); // so a page asks again: call in src/client/api.ts
  redis.start();
  await goesOn();

  await Promise.all(sites.splice(1).map((s) => s.stop())); // and back: one copy first
  await goesOn();
  await sites[0]!.stop();
  sites = [await start(url)];
  await goesOn();
  await sites[0]!.stop();
  door.stop(true);
  redis.stop();
  await db.close();
}, 120_000);

test("signed out, with a new password or with the account deleted while Redis is away: their keys run no game at another copy, and a new sign-in does", async () => {
  const { db, url } = await freshDatabase("migrations");
  await putReady(db, (await everyReady()).filter((r) => r.id === READY));
  const redis = startRedis(), sites = await Promise.all([1, 2].map(() => start(url, "0", { REDIS_URL: redis.url })));
  const email = "ana@example.com", password = "o-parola-buna", signIn = (who: Person, password: string) => who.send("POST", "/api/auth/sign-in/email", { email, password });
  const refused = (seat: Seat) => seat.until((s) => s.heard.some((m) => m.includes('"refused"')), 15_000);

  for (const how of ["sign-out", "new password", "account deleted"]) {
    // One browser, which comes to either copy; a cookie is for both.
    const ana = how === "new password" ? new Person(sites[0]!.at) : await Person.signedUp("ana", how === "sign-out" ? email : `ana-${how.length}@example.com`, sites[0]!.at);
    if (how === "new password") expect((await signIn(ana, password)).status).toBe(200);
    let made = await ana.send("POST", "/api/games", { quizId: READY });
    for (const end = Date.now() + 15_000; made.status !== 201 && Date.now() < end; made = await ana.send("POST", "/api/games", { quizId: READY })) await Bun.sleep(200); // until the copies speak to each other again
    const { code, token } = made.body;
    redis.stop();
    const has = async (at: string) => (await new Person(at).send("GET", `/api/games/${code}`)).status === 200;
    const there = await Promise.all(sites.map((s) => has(s.at)));
    expect([...there].sort()).toEqual([false, true]);
    const near = sites[there.indexOf(true)]!.at, far = sites[there.indexOf(false)]!.at;
    const open = await Seat.open(code, { role: "host", token }, near);
    await open.until((s) => s.view !== null); // still signed in

    ana.at(far);
    if (how === "sign-out") expect((await ana.send("POST", "/api/auth/sign-out", {})).status).toBe(200);
    if (how === "account deleted") expect((await ana.send("POST", "/api/auth/delete-user", { password })).status).toBe(200);
    if (how === "new password") {
      const { rows: [{ id }] } = await db.pool.query(`SELECT id FROM "user" WHERE email = $1`, [email]), key = "a-link-of-this-test-alone";
      await db.pool.query(`INSERT INTO verification (id, identifier, value, "expiresAt") VALUES ($1, $2, $3, now() + interval '1 hour')`, [crypto.randomUUID(), createHash("sha256").update(`reset-password:${key}`).digest("base64url"), id]);
      expect((await new Person(far).send("POST", "/api/auth/reset-password", { newPassword: "alta-parola-buna", token: key })).status).toBe(200);
    }
    // Each finds it out in its own way: who comes with the key, who asks for another quiz with it, and the page that was open all along, once the copies speak again.
    if (how === "sign-out") {
      const late = await Seat.open(code, { role: "host", token }, near);
      late.say({ t: "next", phase: "lobby", index: -1 }); // said in the same breath
      await refused(late);
      expect((await Seat.player(code, {}, near)).view!.phase).toBe("lobby");
    }
    if (how !== "new password") {
      redis.start();
      await refused(open);
      continue;
    }
    expect((await new Person(near).send("PUT", `/api/games/${code}/quiz`, { quizId: READY, token })).status).toBe(403);
    const again = new Person(near);
    expect((await signIn(again, "alta-parola-buna")).status).toBe(200);
    const { token: lent } = (await again.send("POST", `/api/games/${code}/host`, {})).body;
    redis.start();
    await refused(open);
    const side = await Seat.open(code, { role: "host", token: lent }, near);
    await side.until((s) => s.view !== null);
    await Bun.sleep(5000); // until the game was asked again: the key of a later sign-in stays
    expect(side.heard.some((m) => m.includes('"refused"'))).toBe(false);
  }
  await Promise.all(sites.map((s) => s.stop()));
  redis.stop();
  await db.close();
}, 120_000);
