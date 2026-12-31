import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import { type ToClient, type ToServer, type View, isRobot } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";

/** The lobby and the list of lobbies while the site stops and starts, and hours pass: what a running site cannot be asked for. Their storage, clock and sockets are played here. */
const { GameRoom } = await import("../src/worker/room");
const { ALONE_RIGHT_MS, GRACE_MS, LEAD_MS, READY_MS } = await import("../src/worker/game");
const { Online } = await import("../src/worker/online");
const { secretHash } = await import("../src/worker/hashes");

const t = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [{ type: "question", text: t("One"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] }];
const quiz = { title: t("Quiz"), slides, auto: true };
const START = Date.UTC(2027, 0, 1);

/** A phone's end of its line, with every view it got, and what lets it back in. */
interface Phone { views: View[]; joined: { id: string; token: string } | null; [socket: string]: unknown }
/** What outlives a stop of the site: an object's storage and its alarm. Its sockets do not. */
class Kept {
  kv = new Map<string, unknown>();
  alarm: number | null = null;
  sockets: any[] = [];
  told: Promise<unknown>[] = [];
  ctx = {
    storage: {
      kv: {
        get: (k: string) => structuredClone(this.kv.get(k)), put: (k: string, v: unknown) => void this.kv.set(k, structuredClone(v)), delete: (k: string) => this.kv.delete(k),
        putLater: (k: string, v: () => unknown) => void this.kv.set(k, structuredClone(v())),
        list: ({ prefix }: { prefix: string }) => structuredClone([...this.kv].filter(([k]) => k.startsWith(prefix))),
      },
      setAlarm: async (at: number) => void (this.alarm = at), deleteAlarm: async () => void (this.alarm = null), deleteAll: async () => this.kv.clear(),
    },
    getWebSockets: () => this.sockets, setWebSocketAutoResponse: () => {}, waitUntil: (p: Promise<unknown>) => void this.told.push(p), crowded: () => false, late: 0,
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
  let last = 0, same = 0;
  while (room.alarm !== null && room.alarm <= until) {
    setSystemTime(Math.max(room.alarm, Date.now()));
    same = Date.now() - last > 1 ? 0 : same + 1;
    if (same > 3) throw new Error("the room wakes itself without end");
    last = Date.now();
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
  await says(room, line(room, { role: "player", id: null, host: false }), { t: "join", name });
  return room;
};
/** Their phone lets go of the page: they may be in another app, or gone. */
const drops = async (room: Kept, phone: Phone) => {
  await wakes(room).webSocketClose(phone);
  room.sockets.splice(room.sockets.indexOf(phone), 1);
  await Promise.all(room.told);
};
/** And opens it again. */
const returns = async (room: Kept, { joined }: Phone) => {
  const phone = line(room, { role: null, id: null, host: false });
  await says(room, phone, { t: "hello", role: "player", id: joined!.id, token: joined!.token });
  return phone;
};
const waiting = async () => (await site.list()).map((l: { waiting: number }) => l.waiting);

const clean = () => {
  setSystemTime(START);
  [rooms, meeting, running] = [new Map(), new Kept(), new Map()];
};
beforeEach(clean);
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
  await pass(room, 7000);
  expect(now()).toMatchObject({ phase: "podium", me: { hits: 1 } });
  expect(now().top!.map((p) => p.id).sort()).toEqual(came.map((p) => p.id).sort());
  await pass(room, 71 * 60_000); // its players may report a question for an hour more
  expect(room.kv.size).toBe(0);
});

test("whoever does not wait for them plays alone: no robot comes later, and the room rests in between", async () => {
  for (const leaves of [false, true]) {
    const room = await comes("Noah"), [noah] = room.sockets as [Phone];
    await pass(room, 5000);
    if (leaves) await comes("Boaz"), await drops(room, room.sockets[1]!);
    await says(room, noah, { t: "ready" });
    await pass(room, 200_000);
    expect(noah.views.at(-1)!.phase).toBe("podium");
    expect(JSON.stringify(noah.views)).not.toContain("Robot ");
    await pass(room, 71 * 60_000);
    expect(room.kv.size).toBe(0);
    clean();
  }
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
  await says(room, noah, { t: "invited", sent: true });
  expect(noah.views.at(-1)).toMatchObject({ robotsAt: Date.now() + 120_000, me: { invited: true } });
  await says(room, noah, { t: "invited", sent: false }); // closed the phone's window without sending
  expect(noah.views.at(-1)).toMatchObject({ robotsAt: START + 50_000, me: { invited: false } });
  await says(room, noah, { t: "invited", sent: true });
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
  await says(room, noah, { t: "invited", sent: true });
  await pass(room, 119_999);
  expect(noah.views.at(-1)!.names!.some(isRobot)).toBe(false);
  await pass(room, 1);
  expect(noah.views.at(-1)!.names!.some(isRobot)).toBe(true);
});

