import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import { CLOSED, ROBOT, type ToClient, type ToServer, type View, isRobot } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";

/** The lobby and the list of lobbies while the site stops and starts, and hours pass: what a running site cannot be asked for. Their storage, clock and sockets are played here. */
const { GameRoom } = await import("../src/worker/room");
const { ALONE_RIGHT_MS, GRACE_MS, LEAD_MS, READY_MS } = await import("../src/worker/game");
const { Online, newRoom } = await import("../src/worker/online");
const { accountKey, ratingFor, secretHash } = await import("../src/worker/hashes");

const t = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [{ type: "question", text: t("One"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] }];
const quiz = { title: t("Quiz"), slides, auto: true };
const long = { ...quiz, slides: Array<Slide>(12).fill(slides[0]!) };
const START = Date.UTC(2027, 0, 1), HOUR = 3_600_000;
const hasRobots = (views: View[]) => JSON.stringify(views).includes(`"id":"${ROBOT}`);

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
/** A database with nothing in it, whatever is asked: a battle then has only its quiz's own questions. */
const empty: any = new Proxy(() => empty, { get: (_, name) => (name === "then" ? (done: (rows: unknown[]) => void) => done([]) : empty), apply: () => empty });
const env = {
  DB: empty,
  BETTER_AUTH_SECRET: "a secret of these tests",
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
/** Somebody comes and waits in the quiz's lobby, or in that for a country's map. */
const comes = async (name: string, { battle, shown }: { battle?: "RO" | "PT"; shown?: boolean } = {}) => {
  const code = await env.ONLINE.get().enter("quiz", battle ? long : quiz, "http://here", battle);
  await Promise.all(rooms.get(code)!.told); // what was brought for a battle is in, before the room sleeps
  const room = rooms.get(code)!;
  await says(room, line(room, { role: "player", id: null, host: false }), { t: "join", name, shown });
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

test("somebody alone gets robots five seconds before their minute is over, and plays with them to the podium", async () => {
  const room = await comes("Noah"), [noah] = room.sockets as [Phone];
  const now = () => noah.views.at(-1)!;
  const robots = () => (now().names ?? []).filter(isRobot);
  expect([now().phase, now().movesAt]).toEqual(["lobby", START + 60_000]);
  await pass(room, 54_999);
  expect([now().phase, robots().length]).toEqual(["lobby", 0]);
  expect(JSON.stringify(noah.views)).not.toMatch(/robot/i); // nobody is told that some are on their way
  await pass(room, 1);
  expect([now().phase, now().movesAt]).toEqual(["lobby", START + 60_000]);
  const came = robots();
  expect(came.length).toBeWithin(2, 5);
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
  expect([...room.kv.keys()]).toEqual(["ended"]);
});

test("whoever does not wait for them plays alone: no robot comes later, and the room rests in between", async () => {
  for (const leaves of [false, true]) {
    const room = await comes("Noah"), [noah] = room.sockets as [Phone];
    await pass(room, 5000);
    if (leaves) await comes("Boaz"), await drops(room, room.sockets[1]!);
    await says(room, noah, { t: "ready" });
    await pass(room, 200_000);
    expect(noah.views.at(-1)!.phase).toBe("podium");
    expect(hasRobots(noah.views)).toBe(false);
    await pass(room, 71 * 60_000);
    expect([...room.kv.keys()]).toEqual(["ended"]);
    clean();
  }
});

test("two people start together when the first one's minute is over, without robots, however late the second one came", async () => {
  for (const late of [1000, 49_000, 57_000, 59_999]) {
    const room = await comes("Ruth");
    await pass(room, late);
    expect(await comes("Boaz")).toBe(room);
    const [ruth, boaz] = room.sockets as [Phone, Phone];
    expect([hasRobots(ruth.views), hasRobots(ruth.views.slice(-1)), hasRobots(boaz.views.slice(-1))]).toEqual([late > 55_000, false, false]); // those that had come go again
    await pass(room, 59_999 - late);
    expect(ruth.views.at(-1)).toMatchObject({ phase: "lobby", movesAt: START + 60_000 });
    await pass(room, 1);
    expect(ruth.views.at(-1)).toMatchObject({ phase: "ready", players: 2 });
    clean();
  }
});

test("whoever is left alone in the last seconds gets robots at once; who came later, and is left, has a minute of their own", async () => {
  for (const leaves of [1, 0]) {
    const room = await comes("Ruth");
    await pass(room, 40_000);
    await comes("Boaz");
    await pass(room, 17_000);
    const phones = [...room.sockets] as [Phone, Phone];
    await says(room, phones[leaves]!, { t: "leave" });
    const now = phones[1 - leaves]!.views.at(-1)!;
    expect([now.names!.filter(isRobot).length > 1, now.movesAt]).toEqual(leaves ? [true, Date.now() + 5000] : [false, START + 100_000]);
    clean();
  }
});

/** What the game did to everybody's rating, by their names. */
const rated = (room: Kept) => {
  const { rated = {} } = room.kv.get("state") as { rated?: Record<string, [number, number]> }, players = room.kv.get("players") as { id: string; name: string }[];
  return Object.fromEntries(Object.entries(rated).map(([id, [from, to]]) => [players.find((p) => p.id === id)!.name, to - from]));
};
test("whoever is losing loses also when they leave: the others play on, and with robots alone it is over", async () => {
  const code = await env.ONLINE.get().enter("quiz", { ...quiz, slides: Array<Slide>(2).fill(slides[0]!) }, "http://here"), room = rooms.get(code)!;
  for (const name of ["Ruth", "Boaz"]) await says(room, line(room, { role: "player", id: null, host: false }), { t: "join", name, shown: true });
  const [ruth, boaz] = room.sockets as [Phone, Phone];
  await pass(room, 65_000);
  await says(room, ruth, { t: "answer", index: 0, choice: [0] });
  await says(room, boaz, { t: "answer", index: 0, choice: [1] });
  await says(room, boaz, { t: "leave" }); // not by the page's own way, which says "gone"
  await pass(room, 120_000);
  expect(ruth.views.at(-1)).toMatchObject({ phase: "podium", me: { rating: { from: 1000 } } });
  expect([rated(room).Ruth! > 0, rated(room).Boaz! < 0]).toEqual([true, true]);
  clean();
  const alone = await comes("Noah", { battle: "RO" }), [noah] = alone.sockets as [Phone];
  await pass(alone, 65_000);
  while (noah.views.at(-1)!.phase !== "open") await pass(alone, 1000);
  await pass(alone, 1000); // the answers come a moment after the word that they do
  await says(alone, noah, { t: "answer", index: 0, choice: [1] });
  await drops(alone, noah);
  await pass(alone, 10 * 60_000);
  expect([(alone.kv.get("state") as { phase: string }).phase, rated(alone).Noah! < 0]).toEqual(["podium", true]);
});

test("whoever plays for an account's place on the leaderboard plays for that account's rating, whatever other one they show", async () => {
  const room = await comes("Noah"), code = [...rooms.keys()][0]!, key = (who: string, what: string) => accountKey(env.BETTER_AUTH_SECRET, who, what);
  for (const [name, points, rating] of [["Ruth", "ana", "dan"], ["Boaz", undefined, "eva"], ["Eva", "ion", undefined]] as const)
    await says(room, line(room, { role: "player", id: null, host: false }), { t: "join", name, key: points && key(points, "quiz"), rated: rating && key(rating, ratingFor(code)) });
  expect((room.kv.get("players") as { account?: string; rated?: string }[]).map((p) => [p.account, p.rated])).toEqual([[undefined, undefined], ["ana", "ana"], [undefined, "eva"], ["ion", "ion"]]);
});

test("a rating moves however the game comes to its end: also by the last one who saw a video through, and where the site stopped in the middle of it", async () => {
  const id = "1".repeat(32), film: Slide = { type: "video", text: t(""), media: { id, kind: "video" } }, files = { [id]: { kind: "video" as const, large: "/l", small: "/s", poster: "/p", width: 1280, height: 720, seconds: 30, sound: true } };
  for (const stops of [false, true]) {
    const code = await env.ONLINE.get().enter("quiz", { ...quiz, slides: [slides[0]!, film], files }, "http://here"), room = rooms.get(code)!;
    for (const name of ["Ruth", "Boaz"]) await says(room, line(room, { role: "player", id: null, host: false }), { t: "join", name, shown: true });
    const phones = room.sockets as [Phone, Phone];
    await pass(room, 65_000);
    for (const [i, phone] of phones.entries()) await says(room, phone, { t: "answer", index: 0, choice: [i] });
    for (let n = 0; n < 60 && phones[0].views.at(-1)!.phase !== "watch"; n++) await pass(room, 500);
    expect(phones[0].views.at(-1)!.phase).toBe("watch");
    for (const phone of phones) await says(room, phone, { t: "watched", index: 1 });
    if (stops) {
      room.kv.set("state", { ...(room.kv.get("state") as object), rated: undefined }); // as it was kept a moment before
      wakes(room);
      for (let n = 0; n < 3; n++) await Promise.all(room.told);
    }
    expect([(room.kv.get("state") as { phase: string }).phase, rated(room).Ruth! > 0, rated(room).Boaz! < 0]).toEqual(["podium", true, true]);
    clean();
  }
});

test("a lobby that is gone keeps nobody waiting, and nobody comes into a room that has become something else", async () => {
  // As the versions before kept them, by the quiz: nobody clears those away any more.
  meeting.kv.set("lobby:quiz", { code: "123456", quizId: "quiz", title: quiz.title, waiting: 2, startsAt: START + 9000 });
  expect(await waiting()).toEqual([]);
  expect([...meeting.kv.keys()]).toEqual([]);
  // Its last word was lost, and so it seems to wait for ever.
  const room = await comes("Noah"), [key, lobby] = [...meeting.kv][0]! as [string, { code: string }];
  await pass(room, 70_000);
  expect(meeting.kv.size).toBe(0);
  meeting.kv.set(key, { ...lobby, waiting: 1, startsAt: START + 60_000 });
  expect([await waiting(), await comes("Ruth") === room]).toEqual([[1], false]); // that room takes nobody, and is no lobby from then on
  expect(meeting.kv.has(key)).toBe(false);
  meeting.kv.set(key, { ...lobby, waiting: 1, startsAt: START + 60_000 });
  setSystemTime(START + 120_000);
  expect(await waiting()).toEqual([1]); // Ruth's
  // The same number is a game among friends now.
  const friends = new Kept();
  rooms.set("111111", friends);
  await awake(GameRoom, friends).create("111111", quiz, "", "http://here", "friends");
  expect([await awake(GameRoom, friends).takes({ ...quiz, title: t("Another") }), await awake(GameRoom, friends).takes()]).toEqual([false, false]);
  expect((friends.kv.get("state") as { title: unknown }).title).toEqual(quiz.title);
  // One that doesn't answer is passed over, and may be there again.
  clean();
  const first = await comes("Noah"), real = GameRoom.prototype.takes;
  GameRoom.prototype.takes = async () => { throw new Error("on purpose"); };
  const second = await comes("Ruth").finally(() => void (GameRoom.prototype.takes = real));
  expect([second === first, await waiting()]).toEqual([false, [1, 1]]);
});

test("a rematch keeps the questions that were drawn for it, also where the second one asks before the first one came", async () => {
  const room = await comes("Noah"), code = [...rooms.keys()][0]!;
  await pass(room, 200_000);
  expect(await env.ONLINE.get().again(code)).toBeNull(); // nobody brought its questions yet
  const next = await env.ONLINE.get().again(code, { quiz: { ...quiz, quizId: "quiz" }, at: "http://here" }), its = rooms.get(next)!;
  const drawn = [{ ...slides[0]!, text: t("Another one") }];
  running.delete(its);
  its.kv.set("slides", drawn);
  for (const brought of [undefined, { quiz: { ...quiz, quizId: "quiz" }, at: "http://here" }]) expect(await env.ONLINE.get().again(code, brought)).toBe(next); // also whoever asked at the same moment, and brought others
  expect(its.kv.get("slides")).toEqual(drawn);
});

test("a phone that lets go of the page for a moment keeps its place, and so does one that was locked", async () => {
  for (const [locked, gone] of [[false, 9000], [true, 40_000]] as const) {
    const room = await comes("Noah"), [noah] = room.sockets as [Phone];
    await pass(room, 10_000);
    if (locked) await says(room, noah, { t: "away", on: true });
    await drops(room, noah);
    await comes("Ruth");
    const [ruth] = room.sockets as [Phone];
    await pass(room, gone);
    const back = await returns(room, noah);
    expect(back.views.at(-1)).toMatchObject({ phase: "lobby", unnamed: 2, me: { name: "Noah" }, movesAt: START + 60_000 }); // his minute goes on
    await pass(room, 50_000 - gone);
    expect([ruth, back].map((p) => [p.views.at(-1)!.phase, p.views.at(-1)!.players, hasRobots(p.views)])).toEqual([["ready", 2, false], ["ready", 2, false]]);
    clean();
  }
});

test("each map has a lobby of its own, and two robots come to whoever is alone there", async () => {
  const [ro, pt, points] = [await comes("Noah", { battle: "RO" }), await comes("Ruth", { battle: "PT" }), await comes("Boaz")];
  expect(new Set([ro, pt, points]).size).toBe(3);
  expect((await site.list()).map((l: { battle?: string; quizId: string }) => [l.quizId, l.battle]).sort()).toEqual([["quiz", "PT"], ["quiz", "RO"], ["quiz", undefined]].sort());
  expect(await comes("Eva", { battle: "PT" })).toBe(pt);
  const [noah] = ro.sockets as [Phone];
  await pass(ro, 60_000);
  const { battle, teams, phase } = noah.views.at(-1)!;
  expect([phase, battle!.country, teams!.length]).toEqual(["map", "RO", 3]);
  expect((await site.list()).length).toBe(2);
});

test("on a map too, nobody is told the name of whoever did not agree to be seen", async () => {
  const room = await comes("Hidden Hanna", { battle: "RO" });
  await comes("Ruth", { battle: "RO", shown: true });
  await comes("Boaz", { battle: "RO", shown: true });
  await pass(room, 200_000);
  const [hanna, ruth] = room.sockets as [Phone, Phone];
  expect(ruth.views.some((v) => v.phase === "map" && v.teams!.length === 3 && Object.values(v.teamNames!).includes("Boaz"))).toBe(true);
  expect(JSON.stringify(ruth.views)).not.toContain("Hanna");
  expect(hanna.views.at(-1)!.me!.name).toBe("Hidden Hanna");
  // And where there are so many that they play in teams.
  clean();
  const many = await comes("Hidden Hanna", { battle: "RO" });
  for (const name of ["Ruth", "Boaz", "Noah", "Eva", "Dan"]) await comes(name, { battle: "RO", shown: true });
  await pass(many, 45 * 60_000); // nobody answers or chooses anything: even so it is over well within an hour
  const views = (many.sockets[1] as Phone).views;
  expect(views.at(-1)).toMatchObject({ phase: "podium" });
  expect(JSON.stringify(views)).toContain("Boaz");
  expect(JSON.stringify(views)).not.toContain("Hanna");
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

  // Its page closes for a while, or is opened again by a browser that only knows that it opened the game.
  await drops(room, first);
  await pass(room, 20 * 60_000);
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
  await pass(room, 15 * 60_000);
  const third = await returns(room, again);
  expect(now(third)).toMatchObject({ phase: "open", index: 1, closesAt: Date.now() + left });
  await pass(room, 1000);
  room.sockets = [];
  await pass(room, 15 * 60_000);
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
  await pass(room, HOUR + 10 * 60_000); // they are still there, and see the end for ten minutes
  expect([...room.kv.keys()]).toEqual(["ended"]);
});

const DAY = 24 * HOUR;
/** What a page asks for at the game's address. */
const peeks = (room: Kept) => wakes(room).peek();
for (const way of ["alone", "friends", "hall"] as const) test(`${way}: a game left in the middle takes its player back for an hour from its first question, and is over after it`, async () => {
  const room = one(rooms, "left"), token = "the-one-who-opened-it", led = way === "hall";
  await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides], auto: false }, secretHash(token), "", way);
  await pass(room, 40 * 60_000); // the hour does not count the time before the start
  const host = line(room, { role: null, id: null, host: false });
  await says(room, host, led ? { t: "hello", role: "host", token } : { t: "hello", role: "player", host: token });
  const phone = led ? line(room, { role: "player", id: null, host: false }) : host;
  if (way !== "alone") await says(room, phone, { t: "join", name: "Ruth" });
  const now = (of: Phone) => of.views.at(-1)!;
  if (way !== "alone") await says(room, host, { t: "next", phase: "lobby", index: -1 });
  const began = Date.now();
  await pass(room, 6000);
  await says(room, phone, { t: "answer", index: 0, choice: [0] });
  expect(now(phone)).toMatchObject({ phase: "reveal", me: { result: { right: true } } });
  const { score } = now(phone).me!;
  if (led) await drops(room, host);
  await drops(room, phone);

  await pass(room, began + HOUR - 1000 - Date.now());
  expect(await peeks(room)).toMatchObject({ over: false });
  const back = await returns(room, phone);
  expect(now(back)).toMatchObject({ phase: "reveal", index: 0, me: { score } });
  await drops(room, back);
  await pass(room, 1000);
  expect(await peeks(room)).toBe("ended");
  const late = line(room, { role: null, id: null, host: false });
  let closed = 0;
  late.close = (code: number) => void (closed = code);
  await says(room, late, { t: "hello", role: "player", ...phone.joined! });
  expect([closed, late.views.length]).toEqual([CLOSED.gone, 0]);
  room.sockets = [];

  // What is left says only that there was a game, without a name, and its code is given to nobody else meanwhile.
  await pass(room, HOUR);
  expect([...room.kv.keys()]).toEqual(["ended"]);
  const opens = () => wakes(room).create("123456", quiz, "", "", "hall");
  expect(await opens()).toBe(false);
  await pass(room, 7 * DAY);
  expect([room.kv.size, await peeks(room)]).toEqual([0, null]);
  expect(await opens()).toBe(true);
});

