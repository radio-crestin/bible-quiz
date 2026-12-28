import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { sql } from "../scripts/ready/load";
import { quizProblems } from "../src/shared/check";
import { quizSchema } from "../src/shared/quiz";
import { Quizzes, Refused } from "../src/worker/quizzes";

const viewer = { id: "ana", name: "Ana", email: "ana@example.com", password: true, owner: true };
const t = (s: string) => ({ ro: s, en: s });
const quiz = (title: string, slides: unknown[] = [{ type: "question", text: t("?"), options: [{ text: t("a"), correct: true }, { text: t("b") }] }]) => ({ title: t(title), slides });

/** D1's part that is used here, over a real SQLite, with a moment between statements for someone else to act in. */
async function table() {
  const db = new Database(":memory:");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  db.run(await Bun.file("migrations/0002_quizzes.sql").text());
  db.run(await Bun.file("migrations/0006_search.sql").text());
  let meanwhile: { when: RegExp; act: () => Promise<unknown> } | null = null;
  const run = async <T>(sql: string, read: () => T): Promise<T> => {
    const other = meanwhile;
    if (!other?.when.test(sql)) return read();
    meanwhile = null;
    const done = read();
    await other.act();
    return done;
  };
  const prepare = (sql: string) => ({
    bind: (...values: any[]) => ({
      first: () => run(sql, () => db.query(sql).get(...values)),
      all: () => run(sql, () => ({ results: db.query(sql).all(...values) })),
      run: () => run(sql, () => ({ meta: { changes: db.query(sql).run(...values).changes } })),
    }),
  });
  const batch = async (some: { run: () => Promise<unknown> }[]) => { for (const one of some) await one.run(); };
  return { db, quizzes: new Quizzes({ prepare, batch } as unknown as D1Database, viewer), right: (when: RegExp, act: () => Promise<unknown>) => void (meanwhile = { when, act }) };
}

test("a save answers with what it wrote, not with what someone else wrote right after it", async () => {
  const { quizzes, right } = await table();
  const { id } = await quizzes.create(quiz("First"));
  right(/^UPDATE/, () => quizzes.update(id, 2, quiz("Theirs")));
  expect(await quizzes.update(id, 1, quiz("Mine"))).toMatchObject({ version: 2, quiz: { title: t("Mine") } });
  expect(await quizzes.get(id)).toMatchObject({ version: 3, quiz: { title: t("Theirs") } });
});

test("a quiz made public is a new version, so an unfinished one saved meanwhile cannot slip into the list", async () => {
  const { quizzes, right } = await table();
  const { id } = await quizzes.create(quiz("First"));
  right(/^SELECT/, () => quizzes.publish(id, true));
  expect(await quizzes.update(id, 1, quiz("Empty", [])).catch((e) => e)).toBeInstanceOf(Refused);
  expect(await quizzes.get(id)).toMatchObject({ version: 2, public: true, problems: [] });
});

