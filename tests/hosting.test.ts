/** One game run from several devices of the account that opened it, on the running site. */
import { beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { LEAST_QUESTIONS } from "../src/shared/battle";
import type { ToServer, View } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";
import { Person, READY, Seat, came, keyIn, sql } from "./support";

setDefaultTimeout(60_000);

const t = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [1, 2].map((n) => ({ type: "question", id: crypto.randomUUID(), text: t(`Intrebarea ${n}`), options: [{ text: t("Da"), correct: true }, { text: t("Nu"), correct: false }], points: 1000, seconds: 240, reference: t(""), explanation: t(""), showText: true }));
let ana: Person, dan: Person, quizId: string;
beforeAll(async () => {
  [ana, dan] = [await Person.signedUp("ana"), await Person.signedUp("dan")];
  quizId = (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: t("Doua telefoane"), description: t(""), autoAdvance: false, slides, warmUp: { on: true, questions: [{ ...slides[0]!, id: crypto.randomUUID(), text: t("De incalzire") }] } })).body.id;
});
const open = async (who: Person, more: object = {}) => (await who.send("POST", "/api/games", { quizId, ...more })).body as { code: string; token: string };
/** Another device of theirs asks for its own key. */
const keyOf = async (who: Person, code: string) => who.send("POST", `/api/games/${code}/host`, {});
const codes = async (who: Person) => ((await who.send("GET", "/api/games")).body as { code: string }[]).map((g) => g.code);

test("another device of the same account finds the game and runs it, and what one does shows on the other", async () => {
  const { code, token } = await open(ana);
  expect(await codes(ana)).toContain(code);
  expect((await ana.send("GET", "/api/me/data")).body.gamesOpened.map((g: { code: string }) => g.code)).toContain(code); // it is kept about her, so she can read it
  const lent = await keyOf(ana, code);
  expect(lent.status).toBe(200);
  expect(lent.body.quizId).toBe(quizId);
  expect(lent.body.token).not.toBe(token);
  const [first, second] = [await Seat.open(code, { role: "host", token }), await Seat.open(code, { role: "host", token: lent.body.token })];
  const [phone, other] = [await Seat.player(code), await Seat.player(code)];
  await second.until((s) => s.view?.players === 2);
  // Before the start: teams, how it moves, who hears it, who is in it. Each from one device, seen on the other.
  second.say({ t: "teams", teams: 2 });
  await first.until((s) => s.view?.teams?.length === 2);
  first.say({ t: "teams", teams: 0 });
  await second.until((s) => !s.view?.teams);
  second.say({ t: "leaderboard", every: 1 });
  await first.until((s) => s.view?.leaderboardEvery === 1);
  second.say({ t: "mute", on: false });
  await first.until((s) => s.view?.muted === false);
  first.say({ t: "room", apart: true });
  await second.until((s) => s.view?.apart === true);
  second.say({ t: "kick", id: other.joined!.id });
  await first.until((s) => s.view?.players === 1);
  // The steps, in turn, and the pause.
  second.next();
  await Promise.all([first, second, phone].map((s) => s.phase("ready", 0)));
  first.next();
  await Promise.all([first, second, phone].map((s) => s.phase("open", 0)));
  second.next();
  await Promise.all([first, second].map((s) => s.phase("reveal", 0)));
  first.say({ t: "auto", on: true });
  await second.until((s) => s.view?.auto === true);
  second.say({ t: "auto", on: false });
  await first.until((s) => s.view?.auto === false);
  second.say({ t: "end" });
  await first.phase("podium");
  // Another quiz, from the second one; and the end, for both.
  expect(first.view!.quizId).toBe(quizId);
  expect((await ana.send("PUT", `/api/games/${code}/quiz`, { quizId: READY, token: lent.body.token })).status).toBe(204);
  await first.phase("lobby");
  second.say({ t: "end" });
  await first.until((s) => s.closed !== null);
  expect(await codes(ana)).not.toContain(code);
});