test("games that are over never keep anyone from a new one: a code that had none is taken first, and when none is found, one whose game is over, never one that is played", async () => {
  const opened = async (at: (asked: number) => Kept) => {
    let asked = 0;
    const rooms = { idFromName: (code: string) => code, get: () => wakes(at(asked++)) };
    return { code: await newRoom({ ...env, ROOMS: rooms } as never, { ...quiz, title: t("New") } as never, secretHash("new"), "", "hall").catch((e: Error) => e.message), asked };
  };
  const over = one(rooms, "over"), played = one(rooms, "played"), fresh = one(rooms, "fresh");
  for (const room of [over, played]) await awake(GameRoom, room).create("123456", quiz, secretHash("old"), "", "hall");
  const host = line(over, { role: null, id: null, host: false });
  await says(over, host, { t: "hello", role: "host", token: "old" });
  await says(over, host, { t: "end" });
  over.sockets = [];
  expect(await peeks(over)).toBe("ended");

  expect(await opened((asked) => (asked < 9 ? over : fresh))).toEqual({ code: expect.stringMatching(/^\d{6}$/), asked: 10 });
  expect([await peeks(over), await peeks(fresh)]).toMatchObject(["ended", { title: t("New") }]);
  expect((await opened(() => played)).code).toBe("no free code");
  expect(await peeks(played)).toMatchObject({ title: t("Quiz") });

  expect((await opened(() => over)).code).toMatch(/^\d{6}$/); // all codes had a game this week
  expect([await peeks(over), over.kv.has("ended")]).toMatchObject([{ title: t("New"), over: false }, false]);
  await pass(over, HOUR - 1);
  expect(await peeks(over)).toMatchObject({ over: false }); // an hour of its own
  await pass(over, 1);
  expect(await peeks(over)).toBe("ended");
});

