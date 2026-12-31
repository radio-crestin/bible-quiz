import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import type { Slide } from "../src/shared/quiz";
import { KEPT_DAYS, countedAlone } from "../src/shared/results";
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
  const { db, d1, quizzes } = await table();
  for (const id of ["one", "two"]) await (await db.query("INSERT INTO quiz (id, owner_id, public, questions, data, created_at, updated_at) VALUES (?, 'ana', 1, 1, ?, 0, 0)").run(id, JSON.stringify(quiz())));
  return { db, d1, results: new Results(d1), quizzes };
}
const won = (player: string, score: number, hits = 1): NewResult => ({ player, name: `Name of ${player}`, score, hits, alone: false });

test("the board is by points, with one row for each player: their best game", async () => {
  const { results } = await tables();
  await results.save("one", slides(), [won("a", 900), won("b", 700)], NOW - DAY);
  await results.save("one", slides(), [won("b", 950), won("a", 500), won("c", 500)], NOW);
  expect((await results.top("one", NOW)).map((r) => [r.name, r.score])).toEqual([["Name of b", 950], ["Name of a", 900], ["Name of c", 500]]);
  await results.save("one", slides(), [won("e", 100), won("d", 100)], NOW); // a tie keeps the game's order
  expect((await results.top("one", NOW)).slice(-2).map((r) => r.name)).toEqual(["Name of e", "Name of d"]);
  // Every row on the public list is where its own player is told it is.
  const mine = await results.mine(["a", "b", "c", "d", "e"].map((p) => ["one", p]), NOW);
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
  expect(await results.mine([["one", "a"]], NOW)).toMatchObject([{ score: 700, alone: false }]);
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

test("nothing says whose a result is", async () => {
  const { db, results } = await tables();
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect(Object.keys((await db.query("SELECT * FROM result").get()) as object).sort()).toEqual(["alone", "at", "hits", "name", "player", "quiz_id", "score"]);
  expect(Object.keys((await results.top("one", NOW))[0]!).sort()).toEqual(["alone", "hits", "name", "score"]);
});

test("a player sees and removes their own results, and nobody else's", async () => {
  const { db, results } = await tables();
  await results.save("one", slides(), [won("a", 900), won("b", 700)], NOW);
  await results.save("two", slides(), [won("a2", 300)], NOW);
  expect(await results.mine([["one", "a"], ["two", "a2"], ["two", "a"], ["one", "nobody"]], NOW)).toHaveLength(2);
  await results.remove([["one", "a"], ["two", "b"]]);
  expect((await db.query("SELECT quiz_id, player FROM result ORDER BY quiz_id").all())).toEqual([{ quiz_id: "one", player: "b" }, { quiz_id: "two", player: "a2" }]);
});

test("nothing is shown or kept for longer than promised", async () => {
  const { db, results } = await tables();
  const end = NOW + KEPT_DAYS * DAY;
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect((await results.mine([["one", "a"]], NOW))[0]!.until).toBe(end);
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
