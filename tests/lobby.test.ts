import { afterAll, beforeEach, expect, mock, setSystemTime, test } from "bun:test";
import type { Slide } from "../src/shared/quiz";

/** The lobby and the list of lobbies while the site stops and starts, and hours pass: what a running site cannot be asked for. Their storage, clock and sockets are played here. */
mock.module("cloudflare:workers", () => ({ DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } }));
Object.assign(globalThis, { WebSocketRequestResponsePair: class {} });
const { GameRoom } = await import("../src/worker/room");
const { GRACE_MS, LEAD_MS, READY_MS } = await import("../src/worker/game");
const { Online } = await import("../src/worker/online");

const t = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [{ type: "question", text: t("One"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] }];
const quiz = { title: t("Quiz"), slides, auto: false };
const START = Date.UTC(2027, 0, 1);

/** What outlives a stop of the site: an object's storage and its alarm. Its sockets do not. */
class Kept {
  kv = new Map<string, unknown>();
  alarm: number | null = null;
  sockets: unknown[] = [];
  told: Promise<unknown>[] = [];
  ctx = {
    storage: {
      kv: {
        get: (k: string) => structuredClone(this.kv.get(k)), put: (k: string, v: unknown) => void this.kv.set(k, structuredClone(v)), delete: (k: string) => this.kv.delete(k),
        list: ({ prefix }: { prefix: string }) => structuredClone([...this.kv].filter(([k]) => k.startsWith(prefix))),
      },
      setAlarm: async (at: number) => void (this.alarm = at), deleteAlarm: async () => void (this.alarm = null), deleteAll: async () => this.kv.clear(),
    },
    getWebSockets: () => this.sockets, setWebSocketAutoResponse: () => {}, waitUntil: (p: Promise<unknown>) => void this.told.push(p),
  };
}
let rooms: Map<string, Kept>, meeting: Kept, running: Map<Kept, any>;
/** An object of the site, started when it is first needed. */
const awake = (Kind: any, kept: Kept) => running.get(kept) ?? (running.set(kept, new Kind(kept.ctx, env)), running.get(kept));
const one = (kinds: Map<string, Kept>, name: string) => kinds.get(name) ?? (kinds.set(name, new Kept()), kinds.get(name)!);
const env = {
  ROOMS: { idFromName: (code: string) => code, get: (code: string) => awake(GameRoom, one(rooms, code)) },
  ONLINE: { idFromName: () => "all", get: () => awake(Online, meeting) },
};
const site = { list: () => env.ONLINE.get().list(), stops: () => running.clear() };
/** Time goes on: a room whose alarm is due wakes up, one that has none never does. */
const pass = async (room: Kept, ms: number) => {
  const until = Date.now() + ms;
  while (room.alarm !== null && room.alarm <= until) {
    setSystemTime(Math.max(room.alarm, Date.now()));
    room.alarm = null;
    await awake(GameRoom, room).alarm();
    await Promise.all(room.told);
  }
  setSystemTime(until);
};
/** Somebody comes and waits in the quiz's lobby. */
const comes = async (name: string) => {
  const code = await env.ONLINE.get().enter("quiz", quiz);
  const room = rooms.get(code)!;
  let seat: unknown = { role: "player", id: null, host: false, names: { man: name, woman: "Lydia12" } };
  const ws = { deserializeAttachment: () => seat, serializeAttachment: (s: unknown) => void (seat = s), send: () => {}, close: () => {} };
  room.sockets.push(ws);
  running.delete(room); // it slept, and wakes with the new socket
  await awake(GameRoom, room).webSocketMessage(ws, JSON.stringify({ t: "join", name }));
  await Promise.all(room.told);
  return room;
};
const waiting = async () => (await site.list()).map((l: { waiting: number }) => l.waiting);

beforeEach(() => {
  setSystemTime(START);
  [rooms, meeting, running] = [new Map(), new Kept(), new Map()];
});
afterAll(() => void setSystemTime());

test("a lobby is shown while people wait in it, and no longer once the site stopped and they did not come back", async () => {
  for (const people of [["Noah"], ["Ruth", "Boaz"]]) {
    let room!: Kept;
    for (const name of people) room = await comes(name);
    expect(await waiting()).toEqual([people.length]);
    room.sockets = [];
    site.stops();
    await pass(room, 60_000);
    expect(await waiting()).toEqual([]);
  }
});