test("robots stay out while the other person drops for a moment, and come once that one is gone", async () => {
  for (const back of [true, false]) {
    const room = await comes("Ruth"), [ruth] = room.sockets as [Phone];
    await pass(room, 35_000);
    await comes("Boaz");
    const boaz = room.sockets[1]!;
    await pass(room, 20_000); // Ruth has been waiting for longer than 50 seconds
    await drops(room, boaz);
    expect(ruth.views.at(-1)).toMatchObject({ expected: true, movesAt: 0, robotsAt: Date.now() + 10_000 });
    await pass(room, 9999);
    expect(JSON.stringify(ruth.views)).not.toContain("Robot ");
    if (back) await returns(room, boaz);
    await pass(room, 1);
    expect(ruth.views.at(-1)!.names!.some(isRobot)).toBe(!back);
    if (back) expect(ruth.views.at(-1)).toMatchObject({ expected: false, robotsAt: 0, movesAt: Date.now() + 29_999 });
    clean();
  }
});

test("somebody who is gone for good is on the way no longer than their place is kept", async () => {
  const room = await comes("Ruth"), [ruth] = room.sockets as [Phone];
  await pass(room, 5000);
  await comes("Boaz");
  await pass(room, 1000);
  await drops(room, room.sockets[1]!);
  const now = () => ruth.views.at(-1)!;
  expect([now().expected, now().robotsAt]).toEqual([true, START + 50_000]);
  await pass(room, 10_000);
  expect(now().expected).toBe(true);
  await pass(room, 1);
  expect([now().expected, now().robotsAt]).toEqual([false, START + 50_000]);
  await pass(room, 34_000);
  expect(now().names!.some(isRobot)).toBe(true);
});

test("robots stay out while somebody chooses a name, unless they never do", async () => {
  for (const does of ["join", "leave", "nothing"] as const) {
    const room = await comes("Ruth"), [ruth] = room.sockets as [Phone];
    await pass(room, 34_000);
    const boaz = line(room, { role: null, id: null, host: false });
    await says(room, boaz, { t: "hello", role: "player" });
    expect(ruth.views.at(-1)).toMatchObject({ expected: true, robotsAt: START + 79_000 });
    await pass(room, 22_000);
    expect(JSON.stringify(ruth.views)).not.toContain("Robot ");
    if (does === "join") {
      await says(room, boaz, { t: "join", name: "Boaz" });
      await pass(room, 30_000);
      expect(boaz.views.at(-1)).toMatchObject({ phase: "ready", players: 2 });
    }
    if (does === "leave") await drops(room, boaz);
    if (does === "nothing") await pass(room, 23_000);
    expect(JSON.stringify(ruth.views).includes("Robot ")).toBe(does !== "join");
    clean();
  }
});

test("a friend who opens the link while the one who sent it is still in the other app waits for them, not for robots", async () => {
  const room = await comes("Noah"), [noah] = room.sockets as [Phone];
  await pass(room, 10_000);
  await says(room, noah, { t: "invited", sent: true });
  await drops(room, noah);
  await pass(room, 17_000);
  await comes("Ruth");
  const [ruth] = room.sockets as [Phone];
  expect(ruth.views.at(-1)).toMatchObject({ expected: true, robotsAt: START + 130_000 });
  await pass(room, 68_000);
  const back = await returns(room, noah);
  expect(back.views.at(-1)).toMatchObject({ phase: "lobby", expected: false, unnamed: 2, movesAt: Date.now() + 30_000 });
  await pass(room, 30_000);
  expect(ruth.views.at(-1)).toMatchObject({ phase: "ready", players: 2 });
});