test("whoever is still playing when the hour is over sees how the game stands, for ten minutes, and may begin another one, which has an hour of its own", async () => {
  for (const again of [false, true]) {
    const room = one(rooms, "long"), token = "the-one-who-opened-it";
    await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides], auto: false }, secretHash(token), "", "hall");
    const host = line(room, { role: null, id: null, host: false }), phone = line(room, { role: "player", id: null, host: false });
    await says(room, host, { t: "hello", role: "host", token });
    await says(room, phone, { t: "join", name: "Ruth" });
    await says(room, host, { t: "next", phase: "lobby", index: -1 });
    await pass(room, 6000);
    await says(room, phone, { t: "answer", index: 0, choice: [0] });
    const { score } = phone.views.at(-1)!.me!;
    expect(score).toBeGreaterThan(0);
    await pass(room, HOUR - 6001);
    expect(phone.views.at(-1)!.phase).toBe("reveal");
    await pass(room, 1);
    for (const one of [host, phone]) expect(one.views.at(-1)).toMatchObject({ phase: "podium", timeUp: true, top: [{ name: "Ruth", score }] });
    if (again) {
      await pass(room, 9 * 60_000);
      await says(room, host, { t: "again" });
      expect(phone.views.at(-1)!.timeUp).toBeUndefined();
      await says(room, host, { t: "next", phase: "lobby", index: -1 });
      await pass(room, HOUR - 1);
      expect(await peeks(room)).toMatchObject({ over: false });
    } else {
      await pass(room, 10 * 60_000);
      expect(await peeks(room)).toBe("ended");
    }
    clean();
  }
});

