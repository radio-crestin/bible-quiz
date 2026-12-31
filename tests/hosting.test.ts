/** One game run from several devices of the account that opened it, on the running site. */
import { beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import type { Slide } from "../src/shared/quiz";
import { Person, READY, Seat, sql } from "./support";

setDefaultTimeout(60_000);

const t = (s: string) => ({ ro: s, en: s });
const slides: Slide[] = [1, 2].map((n) => ({ type: "question", id: crypto.randomUUID(), text: t(`Intrebarea ${n}`), options: [{ text: t("Da"), correct: true }, { text: t("Nu"), correct: false }], points: 1000, seconds: 240, reference: t(""), explanation: t(""), showText: true }));
let ana: Person, dan: Person, quizId: string;
beforeAll(async () => {
  [ana, dan] = [await Person.signedUp("ana"), await Person.signedUp("dan")];
  quizId = (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: t("Doua telefoane"), description: t(""), autoAdvance: false, slides })).body.id;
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

test("a game opened without an account, and one played alone, are in no list and have no second key", async () => {
  const guest = (await new Person().send("POST", "/api/games", { quizId: READY })).body.code, alone = (await open(ana, { alone: true })).code;
  expect(await codes(ana)).not.toContain(alone);
  for (const code of [guest, alone]) expect((await keyOf(ana, code)).status).toBe(404);
});

test("whoever plays too leads the game from another device, and gets no answer there early", async () => {
  const { code, token } = await open(ana, { friends: true });
  const phone = await Seat.player(code, { host: token }), beside = await Seat.open(code, { role: "host", token: (await keyOf(ana, code)).body.token });
  await beside.until((s) => s.view?.names?.length === 1);
  expect([beside.view!.role, beside.view!.next, beside.view!.apart]).toEqual(["screen", "start", false]);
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
