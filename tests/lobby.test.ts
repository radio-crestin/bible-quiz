import { afterAll, beforeEach, expect, mock, setSystemTime, test } from "bun:test";
import { type ToClient, type ToServer, type View, isRobot } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";

/** The lobby and the list of lobbies while the site stops and starts, and hours pass: what a running site cannot be asked for. Their storage, clock and sockets are played here. */
mock.module("cloudflare:workers", () => ({ DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } }));
Object.assign(globalThis, { WebSocketRequestResponsePair: class {} });
const { GameRoom } = await import("../src/worker/room");
const { Online } = await import("../src/worker/online");

const t = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [{ type: "question", text: t("One"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] }];
const quiz = { title: t("Quiz"), slides, auto: false };
const START = Date.UTC(2027, 0, 1);

/** A phone's end of its line, with every view it got, and what lets it back in. */
interface Phone { views: View[]; joined: { id: string; token: string } | null; [socket: string]: unknown }
/** What outlives a stop of the site: an object's storage and its alarm. Its sockets do not. */
class Kept {
  kv = new Map<string, unknown>();
  alarm: number | null = null;
  sockets: Phone[] = [];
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
/** Between any two things that happen the room may sleep, and forgets all that it has not kept. */
const wakes = (room: Kept) => (running.delete(room), awake(GameRoom, room));
const says = async (room: Kept, phone: Phone, message: ToServer) => {
  await wakes(room).webSocketMessage(phone, JSON.stringify(message));
  await Promise.all(room.told);
};
/** Time goes on: a room whose alarm is due wakes up, one that has none never does. */
const pass = async (room: Kept, ms: number) => {
  const until = Date.now() + ms;
  while (room.alarm !== null && room.alarm <= until) {
    setSystemTime(Math.max(room.alarm, Date.now()));
    room.alarm = null;
    await wakes(room).alarm();
    await Promise.all(room.told);
  }
  setSystemTime(until);
};
/** A line from somebody's phone into the room. */
const line = (room: Kept, seat: unknown): Phone => {
  const phone: Phone = { views: [], joined: null, deserializeAttachment: () => seat, serializeAttachment: (s: unknown) => void (seat = s), close: () => {},
    send: (sent: string) => {
      const m = JSON.parse(sent) as ToClient;
      if (m.t === "view") phone.views.push(m);
      if (m.t === "joined") phone.joined = m;
    } };
  room.sockets.push(phone);
  return phone;
};
/** Somebody comes and waits in the quiz's lobby. */
const comes = async (name: string) => {
  const code = await env.ONLINE.get().enter("quiz", quiz);
  const room = rooms.get(code)!;
  await says(room, line(room, { role: "player", id: null, host: false, names: { man: name, woman: "Lydia12" } }), { t: "join", name });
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

test("somebody alone gets robots after 50 seconds, and plays with them to the podium", async () => {
  const room = await comes("Noah"), [noah] = room.sockets as [Phone];
  const now = () => noah.views.at(-1)!;
  const robots = () => (now().names ?? []).filter(isRobot);
  expect([now().phase, now().robotsAt]).toEqual(["lobby", START + 50_000]);
  await pass(room, 49_999);
  expect([now().phase, robots().length]).toEqual(["lobby", 0]);
  await pass(room, 1);
  expect([now().phase, now().movesAt]).toEqual(["lobby", START + 55_000]);
  const came = robots();
  expect(came.length).toBeWithin(2, 5);
  for (const robot of came) expect(robot.name).toMatch(/^Robot \d+$/); // nobody takes one for a person
  expect(await waiting()).toEqual([1]); // nor does the list of lobbies count them

  // Nobody can come in as one of them.
  for (const token of ["", "robot"]) {
    const other = line(room, { role: null, id: null, host: false });
    await says(room, other, { t: "hello", role: "player", id: came[0]!.id, token });
    room.sockets.pop();
    expect(other.views.map((v) => v.me)).toEqual([undefined]);
  }

  await pass(room, 5000);
  expect([now().phase, now().players]).toEqual(["ready", 1 + came.length]);
  expect(await waiting()).toEqual([]);
  await pass(room, 4400);
  expect(now().phase).toBe("open");
  expect(JSON.stringify(now())).not.toMatch(/"correct"|"reference"|"top"/);
  await pass(room, 900);
  await says(room, noah, { t: "answer", index: 0, choice: [0] });
  expect(now()).toMatchObject({ phase: "reveal", me: { result: { right: true } } }); // robots keep nobody waiting
  expect(now().top!.map((p) => p.id).sort()).toEqual(came.map((p) => p.id).sort());
  await pass(room, 7000);
  expect(now()).toMatchObject({ phase: "podium", me: { hits: 1 } });
  await pass(room, 11 * 60_000);
  expect(room.kv.size).toBe(0);
});

test("two people get no robots, however late the second one came; one left alone after that long gets them at once", async () => {
  for (const late of [1000, 49_000]) {
    const room = await comes("Ruth");
    await pass(room, late);
    expect(await comes("Boaz")).toBe(room);
    await pass(room, 30_000);
    const [ruth, boaz] = room.sockets as [Phone, Phone];
    expect(ruth.views.at(-1)).toMatchObject({ phase: "ready", players: 2 });
    expect(JSON.stringify([ruth.views, boaz.views])).not.toContain("Robot ");
  }
  const room = await comes("Ruth");
  await pass(room, 40_000);
  await comes("Boaz");
  await pass(room, 20_000);
  const [ruth, boaz] = room.sockets as [Phone, Phone];
  await says(room, boaz, { t: "leave" });
  expect(ruth.views.at(-1)!.names!.filter(isRobot).length).toBeGreaterThan(1);
  expect(ruth.views.at(-1)!.movesAt).toBe(Date.now() + 5000);
});

test("whoever sends the link to a friend gets two minutes for them to come, and keeps their place while in the other app", async () => {
  const room = await comes("Noah"), [noah] = room.sockets as [Phone];
  await pass(room, 45_000);
  await says(room, noah, { t: "invited" });
  expect(noah.views.at(-1)!.robotsAt).toBe(Date.now() + 120_000);
  await pass(room, 60_000); // no robots meanwhile
  expect(noah.views.at(-1)).toMatchObject({ phase: "lobby", movesAt: 0 });

  await wakes(room).webSocketClose(noah); // the phone lets go of this page
  await Promise.all(room.told);
  room.sockets = [];
  await pass(room, 30_000);
  expect(await comes("Ruth")).toBe(room); // by the link, or as anyone else who comes now
  const back = line(room, { role: null, id: null, host: false });
  await says(room, back, { t: "hello", role: "player", id: noah.joined!.id, token: noah.joined!.token });
  expect(back.views.at(-1)).toMatchObject({ phase: "lobby", unnamed: 2, me: { name: "Noah" } });
  await pass(room, 30_000);
  expect(back.views.at(-1)).toMatchObject({ phase: "ready", players: 2 });
});

test("a friend who never comes is not waited for longer than that", async () => {
  const room = await comes("Noah"), [noah] = room.sockets as [Phone];
  await says(room, noah, { t: "invited" });
  await pass(room, 119_999);
  expect(noah.views.at(-1)!.names!.some(isRobot)).toBe(false);
  await pass(room, 1);
  expect(noah.views.at(-1)!.names!.some(isRobot)).toBe(true);
});
