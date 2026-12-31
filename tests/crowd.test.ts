/** A room with very many people: what is told and kept once for all of them is just what each would have been told alone. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { LiveHost, type LiveSocket, socketOf } from "../src/host/live";
import { freshDatabase } from "../src/host/testing";
import type { ToServer, View, Way } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";
import { secretHash } from "../src/worker/hashes";
import { GameRoom } from "../src/worker/room";

setDefaultTimeout(20_000);
const { db } = await freshDatabase("migrations");
afterAll(() => db.close());
const text = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [1, 2].map((n) => ({
  type: "question", id: `q${n}`, text: text(`Q${n}`), showText: true, options: ["a", "b", "c"].map((o, i) => ({ text: text(o), correct: !i })), points: 1000, seconds: 20, reference: text(""), explanation: text("Because"),
}) as unknown as Slide);
const quiz = { quizId: "none", title: text("T"), slides, auto: false, leaderboardEvery: 1 };

/** The rooms by their codes: one of an earlier test may wake at any time. */
const open = new Map<string, any>();
class Open extends GameRoom { constructor(...given: ConstructorParameters<typeof GameRoom>) { super(...given); open.set(this.ctx.id.name, this); } }
async function start() {
  const live = new LiveHost(db);
  const env = { DB: db, ONLINE: { idFromName: () => "all", get: () => ({ tell: async () => {} }) } };
  const rooms = live.namespace("room", Open, () => env);
  await live.start();
  return { live, rooms };
}
interface Phone { ws: LiveSocket; views: View[]; said: string[]; say(m: ToServer): void; pass?: { id: string; token: string }; out?: boolean }
async function connect(rooms: Awaited<ReturnType<typeof start>>["rooms"], code: string, hello: object): Promise<Phone> {
  const ws = socketOf(await rooms.getByName(code).fetch(new Request("http://x/", { headers: { upgrade: "websocket" } })))!;
  const phone: Phone = { ws, views: [], said: [], say: (m) => ws.heard(JSON.stringify(m)) };
  ws.opened({ close: () => void (phone.out = true), send: (data) => {
    const m = JSON.parse(String(data));
    phone.said.push(m.t);
    if (m.t === "view") phone.views.push(m);
    if (m.t === "joined") phone.pass = m;
  } });
  phone.say({ ...hello, t: "hello" } as ToServer);
  return phone;
}
const until = async (done: () => boolean) => { for (const end = Date.now() + 10_000; !done(); await Bun.sleep(5)) if (Date.now() > end) throw new Error(`waited for ${done}`); };

test("in every way to play and at every step, each screen is told the same as if it were alone", async () => {
  const { live, rooms } = await start();
  let code = 100_000;
  // `shown`: who of the players, online, agreed that the others see them; a single one has nobody to compare with, and the hidden ones have.
  const all = (_: number) => true, half = (i: number) => i % 2 === 1, single = (i: number) => i === 0;
  for (const [way, teams, shown] of [["hall", 0, all], ["hall", 3, all], ["friends", 0, all], ["friends", 2, all], ["online", 0, half], ["online", 0, single]] as [Way, number, (i: number) => boolean][]) {
    const name = String(++code);
    await rooms.getByName(name).create(name, quiz, secretHash("host"), "", way);
    const phones: Phone[] = [];
    if (way === "hall") phones.push(await connect(rooms, name, { role: "host", token: "host" }), await connect(rooms, name, { role: "screen" }));
    phones.push(await connect(rooms, name, { role: "player" })); // is still choosing a name
    const players: Phone[] = [];
    for (let i = 0; i < 8; i++) {
      players.push(await connect(rooms, name, { role: "player", ...(way === "friends" && !i && { host: "host" }) }));
      players[i]!.say({ t: "join", name: `Ana ${i}`, ...(shown(i) && { key: secretHash(`${i}`) }) });
      await until(() => Boolean(players[i]!.pass));
    }
    phones.push(...players);
    const room = open.get(name), { game } = room;
    if (teams) game.setTeams(teams, 0);
    const steps: string[] = [];
    let now = Date.now();
    const same = () => {
      const last = () => phones.map((p) => p.views.at(-1)!);
      room.showAll(now);
      const together = last();
      for (const { ws } of phones) room.show(ws, now);
      expect(together).toEqual(last());
      expect(together.at(-1)!.me!.name).toBe("Ana 7");
      steps.push(game.state.phase);
    };
    same();
    while (game.state.phase !== "podium") {
      now += 3000;
      game.next(game.state.phase, game.state.index, now);
      if (game.state.phase === "open") for (const [i, { pass }] of players.entries()) if (i !== 3) game.answer(pass!.id, game.state.index, [i % 3], now + 500 + i * 100);
      same();
    }
    expect(steps).toEqual(expect.arrayContaining(["lobby", "ready", "open", "reveal", "podium"]));
    if (way === "hall") expect(steps).toContain("board");
  }
  await live.stop();
});

