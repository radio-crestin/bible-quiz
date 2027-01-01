import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import type { Slide } from "../src/shared/quiz";
import { KEPT_DAYS, countedAlone } from "../src/shared/results";
import type { Database } from "../src/host/db";
import { START } from "../src/shared/rating";
import { claimGuest, forgetGuests, guestRatingsOf, ladderOf, moveGuests, moveRatings, ranking, ratingOf, ratingsOf } from "../src/worker/rating";
import { type NewResult, Results } from "../src/worker/results";
import { MOST_KEPT, keepGame, keptGames } from "../src/worker/solo";
import { Media } from "../src/worker/media";
import { Vault } from "../src/worker/vault";
import { table } from "./database";

setDefaultTimeout(30_000); // each test has a PostgreSQL database of its own, and the machine may be busy

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;
const t = (s: string) => ({ ro: s, en: s });
const slides = (seconds = 20): Slide[] => [{ type: "question", text: t("?"), showText: true, seconds, points: 1000, reference: t(""), options: [{ text: t("a"), correct: true }, { text: t("b"), correct: false }] }];
const quiz = (seconds = 20) => ({ format: "bible-quiz/1", title: t("Quiz"), description: t(""), slides: slides(seconds) });

async function tables() {
  const { db, d1, quizzes } = await table(["ana", "dan", "olga", "a", "b", "c", "d", "e", "old", "new"]);
  for (const id of ["one", "two"]) await (await db.query("INSERT INTO quiz (id, owner_id, public, questions, data, created_at, updated_at) VALUES (?, 'ana', 1, 1, ?, 0, 0)").run(id, JSON.stringify(quiz())));
  return { db, d1, results: new Results(d1), quizzes };
}
const won = (userId: string, score: number, hits = 1): NewResult => ({ userId, name: `Name of ${userId}`, score, hits, alone: false });
const of = (userId: string) => ({ userId, old: [] });

test("the board is by points, with one row for each player: their best game", async () => {
  const { results } = await tables();
  await results.save("one", slides(), [won("a", 900), won("b", 700)], NOW - DAY);
  await results.save("one", slides(), [won("b", 950), won("a", 500), won("c", 500)], NOW);
  expect((await results.top("one", NOW)).map((r) => [r.name, r.score])).toEqual([["Name of b", 950], ["Name of a", 900], ["Name of c", 500]]);
  await results.save("one", slides(), [won("e", 100), won("d", 100)], NOW); // a tie keeps the game's order
  expect((await results.top("one", NOW)).slice(-2).map((r) => r.name)).toEqual(["Name of e", "Name of d"]);
  // Every row on the public list is where its own player is told it is.
  const mine = (await Promise.all(["a", "b", "c", "d", "e"].map((p) => results.mine(of(p), NOW)))).flat();
  const top = await results.top("one", NOW);
  for (const m of mine) expect(top[m.place - 1]!.name).toBe(m.name);
  expect(await results.top("two", NOW)).toEqual([]); // each quiz has its own
});

test("a game played alone and one with others share a player's row: the better one stays, and says which it was", async () => {
  const { results } = await tables(), alone = (score: number) => ({ ...won("a", score), alone: true });
  const row = async () => (await results.top("one", NOW)).map((r) => [r.score, r.alone]);
  await results.save("one", slides(), [alone(400)], NOW);
  expect(await row()).toEqual([[400, true]]);
  await results.save("one", slides(), [won("a", 700)], NOW);
  expect(await row()).toEqual([[700, false]]);
  await results.save("one", slides(), [alone(500)], NOW); // a game with others is never replaced by a lesser one alone
  expect(await row()).toEqual([[700, false]]);
  expect(await results.mine(of("a"), NOW)).toMatchObject([{ score: 700, alone: false }]);
});

test("whatever a game brings with others, the same one alone brings less, and never a part of a point", () => {
  for (const score of [1, 2, 999, 1000, 13_535, 100_000]) {
    expect(countedAlone(score)).toBeLessThan(score);
    expect(Number.isInteger(countedAlone(score))).toBe(true);
  }
});

