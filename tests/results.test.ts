import { Database } from "bun:sqlite";
import { expect, mock, spyOn, test } from "bun:test";
import type { Slide } from "../src/shared/quiz";
import { KEPT_DAYS } from "../src/shared/results";
import { Quizzes } from "../src/worker/quizzes";
import { type NewResult, Results } from "../src/worker/results";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;
const t = (s: string) => ({ ro: s, en: s });
const slides = (seconds = 20): Slide[] => [{ type: "question", text: t("?"), showText: true, seconds, points: 1000, reference: t(""), options: [{ text: t("a"), correct: true }, { text: t("b"), correct: false }] }];
const quiz = (seconds = 20) => ({ format: "bible-quiz/1", title: t("Quiz"), description: t(""), slides: slides(seconds) });

/** The parts of D1 used here, over a real SQLite with the site's own tables. */
async function tables() {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  db.run("INSERT INTO user VALUES ('ana')");
  for (const file of ["0002_quizzes", "0005_results", "0007_search", "0013_plays"]) db.run(await Bun.file(`migrations/${file}.sql`).text());
  const bound = (sql: string, values: any[]) => {
    const args = Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]));
    const query = () => db.query(sql);
    const given = /\?\d/.test(sql) ? [args] : values;
    return {
      first: async (column?: string) => { const row = query().get(...given) as any; return column && row ? row[column] : row; },
      all: async () => ({ results: query().all(...given) }),
      run: async () => ({ meta: { changes: query().run(...given).changes } }),
    };
  };
  const prepare = (sql: string) => ({ bind: (...values: any[]) => bound(sql, values), ...bound(sql, []) });
  const d1 = { prepare, batch: (all: { run(): Promise<unknown> }[]) => Promise.all(all.map((s) => s.run())) } as unknown as D1Database;
  for (const id of ["one", "two"]) db.query("INSERT INTO quiz (id, owner_id, public, questions, data, created_at, updated_at) VALUES (?, 'ana', 1, 1, ?, 0, 0)").run(id, JSON.stringify(quiz()));
  return { db, d1, results: new Results(d1), quizzes: new Quizzes(d1, { id: "ana", name: "Ana", email: "ana@example.com", password: true, owner: true }) };
}
const won = (player: string, score: number, hits = 1): NewResult => ({ player, name: `Name of ${player}`, score, hits });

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

test("only a public quiz has a board", async () => {
  const { db, results } = await tables();
  db.run("UPDATE quiz SET public = 0 WHERE id = 'one'");
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect(db.query("SELECT * FROM result").all()).toEqual([]);
});

test("a quiz saved before points were numbers has a board too", async () => {
  const { db, results } = await tables();
  db.query("UPDATE quiz SET data = ? WHERE id = 'one'").run(JSON.stringify(quiz()).replace('"points":1000', '"points":"normal"'));
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect(await results.top("one", NOW)).toHaveLength(1);
});

test("nothing says whose a result is", async () => {
  const { db, results } = await tables();
  await results.save("one", slides(), [won("a", 900)], NOW);
  expect(Object.keys(db.query("SELECT * FROM result").get() as object).sort()).toEqual(["at", "hits", "name", "player", "quiz_id", "score"]);
  expect(Object.keys((await results.top("one", NOW))[0]!).sort()).toEqual(["hits", "name", "score"]);
});

test("a player sees and removes their own results, and nobody else's", async () => {
  const { db, results } = await tables();
  await results.save("one", slides(), [won("a", 900), won("b", 700)], NOW);
  await results.save("two", slides(), [won("a2", 300)], NOW);
  expect(await results.mine([["one", "a"], ["two", "a2"], ["two", "a"], ["one", "nobody"]], NOW)).toHaveLength(2);
  await results.remove([["one", "a"], ["two", "b"]]);
  expect(db.query("SELECT quiz_id, player FROM result ORDER BY quiz_id").values()).toEqual([["one", "b"], ["two", "a2"]]);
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
  expect(db.query("SELECT * FROM result").all()).toEqual([]);
});

test("the site's hourly clock deletes them, also when the rest of its clean-up fails", async () => {
  mock.module("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: unknown, protected env: unknown) {} } }));
  const { Vault } = await import("../src/worker/vault");
  const { db, d1, results } = await tables(); // with no table of accounts to clean
  const now = Date.now();
  await results.save("one", slides(), [won("old", 900)], now - KEPT_DAYS * DAY + HOUR / 2);
  await results.save("two", slides(), [won("new", 900)], now - KEPT_DAYS * DAY + 2 * HOUR);
  const said = spyOn(console, "error").mockImplementation(() => {});
  await new Vault({ storage: { setAlarm: async () => {} } } as never, { DB: d1 } as never).alarm();
  expect(said).toHaveBeenCalledTimes(1);
  said.mockRestore();
  expect(db.query("SELECT player FROM result").values()).toEqual([["new"]]);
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
