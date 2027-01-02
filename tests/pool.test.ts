import { expect, setDefaultTimeout, test } from "bun:test";
import { type Part, EVERY } from "../src/shared/parts";
import { drawName } from "../src/shared/random";
import type { Level } from "../src/shared/ranks";
import { Online } from "../src/worker/online";
import { Person, SITE, Seat, database, sql } from "./support";

/** The one pool where people wait to play online, and what such a game does to their ratings: over real sockets, as in online.test.ts. Each test has a map or a count of questions that no other uses, or it would meet their people. */
setDefaultTimeout(60_000);
const local = test.skipIf(!SITE.includes("127.0.0.1")).concurrent;
const wants = async (who: Person, count: number, parts: readonly Part[], battle?: string): Promise<string> => {
  const { status, body } = await who.send("POST", "/api/online", { quizId: drawName({ count, about: null, parts }), battle });
  if (!body.code) throw new Error(`no lobby for ${parts.join("")}: ${status} ${JSON.stringify(body)}`);
  return body.code;
};
const named = () => ({ name: `Pool ${crypto.randomUUID().slice(0, 8)}` }); // somebody of a run a moment ago may still wait there
/** Which parts of the Bible a room's questions are from. The site writes a room down a moment after it changed, and later still on a busy computer: `until` they are these. */
const partsOf = async (code: string, count: number, until?: string[]): Promise<string[]> => {
  let parts: string[] = [];
  for (const end = Date.now() + 10_000; Date.now() < end; await Bun.sleep(200)) {
    const [room] = await sql(`SELECT value FROM public.live WHERE name = '${code}' AND key = 'slides'`);
    if (!room) continue;
    parts = await partsIn(room.value, count);
    if (!until || parts.join() === until.join()) break;
  }
  return parts;
};
const partsIn = async (slides: string, count: number): Promise<string[]> => {
  const ids = (JSON.parse(slides) as { id: string }[]).map((s) => s.id);
  expect(ids).toHaveLength(count);
  return [...new Set((await sql(`SELECT part FROM public.question_rank WHERE question = ANY('{${ids.join()}}')`)).map((r) => r.part as string))].sort();
};
local("whoever wants the same parts of the Bible waits together; else those who have the most in common, with questions from what everybody there chose; and nobody gets what they left out", async () => {
  const [ana, dan, eva, ion, lea] = Array.from({ length: 5 }, () => new Person()) as [Person, Person, Person, Person, Person], count = 11, seats: Seat[] = [];
  const comes = async (who: Person, parts: Part[]) => { const code = await wants(who, count, parts); seats.push(await Seat.player(code, named())); await Bun.sleep(300); return code; };
  const first = await comes(ana, ["b", "k", "j"]);
  expect(await comes(dan, ["b", "k", "j"])).toBe(first);
  const other = await comes(eva, ["p", "c"]); // nothing in common
  expect(other).not.toBe(first);
  expect((await partsOf(first, count)).filter((p) => !["b", "j", "k"].includes(p))).toEqual([]);
  // One part in common with the one, two with the other.
  expect(await comes(ion, ["k", "j", "p"])).toBe(first);
  expect(await partsOf(first, count, ["j", "k"])).toEqual(["j", "k"]);
  expect(seats[0]!.view!.title.en).toContain("Heroes and Kings, The Life of Jesus");
  expect(await comes(lea, ["j", "p"])).toBe(first);
  expect([await partsOf(first, count, ["j"]), (await partsOf(other, count)).every((p) => p === "p" || p === "c")]).toEqual([["j"], true]);
  for (const s of seats) s.leave();
  // Also where nobody is in the lobby at that moment: whoever opened it is on their way back, and finds what they chose.
  await wants(eva, 12, ["j", "p"]); // an empty lobby for just what the next one wants is no company
  await Bun.sleep(5500);
  const mine = await wants(ana, 12, ["j"]);
  expect(await wants(dan, 12, ["j", "p"])).toBe(mine);
  await Bun.sleep(1500); // what the second one brought would be written down by now
  expect(await partsOf(mine, 12)).toEqual(["j"]);
});