test("an account keeps its newest games played alone, up to a limit, and another account's are left as they are", async () => {
  const { d1 } = await tables();
  const game = (n: number, id = `g${n}`) => ({ id, quizId: "one", title: t("Quiz"), score: n, hits: 1, questions: 1, at: NOW + n });
  await d1.pool.query("INSERT INTO solo_game SELECT 'old' || n, 'ana', 'one', '{}', 1, 1, 1, n FROM generate_series(1, $1) AS n", [MOST_KEPT]);
  expect(await keepGame(d1, "dan", game(0, "his"))).toBe(true);
  expect(await keepGame(d1, "ana", game(1))).toBe(true);
  const kept = await keptGames(d1, "ana");
  expect([kept.length, kept[0]!.id, kept.at(-1)!.id]).toEqual([MOST_KEPT, "g1", "old2"]);
  expect(await keepGame(d1, "ana", game(0, "his"))).toBe(false);
  expect((await keptGames(d1, "dan")).map((g) => g.id)).toEqual(["his"]);
});

test("only a public quiz has a board", async () => {
  const { db, results } = await tables();
  await db.run("UPDATE quiz SET public = 0 WHERE id = 'one'");
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect((await db.query("SELECT * FROM result").all())).toEqual([]);
});

test("a quiz saved before points were numbers has a board too", async () => {
  const { db, results } = await tables();
  await db.query("UPDATE quiz SET data = ? WHERE id = 'one'").run(JSON.stringify(quiz()).replace('"points":1000', '"points":"normal"'));
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect(await results.top("one", NOW)).toHaveLength(1);
});

test("a board says nothing of whose a result is but the name", async () => {
  const { results } = await tables();
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect(Object.keys((await results.top("one", NOW))[0]!).sort()).toEqual(["alone", "hits", "name", "score"]);
});

test("a player sees and removes their own results, and nobody else's", async () => {
  const { db, results } = await tables();
  await results.save("one", slides(), [won("a", 900), won("b", 700)], NOW);
  await results.save("two", slides(), [won("a", 300)], NOW);
  await db.run(`INSERT INTO result (quiz_id, player, name, score, hits, at) VALUES ('one', 'cookie', 'Old', 1, 1, ${NOW}), ('two', 'cookie2', 'Old', 1, 1, ${NOW})`); // from before they belonged to accounts
  const left = async () => (await db.query("SELECT quiz_id || ' ' || player AS row FROM result ORDER BY 1").all()).map((r) => r.row);
  expect(await results.mine(of("a"), NOW)).toHaveLength(2);
  expect(await results.mine({ userId: "a", old: [["one", "cookie"], ["one", "b"], ["two", "cookie"]] }, NOW)).toHaveLength(3); // another account's row is not had by naming it
  expect(await results.mine({ old: [["one", "b"]] }, NOW)).toEqual([]);
  await results.remove({ userId: "a", quizId: "one", old: [["one", "cookie"], ["one", "b"]] });
  expect(await left()).toEqual(["one b", "two a", "two cookie2"]);
  await results.remove({ old: [] });
  await results.remove(of("a"));
  expect(await left()).toEqual(["one b", "two cookie2"]);
});

test("nobody who took themselves off is put on a board, also when a game was going on, nor an account that is gone", async () => {
  const { db, results } = await tables();
  await db.run(`UPDATE "user" SET "onTop" = false WHERE id = 'a'`);
  await db.run(`UPDATE "user" SET "onTop" = true WHERE id = 'b'`);
  await results.save("one", slides(), [won("a", 900), won("b", 700), won("nobody", 800), won("c", 600)], NOW);
  expect((await results.top("one", NOW)).map((r) => r.name)).toEqual(["Name of b", "Name of c"]);
  await db.run(`DELETE FROM "user" WHERE id = 'b'`);
  expect((await results.top("one", NOW)).map((r) => r.name)).toEqual(["Name of c"]);
});

/** What their online games brought these accounts, each in one game. */
const moves = (d1: Database, by: Record<string, number>, game: string = crypto.randomUUID()) => moveRatings(d1, game, Object.entries(by).map(([userId, by]) => ({ userId, by })), NOW);
const around = async (d1: Database, who: string, from?: number) => (await ladderOf(d1, who, from)).rungs.map((r) => `${r.place} ${r.name} ${r.points}${r.me ? " me" : ""}${r.passed ? " passed" : ""}`);