test("a question opens and closes at its own moments, also when the site stops in the middle of it or someone comes back", async () => {
  for (const between of ["nothing", "the site stops", "someone comes back"]) {
    const room = one(rooms, between);
    const views: any[] = [];
    let seat: unknown = { role: "host", id: null, host: true };
    const host = { deserializeAttachment: () => seat, serializeAttachment: (s: unknown) => void (seat = s), send: (m: string) => void views.push(JSON.parse(m)), close: () => {} };
    room.sockets.push(host);
    await awake(GameRoom, room).create("123456", { ...quiz, auto: false }, "", "");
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

test("whoever opened a game to play alone is the only one in it, finds it again as they left it, and it waits for them", async () => {
  const room = one(rooms, "alone"), token = "the-one-who-opened-it";
  await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides] }, secretHash(token), "", "alone");
  const opens = async (hello: object) => {
    const phone = line(room, { role: null, id: null, host: false });
    await says(room, phone, { t: "hello", role: "player", ...hello });
    return phone;
  };
  const stranger = await opens({ host: "somebody-else" });
  expect([stranger.views.length, stranger.joined]).toEqual([0, null]);

  const first = await opens({ host: token });
  const now = (phone: Phone) => phone.views.at(-1)!;
  expect(now(first)).toMatchObject({ phase: "ready", way: "alone", players: 1, me: { name: "", leads: true } });
  await pass(room, 6000);
  await says(room, first, { t: "next", phase: "open", index: 0 }); // no way to see the answer early and go on
  expect(now(first).phase).toBe("open");
  await says(room, first, { t: "answer", index: 0, choice: [0] });
  expect(now(first)).toMatchObject({ phase: "reveal", movesAt: Date.now() + ALONE_RIGHT_MS, me: { result: { right: true } } });
  const { score } = now(first).me!;

  // Its page closes for hours, or is opened again by a browser that only knows that it opened the game.
  await drops(room, first);
  await pass(room, 23 * 3_600_000);
  const back = await returns(room, first);
  expect(now(back)).toMatchObject({ phase: "reveal", index: 0, me: { score } });
  const again = await opens({ host: token });
  expect(again.joined!.id).toBe(first.joined!.id);
  expect(now(again)).toMatchObject({ phase: "reveal", index: 0, players: 1, me: { score } });
  await says(room, again, { t: "next", phase: "reveal", index: 0 });
  expect(now(again)).toMatchObject({ phase: "ready", index: 1 });
  // In the middle of a question it waits as well, with the time that was left; when the site stopped without a word, with all of it.
  await pass(room, 10_000);
  expect(now(again).phase).toBe("open");
  const left = now(again).closesAt - Date.now();
  await drops(room, again);
  await pass(room, 3_600_000);
  const third = await returns(room, again);
  expect(now(third)).toMatchObject({ phase: "open", index: 1, closesAt: Date.now() + left });
  await pass(room, 1000);
  room.sockets = [];
  await pass(room, 3_600_000);
  const last = await returns(room, again);
  expect(now(last)).toMatchObject({ phase: "open", index: 1, since: Date.now(), me: { score } });
  await pass(room, 26_000);
  expect(now(last)).toMatchObject({ phase: "reveal", me: { result: { answered: false } } });
  await pass(room, 10_000);
  expect(now(last)).toMatchObject({ phase: "podium", me: { score } }); // by itself, also after the last question
  await says(room, last, { t: "next", phase: "reveal", index: 1 });
  expect(now(last)).toMatchObject({ phase: "podium", me: { score, hits: 1 } });
  await says(room, last, { t: "again" });
  expect(now(last)).toMatchObject({ phase: "ready", index: 0, me: { score: 0 } });
  await pass(room, 25 * 3_600_000);
  expect(room.kv.size).toBe(0);
});