test("when hundreds come, go and come back at once the host is told a few times, at last of them all, and all of it is there after a restart", async () => {
  const code = "200000", first = await start();
  await first.rooms.getByName(code).create(code, quiz, secretHash("host"), "");
  const host = await connect(first.rooms, code, { role: "host", token: "host" });
  await until(() => host.views.length === 1);
  const phones = await Promise.all(Array.from({ length: 200 }, () => connect(first.rooms, code, { role: "player" })));
  for (const [i, phone] of phones.entries()) phone.say({ t: "join", name: `Ana ${i}` });
  await until(() => host.views.at(-1)!.players === 200 && host.views.at(-1)!.names!.length === 200);
  expect(host.views.length).toBeLessThan(80); // up to 40 people each is told at once
  const seen = host.views.length;
  for (const { ws } of phones.slice(0, 150)) ws.closed(1006);
  await until(() => host.views.at(-1)!.names!.filter((n) => n.here).length === 50);
  expect(host.views.length - seen).toBeLessThan(10);
  await first.live.stop();

  const second = await start();
  const back = await Promise.all(phones.map(({ pass }) => connect(second.rooms, code, { role: "player", ...pass })));
  await until(() => back.every((p) => p.views.length > 0));
  expect(back.map((p) => p.views[0]!.me!.name)).toEqual(phones.map((_, i) => `Ana ${i}`));
  await second.live.stop();
});

test("while the whole site is late, a small room too tells of its newcomers together; each of them has their own place at once", async () => {
  const { live, rooms } = await start();
  Object.defineProperty(live, "late", { get: () => 200, set() {} });
  const code = "250000";
  await rooms.getByName(code).create(code, quiz, secretHash("host"), "");
  const host = await connect(rooms, code, { role: "host", token: "host" });
  const phones = await Promise.all(Array.from({ length: 15 }, () => connect(rooms, code, { role: "player" })));
  const from = Date.now();
  for (const [i, phone] of phones.entries()) phone.say({ t: "join", name: `Ana ${i}` });
  await until(() => phones.every((p) => p.views.at(-1)?.me));
  expect(Date.now() - from).toBeLessThan(400); // the others are told only then
  expect(host.views.at(-1)?.names ?? []).toEqual([]);
  await until(() => [host, ...phones].every((p) => p.views.at(-1)!.players === 15));
  expect(host.views.length).toBeLessThan(6);
  // The game itself waits for nothing.
  host.say({ t: "next", phase: "lobby", index: -1 });
  await until(() => phones.every((p) => p.views.at(-1)!.phase === "ready"));
  await live.stop();
});

test("whoever joins and leaves without end, or says the same again and again, does not make the room tell everyone each time; the others see how it is in the end", async () => {
  const { live, rooms } = await start();
  let code = 300_000;
  for (const [players, most] of [[8, 60], [60, 15]] as const) {
    const name = String(++code);
    await rooms.getByName(name).create(name, quiz, secretHash("host"), "");
    const host = await connect(rooms, name, { role: "host", token: "host" });
    const phones = await Promise.all(Array.from({ length: players }, () => connect(rooms, name, { role: "player" })));
    for (const [i, phone] of phones.entries()) phone.say({ t: "join", name: `Ana ${i}` });
    await until(() => host.views.at(-1)?.players === players && phones.every((p) => p.pass));
    host.say({ t: "next", phase: "lobby", index: -1 });
    await until(() => phones.every((p) => p.views.at(-1)!.phase === "ready"));
    const before = phones[0]!.views.length, from = Date.now();
    for (let i = 0; i < 200; i++) {
      const stranger = await connect(rooms, name, { role: "player" });
      stranger.say({ t: "join", name: `x${i}` });
      await until(() => Boolean(stranger.pass));
      stranger.say({ t: "leave" });
      await until(() => Boolean(stranger.out));
      stranger.ws.closed(4003);
    }
    for (let i = 0, { pass, ws } = phones[2]!; i < 100; i++) { // and one of the players, who closes the page and opens it again
      ws.heard(JSON.stringify({ t: "gone" }));
      await until(() => open.get(name).game.players.get(pass!.id).gone !== undefined);
      ws.closed(1001);
      const back = await connect(rooms, name, { role: "player", ...pass });
      await until(() => Boolean(back.views.at(-1)?.me));
      ({ ws } = back);
    }
    const seconds = (Date.now() - from) / 1000;
    expect(phones[0]!.views.length - before).toBeLessThan(most + 10 * seconds);
    host.say({ t: "kick", id: phones[1]!.pass!.id });
    await until(() => phones[0]!.views.at(-1)!.players === players - 1 && host.views.at(-1)!.names!.length === players - 1);
  }
  await live.stop();
});