test("nobody else finds the game or gets a key to it: another account, somebody signed out, or whoever has the code", async () => {
  const { code, token } = await open(ana);
  const visitor = new Person();
  expect(await codes(dan)).not.toContain(code);
  expect((await visitor.send("GET", "/api/games")).status).toBe(401);
  expect((await keyOf(dan, code)).status).toBe(404);
  expect((await keyOf(visitor, code)).status).toBe(401);
  const host = await Seat.open(code, { role: "host", token }), phone = await Seat.player(code);
  for (const wrong of [undefined, "", "nu", phone.joined!.token]) {
    const seat = await Seat.open(code, { role: "host", token: wrong });
    await seat.until((s) => s.heard.some((m) => m.includes('"refused"')));
    seat.say({ t: "next", phase: "lobby", index: -1 });
    seat.say({ t: "music", choice: "none", loud: 1, off: true });
    seat.say({ t: "end" });
    seat.say({ t: "clock", c: 7 });
    await seat.until((s) => s.heard.some((m) => m.includes('"c":7')));
  }
  await host.until((s) => s.view?.players === 1);
  expect([host.view!.phase, host.view!.music, host.closed]).toEqual(["lobby", undefined, null]);
  // The table alone gives nothing: the room itself says whose it is.
  const his = (await dan.send("GET", "/api/me")).body.id;
  await sql(`UPDATE hosting SET user_id = '${his}' WHERE code = '${code}'`);
  expect(await codes(dan)).not.toContain(code);
  expect((await keyOf(dan, code)).status).toBe(404);
  host.say({ t: "end" });
});

/** What it had open leads nothing any more, and its key opens nothing. */
const isOut = async (code: string, token: string, seat: Seat, watcher: Seat) => {
  const playing = seat.view!.role === "player";
  if (playing) await seat.until((s) => s.view!.apart === undefined && s.view!.auto === undefined);
  else await seat.until((s) => s.heard.at(-1)!.includes('"refused"'));
  const again = await Seat.open(code, { role: "host", token });
  await again.until((s) => s.heard.some((m) => m.includes('"refused"')));
  for (const s of [seat, again]) {
    for (const say of [{ t: "next", phase: "lobby", index: -1 }, { t: "room", apart: true }, { t: "end" }] as ToServer[]) s.say(say);
    s.say({ t: "clock", c: 7 });
    await s.until((s) => s.heard.some((m) => m.includes('"c":7')));
  }
  expect([watcher.closed, watcher.view!.phase, watcher.view!.code]).toEqual([null, "lobby", code]);
};

test("a device that signs out runs the game no more, not even where it was open; the others go on, and it may come back", async () => {
  const email = `ana-${crypto.randomUUID()}@example.com`, laptop = await Person.signedUp("ana", email), phone = new Person();
  const signIn = () => phone.send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" });
  await signIn();
  const { code, token } = (await laptop.send("POST", "/api/games", { quizId: READY })).body, { token: lent } = (await keyOf(phone, code)).body;
  const [first, second, guest] = [await Seat.open(code, { role: "host", token }), await Seat.open(code, { role: "host", token: lent }), await Seat.player(code)];
  await Promise.all([first, second].map((s) => s.until((s) => s.view?.players === 1)));
  expect((await phone.send("POST", "/api/auth/sign-out", {})).status).toBe(200);
  await isOut(code, lent, second, guest);
  first.say({ t: "room", apart: true });
  await first.until((s) => s.view!.apart === true);
  await signIn();
  const back = await Seat.open(code, { role: "host", token: (await keyOf(phone, code)).body.token });
  await back.until((s) => s.view?.apart === true);
  // The one that opened it signs out: it is run from the other one alone.
  expect((await laptop.send("POST", "/api/auth/sign-out", {})).status).toBe(200);
  await isOut(code, token, first, guest);
  back.next();
  await guest.phase("ready", 0);
  back.say({ t: "end" });
});