test("in a crowd that makes its teams, whoever chooses is told at once, and the others soon, in a few messages for all of it", async () => {
  const room = new Kept();
  setSystemTime(); // its clock is the real one here
  const game = awake(GameRoom, room);
  await game.create("123456", quiz, "", "", "hall");
  const phones = Array.from({ length: 200 }, (_, i) => {
    let seat: unknown = { role: "player", id: null, host: i === 0 };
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

test("whoever opened a game goes from playing to hosting and back; nobody else can, and their own pages tell no answer early", async () => {
  const room = one(rooms, "led"), token = "the-one-who-opened-it";
  await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides] }, secretHash(token), "", "friends");
  const opens = async (hello: object) => {
    const phone = line(room, { role: null, id: null, host: false });
    await says(room, phone, { t: "hello", role: "player", ...hello } as ToServer);
    return phone;
  };
  const comesIn = async (name: string, hello = {}) => {
    const phone = line(room, { role: "player", id: null, host: false, ...hello });
    await says(room, phone, { t: "join", name });
    return phone;
  };
  const now = (phone: Phone) => phone.views.at(-1)!;
  const dan = await comesIn("Dan");
  const opener = await opens({ host: token });
  await says(room, dan, { t: "lead", plays: false });
  expect(now(dan).way).toBe("friends");

  // Before they took a name: they just host it, from the host's page.
  await says(room, opener, { t: "lead", plays: false });
  expect(now(opener).way).toBe("hall");
  const host = await opens({ role: "host", token });
  expect(now(host)).toMatchObject({ way: "hall", next: "start", screens: 0, players: 1 });
  expect(now(dan).me!.leads).toBe(false);

  // And back. The host's page still leads it, and is told no answer before a big screen is.
  await says(room, host, { t: "lead", plays: true });
  expect(now(host)).toMatchObject({ way: "friends", role: "host", next: "start" });
  const ana = await comesIn("Ana", { host: true });
  expect(now(ana).me!.leads).toBe(true);

  // Big screens: the opener's own can start the game, one from the link cannot, and neither can press further.
  const [own, linked] = [await opens({ role: "screen", token }), await opens({ role: "screen" })];
  expect([now(own).next, now(linked).next, now(ana).screens]).toEqual(["start", null, 2]);
  await says(room, linked, { t: "next", phase: "lobby", index: -1 });
  expect(now(ana).phase).toBe("lobby");
  await says(room, own, { t: "next", phase: "lobby", index: -1 });
  expect([ana, dan, own, linked, host].map((p) => [now(p).phase, now(p).next])).toEqual([["ready", null], ["ready", null], ["ready", null], ["ready", null], ["ready", null]]);
  await says(room, host, { t: "lead", plays: false }); // too late
  expect(now(host).way).toBe("friends");
  await pass(room, READY_MS + 1000);
  for (const p of [ana, dan, own, linked, host]) expect(JSON.stringify(p.views)).not.toMatch(/"correct"|"reference"/);
  await says(room, own, { t: "next", phase: "open", index: 0 });
  expect(now(own).phase).toBe("open");

  // The screens go away in the middle of the game, and it goes on without them.
  for (const screen of [own, linked, host]) await drops(room, screen);
  for (const p of [ana, dan]) await says(room, p, { t: "answer", index: 0, choice: [0] });
  expect(now(ana)).toMatchObject({ phase: "reveal", screens: 0, boardNext: false });
  await pass(room, 60_000);
  expect(now(ana)).toMatchObject({ phase: "podium", me: { hits: 1 } });
});

test("no big screen shows a game online or alone: it would show who did not agree to be shown", async () => {
  const online = await comes("Noah"), alone = one(rooms, "mine"), token = "the-one-who-opened-it";
  await awake(GameRoom, alone).create("123456", quiz, secretHash(token), "", "alone");
  for (const [room, key] of [[online, undefined], [alone, undefined], [alone, token]] as const) for (const role of ["screen", "host"] as const) {
    const wall = line(room, { role: null, id: null, host: false });
    await says(room, wall, { t: "hello", role, token: key });
    expect(wall.views).toEqual([]);
  }
});

test("a room that stays awake knows at once when a big screen comes and when it goes", async () => {
  const room = one(rooms, "awake"), game = awake(GameRoom, room);
  await game.create("123456", quiz, "", "", "friends");
  const opens = async (seat: object, first: ToServer) => {
    const phone = line(room, null);
    game.seats.set(phone, { id: null, host: false, ...seat });
    await game.webSocketMessage(phone, JSON.stringify(first));
    return phone;
  };
  const ana = await opens({ role: "player" }, { t: "join", name: "Ana1" });
  const screens = () => ana.views.at(-1)!.screens;
  const walls = [await opens({ role: null }, { t: "hello", role: "screen" }), await opens({ role: null }, { t: "hello", role: "screen" })];
  expect(screens()).toBe(2);
  for (const [i, wall] of walls.entries()) {
    await game.webSocketClose(wall);
    expect(screens()).toBe(1 - i);
  }
});

test("among friends whoever opened the game pauses it to read, nobody else; once they are gone, whoever is left can go on", async () => {
  const room = one(rooms, "paused"), token = "the-one-who-opened-it";
  await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides] }, secretHash(token), "", "friends");
  const comesIn = async (name: string, host = false) => {
    const phone = line(room, { role: "player", id: null, host });
    await says(room, phone, { t: "join", name });
    return phone;
  };
  const now = (phone: Phone) => phone.views.at(-1)!;
  const [ana, dan] = [await comesIn("Ana", true), await comesIn("Dan")];
  await says(room, ana, { t: "next", phase: "lobby", index: -1 });
  await pass(room, READY_MS + 1000);
  for (const p of [ana, dan]) await says(room, p, { t: "answer", index: 0, choice: [0] });
  expect([ana, dan].map((p) => [now(p).phase, now(p).held, now(p).me!.leads])).toEqual([["reveal", false, true], ["reveal", false, false]]);
  const due = now(dan).movesAt;
  await says(room, dan, { t: "auto", on: false });
  expect([now(dan).held, now(dan).movesAt]).toEqual([false, due]);
  await says(room, ana, { t: "auto", on: false });
  await pass(room, 600_000);
  await says(room, dan, { t: "auto", on: true });
  expect([ana, dan].map((p) => [now(p).phase, now(p).held, now(p).movesAt])).toEqual([["reveal", true, 0], ["reveal", true, 0]]);
  await drops(room, ana);
  expect(now(dan).me!.leads).toBe(true);
  await says(room, dan, { t: "auto", on: true });
  await pass(room, 5000);
  expect(now(dan)).toMatchObject({ index: 1, held: false });
});

