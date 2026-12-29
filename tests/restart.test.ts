import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { freshDatabase } from "../src/host/testing";
import { first } from "../scripts/ready/load";
import { putReady } from "../src/worker/shelf";
import { Person, Seat } from "./support";

setDefaultTimeout(60_000);
const running: Bun.Subprocess[] = [];
afterAll(async () => { for (const p of running) p.kill("SIGKILL"); });

/** The site as it runs online, on a database of its own. */
async function start(url: string, port = "0") {
  const env = { ...process.env, DATABASE_URL: url, PORT: port, HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: "tests", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef" };
  const site = Bun.spawn(["bun", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  running.push(site);
  let said = "", at = "";
  for await (const chunk of site.stdout.pipeThrough(new TextDecoderStream())) if ((at = (said += chunk).match(/is at (\S+)$/m)?.[1] ?? "")) break;
  return { at, port: new URL(at).port, stop: async (how: "SIGTERM" | "SIGKILL" = "SIGTERM") => (site.kill(how), site.exited) };
}

test("a hall's game goes on after a new version of the site: everyone keeps their place, answers and points, and the question its time", async () => {
  const { db, url } = await freshDatabase("migrations");
  await putReady(db, await first());
  const before = await start(url);
  const { code, token } = (await new Person(before.at).send("POST", "/api/games", { quizId: "easy-start" })).body;
  const host = await Seat.open(code, { role: "host", token }, before.at);
  const seats = await Promise.all(Array.from({ length: 5 }, async () => {
    const seat = await Seat.open(code, { role: "player" }, before.at);
    seat.say({ t: "names", lang: "ro" });
    await seat.until((s) => s.offered.length > 0);
    seat.say({ t: "join", name: seat.offered[0]!.woman });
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
  await putReady(db, await first());
  const before = await start(url);
  const { code, token } = (await new Person(before.at).send("POST", "/api/games", { quizId: "easy-start" })).body;
  const host = await Seat.open(code, { role: "host", token }, before.at);
  const seat = await Seat.open(code, { role: "player" }, before.at);
  seat.say({ t: "names", lang: "ro" });
  await seat.until((s) => s.offered.length > 0);
  seat.say({ t: "join", name: seat.offered[0]!.man });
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