test("after a new password no key from before runs the game, also where they play in it", async () => {
  const email = `ana-${crypto.randomUUID()}@example.com`, own = await Person.signedUp("ana", email), lost = new Person();
  await lost.send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" });
  const { code, token } = (await own.send("POST", "/api/games", { quizId: READY, friends: true })).body, { token: lent } = (await keyOf(lost, code)).body;
  const [player, beside, guest] = await (async () => {
    const guest = await Seat.player(code); // the first one here: among friends they may start it once its host is gone
    return [await Seat.player(code, { host: token }), await Seat.open(code, { role: "host", token: lent }), guest] as const;
  })();
  await beside.until((s) => s.view?.players === 2);
  expect((await new Person().send("POST", "/api/forgot", { email, lang: "ro" })).status).toBe(204);
  const [mail] = await came(email, 1);
  expect((await new Person().send("POST", "/api/auth/reset-password", { token: keyIn(mail!), newPassword: "alta-parola-buna" })).status).toBe(200);
  await isOut(code, lent, beside, guest);
  await isOut(code, token, player, guest);
  await own.send("POST", "/api/auth/sign-in/email", { email, password: "alta-parola-buna" });
  const again = await Seat.open(code, { role: "host", token: (await keyOf(own, code)).body.token });
  await again.until((s) => s.view?.next === "start");
  again.say({ t: "end" });
});

test("a game opened without an account, and one played alone, are in no list and have no second key", async () => {
  const guest = (await new Person().send("POST", "/api/games", { quizId: READY })).body.code, alone = (await open(ana, { alone: true })).code;
  expect(await codes(ana)).not.toContain(alone);
  for (const code of [guest, alone]) expect((await keyOf(ana, code)).status).toBe(404);
});