test("among friends whoever leads takes each step where the game doesn't move on by itself; when they look away or are gone for a while, the first player who is there may too, until they are back", async () => {
  const token = "the-one-who-opened-it", away = 20_000;
  const now = (phone: Phone) => phone.views.at(-1)!;
  for (const how of ["looks away", "is gone", "is gone, with their big screen still on"] as const) {
    const room = one(rooms, `steps-${how}`);
    await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides] }, secretHash(token), "", "friends");
    const comesIn = async (name: string, host = false) => {
      const phone = line(room, { role: "player", id: null, host });
      await says(room, phone, { t: "join", name });
      return phone;
    };
    const [ana, dan, eva] = [await comesIn("Ana", true), await comesIn("Dan"), await comesIn("Eva")], presses = (phone: Phone) => says(room, phone, { t: "next", phase: now(phone).phase, index: now(phone).index });
    const laptop = line(room, { role: null, id: null, host: false });
    await says(room, laptop, { t: "hello", role: "host", token });
    if (how.endsWith("on")) await says(room, line(room, { role: null, id: null, host: false }), { t: "hello", role: "screen", token });
    expect([ana, dan].map((p) => now(p).auto)).toEqual([true, undefined]); // only whoever leads has the switch
    await says(room, dan, { t: "auto", on: false });
    expect(now(ana).auto).toBe(true);
    await says(room, ana, { t: "auto", on: false });
    expect(now(ana).auto).toBe(false);
    await presses(ana);
    await pass(room, READY_MS + 1000);
    expect([now(ana).phase, now(ana).next]).toEqual(["open", null]); // a question ends by its own clock, or once all have answered
    expect(now(ana).closesAt).toBeGreaterThan(now(ana).opensAt);
    for (const p of [ana, dan, eva]) await says(room, p, { t: "answer", index: 0, choice: [0] });
    await pass(room, 600_000);
    for (const p of [dan, eva]) await presses(p);
    expect([ana, dan].map((p) => [now(p).phase, now(p).index, now(p).next])).toEqual([["reveal", 0, "board"], ["reveal", 0, null]]);
    await says(room, eva, { t: "away", on: true });
    if (how === "looks away") await says(room, ana, { t: "away", on: true });
    else await drops(room, ana);
    await pass(room, away + 1000);
    expect([how, now(dan).me!.leads]).toEqual([how, false]); // they still lead it from another device of theirs
    await drops(room, laptop);
    await pass(room, away - 1000);
    await presses(dan);
    expect([how, now(dan).me!.leads, now(dan).phase]).toEqual([how, false, "reveal"]);
    await pass(room, 2000);
    expect([how, now(dan).me!.leads, now(eva).me!.leads]).toEqual([how, true, false]);
    await presses(eva);
    expect(now(dan)).toMatchObject({ phase: "reveal", index: 0 });
    const back = how === "looks away" ? ana : line(room, { role: null, id: null, host: false });
    await says(room, back, back === ana ? { t: "away", on: false } : { t: "hello", role: "player", id: ana.joined!.id, token: ana.joined!.token, host: token });
    expect([how, now(dan).me!.leads]).toEqual([how, false]);
    await presses(dan);
    expect(now(dan)).toMatchObject({ phase: "reveal", index: 0 });
    await presses(back);
    expect(now(dan)).toMatchObject({ phase: "board", index: 0 });
    await pass(room, 600_000);
    await presses(back);
    expect(now(dan)).toMatchObject({ phase: "ready", index: 1 });
  }
});