test("the place among all goes by the rating that online games move: everybody begins with the same, each game adds to what there is by then, and it never falls under nothing", async () => {
  const { db, d1 } = await tables(), place = async (who: string) => { const got = (await ladderOf(d1, who)).rungs.find((r) => r.me); return got && [got.points, got.place]; };
  await db.run(`UPDATE "user" SET "topName" = 'Name of ' || id`);
  expect([await ladderOf(d1, "a"), [...(await ratingsOf(d1, ["a", "nobody"])).values()]]).toEqual([{ rungs: [], of: 0 }, [START, START]]); // never played online
  await moves(d1, { a: 20, b: -5, c: -5, d: -20, nobody: 9 });
  expect([await place("a"), await place("b"), await place("c"), await place("d")]).toEqual([[1020, 1], [995, 2], [995, 2], [980, 4]]);
  await Promise.all(Array.from({ length: 12 }, (_, i) => moves(d1, i % 2 ? { a: 10, d: -3 } : { d: 5, a: -2 }))); // many games that end at once
  expect([await place("a"), await place("d"), (await ratingOf(d1, "a"))!.games]).toEqual([[1068, 1], [992, 4], 13]);
  await moves(d1, { d: -5000 });
  expect(await place("d")).toEqual([0, 4]);
  await moves(d1, { e: 15 });
  expect(await ratingOf(d1, "e")).toEqual({ points: 1015, games: 1, at: NOW });
  // A game counts once, however often its room tells of it: it may have stopped in the middle of its end. Each time it hears the same.
  for (const by of [7, 7, 3]) expect([...(await moves(d1, { b: by, e: -by }, "one game"))].sort()).toEqual([["b", [995, 1002]], ["e", [1015, 1008]]]);
  expect([(await ratingOf(d1, "b"))!.games, (await ratingOf(d1, "e"))!.points]).toEqual([2, 1008]);
  await db.run(`DELETE FROM "user" WHERE id = 'a'`);
  expect(await ladderOf(d1, "a")).toEqual({ rungs: [], of: 0 });
});

test("somebody sees the three above and the one below, and who passed them or was passed in their last game, by the names of the leaderboard and nothing else", async () => {
  const { db, d1 } = await tables();
  await db.run(`UPDATE "user" SET "topName" = 'Name of ' || id`);
  await moves(d1, { a: 50, b: 40, c: 30, d: 20, e: 10, ana: -10 });
  expect(await around(d1, "a")).toEqual(["1 Name of a 1050 me", "2 Name of b 1040"]);
  expect(await around(d1, "e")).toEqual(["2 Name of b 1040", "3 Name of c 1030", "4 Name of d 1020", "5 Name of e 1010 me", "6 Name of ana 990"]);
  // From the second place down to the fourth, and back up.
  await moves(d1, { b: -15 });
  expect([await around(d1, "b", 1040), (await ladderOf(d1, "b", 1040)).was]).toEqual([["1 Name of a 1050", "2 Name of c 1030 passed", "3 Name of b 1025 me", "4 Name of d 1020"], 2]);
  await moves(d1, { d: 15 });
  expect([await around(d1, "d", 1020), (await ladderOf(d1, "d", 1020)).was]).toEqual([["1 Name of a 1050", "2 Name of d 1035 me", "3 Name of c 1030 passed"], 4]);
  expect(Object.keys((await ladderOf(d1, "b")).rungs[0]!).sort()).toEqual(["me", "name", "place", "points"]);
  // Whoever took themselves off, or has no name there, is nobody's neighbour and in no list; they alone see where they would stand.
  await db.run(`UPDATE "user" SET "onTop" = false WHERE id = 'a'`);
  await db.run(`UPDATE "user" SET "topName" = NULL WHERE id = 'c'`);
  expect([await around(d1, "d"), await around(d1, "a"), (await ranking(d1, {})).flatMap((r) => (r.me ? [] : r.name))]).toEqual([["1 Name of d 1035 me", "2 Name of b 1025"], ["1 Name of a 1050 me", "2 Name of d 1035"], ["Name of d", "Name of b", "Name of e", "Name of ana"]]);
  expect(await around(d1, "c")).toEqual(["1 Name of d 1035", "2  1030 me", "3 Name of b 1025"]);
});