local("people meet by the difficulties too: what both chose is asked, and whoever shares none waits apart", async () => {
  const count = 13, seats: Seat[] = [], [ana, dan, eva] = [new Person(), new Person(), new Person()], parts: Part[] = ["j", "c"];
  const comes = async (who: Person, levels: Level[]) => { const { body } = await who.send("POST", "/api/online", { quizId: drawName({ count, about: null, parts, levels }) }); seats.push(await Seat.player(body.code, named())); await Bun.sleep(300); return body.code as string; };
  const first = await comes(ana, [1, 2, 3]);
  const other = await comes(dan, [3]);
  expect(other).toBe(first); // whoever wants any of them plays the hard ones too
  expect(seats[0]!.view!.title.en).toBe("The New Testament: 13 random hard questions");
  const apart = await comes(eva, [1]);
  expect(apart).not.toBe(first);
  for (const s of seats) s.leave();
});

local("nobody waits for the questions that are drawn for somebody else, and they are drawn only where those of the lobby can't stay", async () => {
  const kept = new Map<string, unknown>(), ready = Promise.withResolvers<void>(), t = { ro: "", en: "" };
  let draws = 0, rooms = 0;
  const online = new Online({ storage: { kv: { get: (key: string) => kept.get(key), put: (key: string, value: unknown) => kept.set(key, value), delete: (key: string) => kept.delete(key), list: ({ prefix }: { prefix: string }) => [...kept].filter(([key]) => key.startsWith(prefix)) } } } as never, {
    DB: database, ROOMS: { idFromName: (code: string) => code, get: () => ({ create: async () => Boolean(++rooms), takes: async () => true }) },
    MEDIA: { toPlay: async () => { draws++; await ready.promise; return { files: {} }; } }, // the questions are there, and take as long as the test wants
  } as never);
  const enters = (quizId: string) => online.enter(quizId, { title: t, slides: [], auto: true }, "here");
  const lobby = await enters("random-7-of-bk");
  expect([await enters("random-7-of-bkw"), await enters("random-7-of-bkj"), draws]).toEqual([lobby, lobby, 0]); // they want all that is asked there
  const some = Promise.all(["random-7-of-kw", "random-7-of-kw", "random-7-of-kj"].map(enters));
  for (const end = Date.now() + 20_000; !draws && Date.now() < end; await Bun.sleep(20));
  const other = await Promise.race([enters("a-quiz"), Bun.sleep(5000)]);
  ready.resolve();
  expect([typeof other, other === lobby, await some, draws, rooms]).toEqual(["string", false, [lobby, lobby, lobby], 1, 2]);
  expect([...kept.values()].map((l) => (l as { quizId: string }).quizId).sort()).toEqual(["a-quiz", "random-7-of-k"]);
});