test("whoever opened the game says at any time whether all are in one room, and has its players at hand to the end; nobody else does", async () => {
  const room = one(rooms, "places"), token = "the-one-who-opened-it";
  await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides] }, secretHash(token), "", "friends", true);
  const comesIn = async (name: string, host = false) => {
    const phone = line(room, { role: "player", id: null, host });
    await says(room, phone, { t: "join", name });
    return phone;
  };
  const [ana, dan] = [await comesIn("Ana", true), await comesIn("Dan")], now = (phone: Phone) => phone.views.at(-1)!;
  expect([now(ana).sounds, now(dan).sounds]).toEqual([true, true]);
  await says(room, ana, { t: "next", phase: "lobby", index: -1 });
  expect([now(ana).phase, now(ana).names?.map((p) => p.name), now(dan).names]).toEqual(["ready", ["Ana", "Dan"], undefined]);
  await says(room, dan, { t: "room", apart: false });
  await says(room, ana, { t: "room", apart: "no" as never });
  expect(now(dan).sounds).toBe(true);
  await says(room, ana, { t: "room", apart: false }); // in the middle of the game: somebody turned on a TV
  expect([now(ana).sounds, now(dan).sounds, now(dan).phase]).toEqual([true, undefined, "ready"]); // only whoever opened it
  await says(room, dan, { t: "mute", on: false });
  await says(room, ana, { t: "mute", on: "no" as never });
  expect(now(dan).sounds).toBeUndefined();
  await says(room, ana, { t: "mute", on: false });
  expect([now(ana).sounds, now(dan).sounds, now(dan).phase]).toEqual([true, true, "ready"]);
  await says(room, ana, { t: "mute", on: true });
  const tv = line(room, { role: null, id: null, host: false });
  await says(room, tv, { t: "hello", role: "screen" });
  expect([now(ana).sounds, now(ana).screens, now(dan).sounds]).toEqual([undefined, 1, undefined]); // the TV sounds in their place
  await says(room, dan, { t: "hear", on: true });
  expect([now(ana).sounds, now(dan).sounds]).toEqual([undefined, undefined]);
  await says(room, ana, { t: "hear", on: true }); // it may have no sound, or be anybody's
  expect([now(ana).sounds, now(dan).sounds]).toEqual([true, undefined]);
  await says(room, ana, { t: "hear", on: false });
  await drops(room, tv);
  expect([now(ana).sounds, now(ana).screens]).toEqual([true, 0]);
  await says(room, dan, { t: "kick", id: ana.joined!.id });
  await says(room, ana, { t: "kick", id: dan.joined!.id });
  expect(now(ana)).toMatchObject({ players: 1, names: [{ name: "Ana" }] });
});