test("who waits for long is shown all that time, until the room closes", async () => {
  const room = await comes("Noah");
  await pass(room, 5 * 3_600_000);
  expect(await waiting()).toEqual([1]);
  await pass(room, 2 * 3_600_000);
  expect(await waiting()).toEqual([]);
  expect(room.kv.size).toBe(0);
});

test("a question opens and closes at its own moments, also when the site stops in the middle of it or someone comes back", async () => {
  for (const between of ["nothing", "the site stops", "someone comes back"]) {
    const room = one(rooms, between);
    const views: any[] = [];
    let seat: unknown = { role: "host", id: null, host: true };
    const host = { deserializeAttachment: () => seat, serializeAttachment: (s: unknown) => void (seat = s), send: (m: string) => void views.push(JSON.parse(m)), close: () => {} };
    room.sockets.push(host);
    await awake(GameRoom, room).create("123456", quiz, "", "");
    running.delete(room); // it slept, and wakes with the host's socket
    const meanwhile = async () => {
      if (between === "the site stops") running.delete(room);
      if (between !== "someone comes back") return;
      let blank: unknown = { role: null, id: null, host: false };
      const screen = { deserializeAttachment: () => blank, serializeAttachment: (s: unknown) => void (blank = s), send: () => {}, close: () => {} };
      room.sockets.push(screen);
      running.delete(room);
      await awake(GameRoom, room).webSocketMessage(screen, JSON.stringify({ t: "hello", role: "screen" }));
      await Promise.all(room.told);
    };
    const start = Date.now();
    await awake(GameRoom, room).webSocketMessage(host, JSON.stringify({ t: "next", phase: "lobby", index: -1 }));
    await Promise.all(room.told);
    await pass(room, 1000);
    await meanwhile();
    await pass(room, READY_MS + 5000);
    await meanwhile();
    await pass(room, 60_000);
    const moments = views.filter((v, i) => v.phase !== views[i - 1]?.phase).map((v) => [v.phase, v.since - start]);
    const opens = READY_MS + LEAD_MS;
    expect([between, ...moments]).toEqual([between, ["ready", 0], ["open", READY_MS], ["reveal", opens + 20_000 + GRACE_MS]]);
  }
});

test("in a crowd that makes its teams, whoever chooses is told at once, and the others soon, in a few messages for all of it", async () => {
  const room = new Kept();
  setSystemTime(); // its clock is the real one here
  const game = awake(GameRoom, room);
  await game.create("123456", quiz, "", "", "hall");
  const phones = Array.from({ length: 200 }, (_, i) => {
    let seat: unknown = { role: "player", id: null, host: i === 0, names: { man: `Noah${i}`, woman: `Ruth${i}` } };
    const phone = { heard: [] as any[], deserializeAttachment: () => seat, serializeAttachment: (s: unknown) => void (seat = s), send: (m: string) => void phone.heard.push(JSON.parse(m)), close: () => {} };
    return phone;
  });
  game.seats = new Map(phones.map((p) => [p, p.deserializeAttachment()]));
  const says = (p: (typeof phones)[number], m: unknown) => game.webSocketMessage(p, JSON.stringify(m));
  const last = (p: (typeof phones)[number]) => p.heard.findLast((m) => m.t === "view");
  for (const [i, p] of phones.entries()) await says(p, { t: "join", name: `Ruth${i}` });
  await says(phones[0]!, { t: "limit", players: 4 });
  for (const p of phones) p.heard = [];

  for (let i = 0; i < 200; i += 4) {
    await says(phones[i]!, { t: "create" });
    const { key } = last(phones[i]!).me.own; // told at once
    for (const p of phones.slice(i + 1, i + 4)) {
      await says(p, { t: "enter", key });
      expect(last(p).me.team).toBe(last(phones[i]!).me.team);
    }
  }
  const end = Date.now() + 5000;
  while (last(phones[0]!).teams[0].size < 4 && Date.now() < end) await Bun.sleep(20);
  for (const p of phones) {
    expect(p.heard.length).toBeLessThan(20); // of 200 choices
    const { teams, moreTeams, me } = last(p);
    expect(teams.length + (moreTeams ?? 0)).toBe(50); // whoever leads the game is told of all
    expect(teams.find((team: { n: number }) => team.n === me.team)).toMatchObject({ size: 4 });
  }
});