describe("search", () => {
  const about = (ro: string, en: string, question: string, option: string, keyword: string) => ({
    title: { ro, en }, keywords: [t(keyword)],
    slides: [{ type: "question", text: t(question), options: [{ text: t(option), correct: true }, { text: t("altceva") }], reference: t("Geneza 3:1") }],
  });
  async function shelf() {
    const { quizzes } = await table();
    const make = async (quiz: unknown) => (await quizzes.publish((await quizzes.create(quiz)).id, true)).id;
    return {
      quizzes,
      flood: await make(about("Potopul", "The Flood", "Câte zile a ținut ploaia peste țară?", "Patruzeci", "Noe")),
      signs: await make(about("Minunile lui Isus", "The miracles of Jesus", "Unde a fost nunta?", "Cana", "Crăciun")),
      ids: async (typed: string) => (await quizzes.search(typed)).map((q) => q.id),
    };
  }

  test("finds a title, a keyword and a word inside a question, in both languages, with or without Romanian letters", async () => {
    const { ids, flood, signs } = await shelf();
    for (const typed of ["potopul", "POTOP", "flood", "noe", "ploaia", "țară", "tara", "ţară", "câte zile", "cate zile"]) expect([typed, await ids(typed)]).toEqual([typed, [flood]]);
    for (const typed of ["craciun", "Crăciun", "Cra\u0306ciun", "miracles", "minune", "nunta isus"]) expect([typed, await ids(typed)]).toEqual([typed, [signs]]);
    expect((await ids("geneza 3")).sort()).toEqual([flood, signs].sort());
  });

  test("never finds a quiz by an option, and its cards have no options", async () => {
    const { ids, quizzes } = await shelf();
    expect([await ids("patruzeci"), await ids("cana"), await ids("altceva")]).toEqual([[], [], []]);
    expect(JSON.stringify(await quizzes.search("potopul"))).not.toMatch(/correct|options|Patruzeci|Câte zile/);
  });

  test("whatever is typed is only words", async () => {
    const { ids, flood } = await shelf();
    for (const typed of ["", "   ", '"', "*", "title:x", "NEAR(", "' OR 1=1 --"]) expect(await ids(typed)).toEqual([]);
    expect(await ids('pot"opul* '.replace('"', ""))).toEqual([flood]);
  });

  test("a quiz is found by what it says now, and only while it is public", async () => {
    const { ids, quizzes, flood } = await shelf();
    const { version } = await quizzes.get(flood);
    await quizzes.update(flood, version, about("Corabia", "The Ark", "?", "a", "Noe"));
    expect([await ids("potopul"), await ids("corabia")]).toEqual([[], [flood]]);
    await quizzes.publish(flood, false);
    expect(await ids("corabia")).toEqual([]);
    await quizzes.publish(flood, true);
    await quizzes.remove(flood);
    expect(await ids("corabia")).toEqual([]);
  });
});

describe("the public list", () => {
  const of = (title: string, theme?: string, about?: string) => ({ ...quiz(title), ...(theme && { theme }), ...(about && { about: { ro: about, en: `${about} (en)` } }) });
  async function shelf() {
    const { quizzes } = await table();
    for (const q of [of("Bun venit"), of("Geneza 1", "books", "Geneza"), of("Geneza 2", "books", "Geneza"), of("Rut", "books", "Rut"), of("Moise", "people", "Moise")])
      await quizzes.publish((await quizzes.create(q)).id, true);
    await quizzes.create(of("Ascuns", "books", "Iov"));
    return quizzes;
  }
  const names = (some: { title: { ro: string } }[]) => some.map((q) => q.title.ro).sort();

  test("comes a page at a time, by theme, or by one book, person, event or topic", async () => {
    const quizzes = await shelf();
    const pages = [await quizzes.list({ count: 2 }), await quizzes.list({ from: 2, count: 2 }), await quizzes.list({ from: 4, count: 2 })];
    expect(pages.map((p) => p.length)).toEqual([2, 2, 1]);
    expect(names(pages.flat())).toEqual(names(await quizzes.list()));
    expect(names(await quizzes.list({ theme: "books" }))).toEqual(["Geneza 1", "Geneza 2", "Rut"]);
    expect(names(await quizzes.list({ theme: "books", about: "Geneza" }))).toEqual(["Geneza 1", "Geneza 2"]);
    expect(await quizzes.list({ theme: "people", about: "Geneza" })).toEqual([]);
    for (const odd of [{ from: NaN, count: NaN }, { from: -5, count: -1 }, { count: 1e9 }]) expect((await quizzes.list(odd)).length).toBeGreaterThan(0);
  });

  test("says what there is to choose from: only what is public", async () => {
    const quizzes = await shelf();
    const subjects = (await quizzes.subjects()).map((s) => [s.theme, s.about?.ro ?? null, s.about?.en ?? null, s.count]);
    expect(subjects.sort()).toEqual([[null, null, null, 1], ["books", "Geneza", "Geneza (en)", 2], ["books", "Rut", "Rut (en)", 1], ["people", "Moise", "Moise (en)", 1]].sort());
  });

  test("a search keeps to the theme chosen", async () => {
    const quizzes = await shelf();
    expect(names(await quizzes.search("geneza"))).toEqual(["Geneza 1", "Geneza 2"]);
    expect(names(await quizzes.search("geneza", "books"))).toEqual(["Geneza 1", "Geneza 2"]);
    expect(await quizzes.search("geneza", "people")).toEqual([]);
  });
});