local("an online game moves the ratings of those with an account, once; the first game of somebody who signs in at its end counts too; and whoever wants it gets a rematch, where the others find them", async () => {
  const quizId = `test-pool-${crypto.randomUUID().slice(0, 8)}`, t = (en: string) => ({ ro: en, en }), quiz = { format: "bible-quiz/1", title: t("One question"), slides: [{ type: "question", text: t("Who built the ark?"), seconds: 5, options: [{ text: t("Noah"), correct: true }, { text: t("Lot") }] }] };
  await sql(`INSERT INTO quiz (id, public, questions, data, created_at, updated_at) VALUES ('${quizId}', 1, 1, '${JSON.stringify(quiz)}', 0, 1)`);
  const lobby = async (who: Person): Promise<string> => (await who.send("POST", "/api/online", { quizId })).body.code;
  const [ana, dan, guest] = [await Person.signedUp("rang1"), await Person.signedUp("rang2"), new Person()], code = await lobby(ana);
  const seat = async (who: Person, rates: boolean) => Seat.player(code, { ...named(), rated: rates ? (await who.send("POST", "/api/me/rated", { code })).body.key : undefined });
  expect([await lobby(dan), (await guest.send("POST", "/api/me/rated", { code })).status]).toEqual([code, 401]);
  const key = crypto.randomUUID().replaceAll("-", ""), own = async (who: Person, guest?: string) => (await who.send("POST", "/api/ranking", { guest })).body.find((r: { me: boolean }) => r.me);
  const [a, d, g] = [await seat(ana, true), await seat(dan, true), await Seat.player(code, { ...named(), guest: key })], all = [a, d, g];
  const twice = await seat(ana, true); // another window of theirs is somebody like any other
  for (const s of [...all, twice]) s.say({ t: "ready" });
  await Promise.all([...all, twice].map((s) => s.phase("open")));
  await Bun.sleep(Math.max(0, a.view!.opensAt - Date.now()) + 60);
  a.answer(0);
  await Bun.sleep(700);
  g.answer(0), d.answer(1), twice.answer(1);
  for (const s of [a, d, g]) await s.until((x) => x.view?.phase === "podium" && Boolean(x.view.me?.rating), 30_000);
  const [won, lost, second] = [a, d, g].map((s) => s.view!.me!.rating!) as [any, any, any];
  expect([won.from, won.to > 1000, won.kept, lost.from, lost.to < 1000, lost.kept, second.from, second.to - 1000 > 0 && second.to - 1000 < 9, second.kept]).toEqual([1000, true, true, 1000, true, true, 1000, true, undefined]);
  expect([won.place, second.place, lost.place]).toEqual([1, 2, 3]); // also among people whose names nobody sees
  const points = async (who: Person) => (await who.send("GET", "/api/me/rank?from=1000")).body.rungs.find((r: { me: boolean }) => r.me)?.points;
  expect([await points(ana), await points(dan)]).toEqual([won.to, lost.to]);
  // The guest has a place too, which only they see, and which is their account's once they make one. No other key gives it.
  const none = "0".repeat(32);
  expect([await own(guest, key), (await own(guest)).points, (await own(guest, none)).points, (await guest.send("POST", "/api/ranking", { guest: "me" })).status]).toEqual([{ place: expect.any(Number), name: "", points: second.to, me: true }, 1000, 1000, 422]);
  const made = await Person.signedUp("rang3"), claim = async (who: Person, guest: string, of?: string) => (await who.send("POST", `/api/me/rank?of=${of ?? (await who.send("GET", "/api/me")).body?.id}`, { guest })).status;
  expect([await claim(guest, key), await claim(made, none), await claim(made, key, "another"), await claim(made, key), await claim(made, key), await claim(ana, key)]).toEqual([401, 204, 409, 204, 204, 204]);
  expect([await points(made), (await own(made)).points, (await own(guest, key)).points, await points(ana)]).toEqual([second.to, second.to, 1000, won.to]);
  // What the game brought on its quiz's leaderboard goes to one account only.
  const other = await Person.signedUp("rang4"), top = (who: Person, name: string) => who.send("POST", `/api/games/${code}/top`, { ...g.joined!, name }).then((r) => r.status);
  expect([await top(made, `Made ${crypto.randomUUID().slice(0, 8)}`), await top(other, `Other ${crypto.randomUUID().slice(0, 8)}`)]).toEqual([204, 404]);

  // The rematch: who asks is seen by the others, who come to the same lobby; for a moment nobody else does.
  const again = (who: Person, s: Seat) => who.send("POST", "/api/online/again", { code, ...s.joined! }), open = (yes: 0 | 1) => sql(`UPDATE quiz SET public = ${yes} WHERE id = '${quizId}'`);
  await open(0);
  expect([(await again(dan, d)).status, (await guest.send("POST", "/api/online", { quizId })).status]).toEqual([404, 404]); // it is nobody's to play any more, also not for those who just did
  await open(1);
  const next = (await again(dan, d)).body.code;
  await a.until((x) => x.view?.me?.again?.more === 1 || x.view?.me?.again?.names.length === 1);
  expect([next === code, (await again(ana, a)).body.code, (await new Person().send("POST", "/api/online/again", { code, id: a.joined!.id, token: "no" })).status, (await lobby(new Person())) === next]).toEqual([false, next, 404, false]);
  const back = await Seat.player(next, named());
  await back.until((s) => s.view!.movesAt! > 0);
  expect(back.view!.movesAt! - Date.now()).toBeWithin(10_000, 20_500);
  for (const s of [...all, twice, back]) s.leave();
  await sql(`DELETE FROM quiz WHERE id = '${quizId}'`);
});

local("how many are here and how many wait is told as two numbers, and the best of all by the names they chose for that", async () => {
  const who = new Person(), code = await wants(who, 13, EVERY), seat = await Seat.player(code, named());
  let now: { here: number; waiting: number } = { here: 0, waiting: 0 };
  for (const end = Date.now() + 15_000; now.waiting < 1 && Date.now() < end; await Bun.sleep(500)) now = (await who.send("GET", "/api/now")).body;
  expect([Object.keys(now).sort(), now.here >= now.waiting, now.waiting >= 1]).toEqual([["here", "waiting"], true, true]);
  for (const r of (await who.send("POST", "/api/ranking", {})).body) expect(Object.keys(r).sort()).toEqual(["me", "name", "place", "points"]);
  seat.leave();
});