test("whoever plays too leads the game from another device, and gets no answer there early", async () => {
  const { code, token } = await open(ana, { friends: true });
  const phone = await Seat.player(code, { host: token }), beside = await Seat.open(code, { role: "host", token: (await keyOf(ana, code)).body.token });
  await beside.until((s) => s.view?.names?.length === 1);
  expect([beside.view!.role, beside.view!.next, beside.view!.apart]).toEqual(["host", "start", false]);
  beside.say({ t: "auto", on: true }); // a pause is only in a game that moves by itself
  await beside.until((s) => s.view?.auto === true);
  beside.next();
  await beside.phase("ready", 0);
  expect(beside.view!.slide!.options).toBeUndefined();
  await phone.phase("open", 0);
  await Bun.sleep(Math.max(0, phone.view!.opensAt - Date.now() + 20)); // the site is on this machine, with the same clock
  phone.answer(0);
  await beside.phase("reveal", 0);
  beside.say({ t: "auto", on: false });
  await phone.until((s) => s.view?.held === true);
  phone.say({ t: "auto", on: true });
  await beside.until((s) => s.view?.held === false || s.view?.index === 1);
  for (const raw of beside.heard) if (/"phase":"(ready|open)"/.test(raw)) expect(raw).not.toMatch(/"correct":\[\d/);
  beside.say({ t: "end" });
  await Promise.all([phone, beside].map((s) => s.phase("podium")));
});

test("the music chosen or stopped on one device is so on the others and on the big screen, also for one that comes later", async () => {
  const { code, token } = await open(ana);
  const [first, second, screen, phone] = [await Seat.open(code, { role: "host", token }), await Seat.open(code, { role: "host", token: (await keyOf(ana, code)).body.token }), await Seat.open(code, { role: "screen" }), await Seat.player(code)];
  const tune = { choice: "amazing-grace", loud: 40, effects: 55, off: false };
  first.say({ t: "music", ...tune, by: "one" });
  await Promise.all([second, screen].map((s) => s.until((s) => s.view?.music?.choice === "amazing-grace")));
  second.say({ t: "music", ...tune, stopped: true, by: "two" });
  await Promise.all([first, screen].map((s) => s.until((s) => s.view?.music?.stopped === true)));
  first.next();
  await screen.phase("ready", 0);
  expect(screen.view!.music!.stopped).toBe(true); // until the host starts it
  const later = await Seat.open(code, { role: "host", token });
  await later.until((s) => s.view?.music?.stopped === true);
  first.say({ t: "music", ...tune, stopped: false, by: "one" });
  await Promise.all([second, screen].map((s) => s.until((s) => s.view?.music?.stopped === false)));
  expect(phone.heard.join("")).not.toContain('"music"');
  first.say({ t: "end" });
  await phone.phase("podium");
  first.say({ t: "end" });
});

/** Everything a host may set or do, by the name of its message: said on one device, `seen` on the other. A new one of docs/who-sees-what.md has to be here too. `back`: the same undone, from the other device. */
type Step = { say: ToServer; seen: (view: View) => boolean };
const before: Record<string, (someone: string) => [Step, Step?]> = {
  battle: () => [{ say: { t: "battle", country: "MD" }, seen: (v) => v.battle?.country === "MD" }, { say: { t: "battle", country: null }, seen: (v) => !v.battle }],
  auto: () => [{ say: { t: "auto", on: true }, seen: (v) => v.auto === true }, { say: { t: "auto", on: false }, seen: (v) => v.auto === false }],
  leaderboard: () => [{ say: { t: "leaderboard", every: 1 }, seen: (v) => v.leaderboardEvery === 1 }, { say: { t: "leaderboard", every: 2 }, seen: (v) => v.leaderboardEvery === 2 }],
  room: () => [{ say: { t: "room", apart: true }, seen: (v) => v.apart === true }, { say: { t: "room", apart: false }, seen: (v) => v.apart === false }],
  mute: () => [{ say: { t: "mute", on: false }, seen: (v) => v.muted === false }, { say: { t: "mute", on: true }, seen: (v) => v.muted === true }],
  hear: () => [{ say: { t: "hear", on: true }, seen: (v) => v.hereToo === true }, { say: { t: "hear", on: false }, seen: (v) => v.hereToo === false }],
  music: () => [{ say: { t: "music", choice: "silent-night", loud: 10, effects: 20, off: false, stopped: true }, seen: (v) => v.music?.stopped === true && v.music.loud === 10 }, { say: { t: "music", choice: "silent-night", loud: 10, effects: 20, off: false, stopped: false }, seen: (v) => v.music?.stopped === false }],
  teams: () => [{ say: { t: "teams", teams: 2 }, seen: (v) => v.teams?.length === 2 }],
  teamNames: () => [{ say: { t: "teamNames", names: ["Leii", ""] }, seen: (v) => v.namesWritten?.[0] === "Leii" && Object.values(v.teamNames ?? {}).includes("Leii") }, { say: { t: "teamNames", names: ["Vulturii", ""] }, seen: (v) => v.namesWritten?.[0] === "Vulturii" }],
  move: (id) => [{ say: { t: "move", id, team: 0 }, seen: (v) => v.names?.find((p) => p.id === id)?.team === 0 }, { say: { t: "move", id, team: 1 }, seen: (v) => v.names?.find((p) => p.id === id)?.team === 1 }],
  limit: () => [{ say: { t: "limit", players: 3 }, seen: (v) => v.teamLimit === 3 }, { say: { t: "limit", players: 4 }, seen: (v) => v.teamLimit === 4 }],
  warmAll: () => [{ say: { t: "warmAll", on: true }, seen: (v) => v.warmUp === true }, { say: { t: "warmAll", on: false }, seen: (v) => v.warmUp === false }],
  kick: (id) => [{ say: { t: "kick", id }, seen: (v) => !v.names?.some((p) => p.id === id) }],
};
/** These move the game itself, and are pressed in the tests above and below. */
const STEPS = ["next", "again", "end", "lead", "read"];

test("every setting of a host is here: one that a new task adds has to work from each of their devices", async () => {
  const table = (await Bun.file("docs/who-sees-what.md").text()).split("\n## In a game\n")[1]!.split("\n## ")[0]!;
  const theirs = table.split("\n").filter((l) => /\| (host|leader) \|$/.test(l)).flatMap((l) => [...l.split("|")[1]!.matchAll(/`(\w+)`/g)].map((m) => m[1]!));
  expect([...Object.keys(before), ...STEPS].sort()).toEqual(theirs.sort());
});

for (const plays of [false, true]) test(`${plays ? "beside the device they play on" : "just hosting"}: each setting made on one device shows on the other, and is undone from there`, async () => {
  const { id } = (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: t("Destule pentru o harta"), description: t(""), autoAdvance: false, slides: Array.from({ length: LEAST_QUESTIONS }, () => ({ ...slides[0]!, id: crypto.randomUUID() })), warmUp: { on: true, questions: [{ ...slides[0]!, id: crypto.randomUUID(), text: t("De incalzire") }] } })).body;
  const { code, token } = await open(ana, { quizId: id, friends: plays });
  const second = await Seat.open(code, { role: "host", token: (await keyOf(ana, code)).body.token });
  const first = plays ? await Seat.player(code, { host: token }) : await Seat.open(code, { role: "host", token }), guest = await Seat.player(code);
  await second.until((s) => s.view?.names?.some((p) => p.id === guest.joined!.id) === true);
  for (const [name, steps] of Object.entries(before)) {
    const [on, back] = steps(guest.joined!.id);
    second.say(on.say);
    for (const seat of [first, second]) await seat.until((s) => on.seen(s.view!)).catch((e) => { throw new Error(`${name}, seen on ${seat === first ? "the first" : "its own"} device: ${e}`); });
    if (!back) continue;
    first.say(back.say);
    for (const seat of [first, second]) await seat.until((s) => back.seen(s.view!)).catch((e) => { throw new Error(`${name} undone, seen on ${seat === second ? "the second" : "its own"} device: ${e}`); });
    await Bun.sleep(350); // a socket may say 30 things in 5 seconds
  }
  first.say({ t: "end" });
});