test("a game that waits while everyone reads a verse is over at its hour too, and stays so whoever closes the verse then", async () => {
  const room = one(rooms, "reads"), token = "the-one-who-opened-it", place = { book: 42, chapter: 3, verses: [[[3, 16], [3, 16]]] } as never;
  await awake(GameRoom, room).create("123456", { ...quiz, slides: [...slides, ...slides] }, secretHash(token), "", "hall");
  const host = line(room, { role: null, id: null, host: false }), phone = line(room, { role: "player", id: null, host: false }), now = () => phone.views.at(-1)!;
  // The room stays awake from here on, as with people in it: what is open in the Bible is only in its memory.
  wakes(room);
  const hears = async (from: Phone, message: ToServer) => void (await awake(GameRoom, room).webSocketMessage(from, JSON.stringify(message)), await Promise.all(room.told));
  const goesOn = async (ms: number) => {
    for (const until = Date.now() + ms; ; ) {
      if (room.alarm === null || room.alarm > until) return void setSystemTime(until);
      setSystemTime(Math.max(room.alarm, Date.now()));
      room.alarm = null;
      await awake(GameRoom, room).alarm();
      await Promise.all(room.told);
    }
  };
  await hears(host, { t: "hello", role: "host", token });
  await hears(phone, { t: "join", name: "Ruth" });
  await hears(host, { t: "next", phase: "lobby", index: -1 });
  const began = Date.now();
  await goesOn(6000);
  await hears(phone, { t: "answer", index: 0, choice: [0] });
  expect(now().phase).toBe("reveal");
  await hears(host, { t: "read", place });
  expect(now().verse).toEqual(place);
  await goesOn(began + HOUR - 1 - Date.now());
  expect(now()).toMatchObject({ phase: "reveal", verse: place }); // it waited all this time
  await goesOn(1);
  expect(now()).toMatchObject({ phase: "podium", timeUp: true });
  expect(now().verse).toBeUndefined();
  await hears(host, { t: "read", place: null });
  await goesOn(10 * 60_000 - 1);
  expect(now()).toMatchObject({ phase: "podium", timeUp: true });
  await goesOn(1);
  expect(await peeks(room)).toBe("ended");
});

test("a lobby that nobody starts is over after an hour, and a game from before that rule as soon as somebody comes back to it", async () => {
  const room = one(rooms, "waits");
  await awake(GameRoom, room).create("123456", quiz, "", "", "friends");
  await pass(room, HOUR - 1);
  expect(await peeks(room)).toMatchObject({ over: false });
  await pass(room, 1);
  expect(await peeks(room)).toBe("ended");

  const old = one(rooms, "old"), token = "the-one-who-opened-it";
  await awake(GameRoom, old).create("123457", quiz, secretHash(token), "", "alone");
  const phone = line(old, { role: null, id: null, host: false });
  await says(old, phone, { t: "hello", role: "player", host: token });
  await drops(old, phone);
  old.alarm = Date.now() + DAY; // as it was set then
  await pass(old, 5 * HOUR);
  const back = await returns(old, phone);
  await pass(old, 0);
  expect(back.views.at(-1)).toMatchObject({ phase: "podium", timeUp: true });
  await drops(old, back);
  await pass(old, 0);
  expect(await peeks(old)).toBe("ended");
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