test("the ranking is one list with whoever asks in it, by name only where the others see them; somebody without an account has a place too, which only they see", async () => {
  const { db, d1 } = await tables(), list = async (who: { userId?: string; guest?: string }) => (await ranking(d1, who)).map((r) => `${r.place} ${r.name || "-"} ${r.points}${r.me ? " me" : ""}`);
  expect([await list({}), await list({ userId: "a" }), await list({ guest: "g" })]).toEqual([["1 - 1000 me"], ["1 - 1000 me"], ["1 - 1000 me"]]); // nobody has played yet
  await db.run(`UPDATE "user" SET "topName" = 'Name of ' || id`);
  await moves(d1, { a: 30, b: 10, c: -10 });
  expect(await list({ userId: "b" })).toEqual(["1 Name of a 1030", "2 Name of b 1010 me", "3 Name of c 990"]);
  for (const who of [{}, { userId: "d" }, { guest: "g" }]) expect(await list(who)).toEqual(["1 Name of a 1030", "2 Name of b 1010", "3 - 1000 me", "4 Name of c 990"]);
  // A guest's games add up, each once, and never fall under nothing.
  const plays = (by: Record<string, number>, game: string = crypto.randomUUID()) => moveGuests(d1, game, Object.entries(by).map(([guest, by]) => ({ guest, by })), NOW);
  for (const by of [25, 25, 9]) expect([...(await plays({ g: by, h: -by }, "one game"))].sort()).toEqual([["g", [1000, 1025]], ["h", [1000, 975]]]);
  await plays({ g: 15, h: -5000 });
  expect([...(await guestRatingsOf(d1, ["g", "h", "i"]))]).toEqual([["g", 1040], ["h", 0], ["i", START]]);
  expect([await list({ guest: "g" }), (await list({ userId: "a" })).length, (await list({ guest: "h" })).at(-1)]).toEqual([["1 - 1040 me", "2 Name of a 1030", "3 Name of b 1010", "4 Name of c 990"], 3, "4 - 0 me"]);
  // Whoever took themselves off alone sees where they are.
  await db.run(`UPDATE "user" SET "onTop" = false WHERE id = 'a'`);
  expect([await list({ userId: "a" }), await list({ userId: "b" })]).toEqual([["1 - 1030 me", "2 Name of b 1010", "3 Name of c 990"], ["1 Name of b 1010 me", "2 Name of c 990"]]);
  await plays({ even: 10 });
  expect(await list({ guest: "even" })).toEqual(["1 - 1010 me", "1 Name of b 1010", "3 Name of c 990"]); // the same place for the same points
});

test("what somebody won and lost without an account goes to the first that they make, once, and is forgotten where the account has played already, or after 30 days", async () => {
  const { db, d1 } = await tables(), left = async () => (await db.query("SELECT guest FROM guest_rating ORDER BY 1").all()).map((r) => r.guest);
  for (const by of [20, -4]) await moveGuests(d1, crypto.randomUUID(), [{ guest: "g", by }, { guest: "h", by: 40 }], NOW);
  await claimGuest(d1, "a", "g");
  expect([await ratingOf(d1, "a"), await left()]).toEqual([{ points: 1016, games: 2, at: NOW }, ["h"]]);
  for (const guest of ["g", "h", "nobody's"]) await claimGuest(d1, "a", guest);
  expect([(await ratingOf(d1, "a"))!.points, await left()]).toEqual([1016, []]); // better points from elsewhere don't take the place of its own
  await moveGuests(d1, "old", [{ guest: "old", by: 1 }], NOW - 30 * DAY - 1);
  await moveGuests(d1, "new", [{ guest: "new", by: 1 }], NOW - 30 * DAY + HOUR);
  await forgetGuests(d1, NOW);
  expect(await left()).toEqual(["new"]);
});