test("a search for a name or a chapter starts with the quizzes that are just that, in their order", async () => {
  const { quizzes } = await table();
  const of = (ro: string, en: string, keyword = "x") => ({ ...quiz(ro), title: { ro, en }, theme: "books", keywords: [t(keyword)] });
  for (const q of [of("1 Ioan 3", "1 John 3", "Ioan 3"), of("Ioan 13", "John 13", "Ioan 3"), of("Ioan 1 (2)", "John 1 (2)", "Ioan 3"), of("Ioan 3–4", "John 3–4"), of("Ioan 2–3", "John 2–3"), of("1 Samuel 16–17", "1 Samuel 16–17"), of("1 Samuel 7", "1 Samuel 7", "17"), of("Psalmii 21–25", "Psalms 21–25"), of("Filipeni 1", "Philippians 1"), of("Filimon 1", "Philemon 1"), of("Ioan Botezătorul", "John the Baptist", "Ioan Ioan")])
    await quizzes.publish((await quizzes.create(q)).id, true);
  const all = (await quizzes.list()).map((q) => q.title.ro);
  const first = async (typed: string, n: number) => (await quizzes.search(typed)).slice(0, n).map((q) => q.title.ro);
  const inOrder = (...names: string[]) => all.filter((x) => names.includes(x));
  for (const typed of ["Ioan 3", "ioan 3:16", "John 3", "JOHN  3, 16"]) expect([typed, await first(typed, 2)]).toEqual([typed, inOrder("Ioan 3–4", "Ioan 2–3")]);
  for (const typed of ["1 Samuel 17", "1samuel 17"]) expect([typed, await first(typed, 1)]).toEqual([typed, ["1 Samuel 16–17"]]);
  for (const typed of ["1 Ioan 3", "1 John 3"]) expect(await first(typed, 1)).toEqual(["1 Ioan 3"]);
  for (const typed of ["Psalmul 23", "psalm 23", "Psalmii 23"]) expect([typed, await first(typed, 1)]).toEqual([typed, ["Psalmii 21–25"]]);
  expect(await first("Filimon 1", 1)).toEqual(["Filimon 1"]);
  expect(await first("Ioan", 4)).toEqual(inOrder("Ioan 13", "Ioan 1 (2)", "Ioan 3–4", "Ioan 2–3"));
});

describe("the ready quizzes", () => {
  test("one that the site's owner deleted does not come back with the next deploy", async () => {
    const { db, quizzes } = await table();
    const made = (id: string) => ({ id, questions: [], quiz: quizSchema.parse(quiz(id)) });
    db.run(sql([made("rc-one"), made("rc-two")]));
    await quizzes.remove("rc-one");
    db.run(sql([made("rc-one"), made("rc-two"), made("rc-three")]));
    expect((await quizzes.list()).map((q) => q.id)).toEqual(["rc-two", "rc-three"]);
  });
});

test("the ready quizzes online are those in content/, but for one the site's owner has changed or deleted", async () => {
  const db = new Database(":memory:");
  const migrations = readdirSync("migrations").sort();
  for (const file of migrations) {
    if (file.startsWith("0004")) db.run("UPDATE quiz SET data = '{\"mine\":1}', updated_at = 5 WHERE id = 'exodus'; DELETE FROM quiz WHERE id = 'prophets'");
    db.exec(await Bun.file(`migrations/${file}`).text());
  }
  const online = Object.fromEntries(db.query<{ id: string; data: string }, []>("SELECT id, data FROM quiz WHERE public = 1").all().map((r) => [r.id, JSON.parse(r.data)]));
  expect(online.exodus).toEqual({ mine: 1 });
  expect(online).not.toHaveProperty("prophets");
  for (const file of readdirSync("content").filter((f) => f.endsWith(".json"))) {
    const id = file.replace(/^\d+-|\.json$/g, "");
    if (id === "exodus" || id === "prophets") continue;
    const quiz = quizSchema.parse(await Bun.file(`content/${file}`).json());
    expect(online[id]).toEqual(quiz);
    expect(quizProblems(quiz)).toEqual([]);
  }
});