test("where the game waits for its host, who plays too, the next step is pressed on either device, and what players suggest shows on both", async () => {
  const { code, token } = await open(ana, { friends: true });
  const second = await Seat.open(code, { role: "host", token: (await keyOf(ana, code)).body.token }), first = await Seat.player(code, { host: token }), guest = await Seat.player(code);
  await second.until((s) => s.view?.auto === false && s.view.players === 2); // as its quiz says
  second.next();
  const answer = async (index: number) => {
    await Promise.all([first, guest].map((s) => s.phase("open", index)));
    await Bun.sleep(Math.max(0, first.view!.opensAt - Date.now() + 20)); // the site is on this machine, with the same clock
    for (const s of [first, guest]) s.answer(0);
    await Promise.all([first, second].map((s) => s.phase("reveal", index)));
    expect([first.view!.next, second.view!.next]).toEqual([second.view!.next, first.view!.next]);
    expect(second.view!.next).not.toBeNull();
  };
  await answer(0);
  second.next();
  await Promise.all([first, second].map((s) => s.phase("board", 0)));
  first.next();
  await answer(1);
  second.next();
  await Promise.all([first, second, guest].map((s) => s.phase("podium")));
  guest.say({ t: "suggest", quizId: READY });
  await Promise.all([first, second].map((s) => s.until((s) => s.view!.suggested?.[0]?.id === READY)));
  second.say({ t: "again" });
  await first.phase("lobby");
  second.say({ t: "lead", plays: false });
  await first.until((s) => s.view!.way === "hall");
  second.say({ t: "end" });
});