test("both places are found quickly among very many players", async () => {
  const { db, d1, results } = await tables();
  await db.run(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") SELECT 'u' || n, '', 'u' || n || '@example.com', true, now(), now() FROM generate_series(1, 20000) n`);
  await db.run(`INSERT INTO quiz (id, owner_id, public, questions, data, created_at, updated_at) SELECT 'q' || n, 'ana', 1, 1, '${JSON.stringify(quiz())}', 0, 0 FROM generate_series(1, 9) n`);
  await db.run(`INSERT INTO result (quiz_id, player, user_id, name, score, hits, at) SELECT 'q' || q, 'u' || n, 'u' || n, 'N', 20001 - n, 1, ${NOW} FROM generate_series(1, 20000) n, generate_series(1, 9) q`);
  await db.run(`INSERT INTO rating (user_id, points, games, at, game, was) SELECT 'u' || n, 20001 - n, 1, ${NOW}, '', 1000 FROM generate_series(1, 20000) n`);
  await db.run(`UPDATE "user" SET "topName" = id WHERE id LIKE 'u%'`);
  await db.run("ANALYZE result");
  const began = performance.now();
  const [[here], all] = await Promise.all([results.mine({ ...of("u19999"), quizId: "q3" }, NOW), ladderOf(d1, "u19999", 9)]), low = (await ranking(d1, { userId: "u19999" })).at(-1)!, took = performance.now() - began;
  console.log(`places among 20,000 people with 180,000 results: ${Math.round(took)} ms`);
  expect([here!.place, all.was, all.rungs.map((r) => [r.place, r.points, r.me, r.passed])]).toEqual([19_999, 19_992, [[19_996, 5, false, undefined], [19_997, 4, false, undefined], [19_998, 3, false, undefined], [19_999, 2, true, undefined], [20_000, 1, false, undefined]].map(([place, points, me]) => [place, points, me, (points as number) > 2 ? true : undefined])]);
  expect(low).toEqual({ place: 19_999, name: "u19999", points: 2, me: true });
  expect(took).toBeLessThan(2000);
});

test("nothing is shown or kept for longer than promised", async () => {
  const { db, results } = await tables();
  const end = NOW + KEPT_DAYS * DAY;
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect((await results.mine(of("a"), NOW))[0]!.until).toBe(end);
  await results.sweep(end - 2 * HOUR);
  expect(await results.top("one", end - 1)).toHaveLength(1);
  expect(await results.top("one", end)).toEqual([]);
  await results.save("one", slides(), [won("a", 100)], end); // a best game too old to count gives way to a worse one
  expect((await results.top("one", end)).map((r) => r.score)).toEqual([100]);
  await results.sweep(end + KEPT_DAYS * DAY - HOUR); // an hour later it would be too old
  expect((await db.query("SELECT * FROM result").all())).toEqual([]);
});

test("the site's hourly clock deletes them, also when the rest of its clean-up fails", async () => {
  const { db, d1, results } = await tables();
  await db.run('DROP TABLE "rateLimit"'); // nothing to clean there: an error
  const now = Date.now();
  await results.save("one", slides(), [won("old", 900)], now - KEPT_DAYS * DAY + HOUR / 2);
  await results.save("two", slides(), [won("new", 900)], now - KEPT_DAYS * DAY + 2 * HOUR);
  const said = spyOn(console, "error").mockImplementation(() => {});
  await new Vault({ storage: { setAlarm: async () => {} } } as never, { DB: d1, MEDIA: new Media(d1, "", "") } as never).alarm();
  expect(said).toHaveBeenCalledTimes(1);
  said.mockRestore();
  expect((await db.query("SELECT player FROM result").all())).toEqual([{ player: "new" }]);
});

test("a board starts again when anything in its quiz's questions, answers or points changes, and only then", async () => {
  const { results, quizzes } = await tables();
  const [asked] = slides() as Extract<Slide, { type: "question" }>[];
  const other = (change: Partial<typeof asked>) => ({ ...quiz(), slides: [{ ...asked!, ...change }] });
  let version = 1;
  /** Whether the results from before a change are still there. */
  const stays = async (next: unknown) => {
    await results.save("one", (JSON.parse(now) as { slides: Slide[] }).slides, [won("a", 900)], NOW);
    expect(await results.top("one", NOW)).toHaveLength(1);
    await quizzes.update("one", version++, next);
    now = JSON.stringify(next);
    return (await results.top("one", NOW)).length === 1;
  };
  let now = JSON.stringify(quiz());
  expect(await stays({ ...quiz(), title: t("A better title") })).toBe(true);
  expect(await stays(other({ reference: t("Genesis 6:14") }))).toBe(true);
  expect(await stays(other({ text: { ro: "?", en: "Another one?" } }))).toBe(false);
  expect(await stays(other({ options: [{ text: t("c"), correct: true }, asked!.options[1]!] }))).toBe(false);
  expect(await stays(other({ options: asked!.options.map((o) => ({ ...o, correct: !o.correct })) }))).toBe(false);
  expect(await stays(other({ points: 2000 }))).toBe(false);
  expect(await stays(quiz(60))).toBe(false);
  await results.save("one", slides(20), [won("b", 900)], NOW); // from a game that began before the change
  expect(await results.top("one", NOW)).toEqual([]);
});
