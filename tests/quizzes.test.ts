import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { Quizzes, Refused } from "../src/worker/quizzes";

const viewer = { id: "ana", name: "Ana", owner: true };
const t = (s: string) => ({ ro: s, en: s });
const quiz = (title: string, slides: unknown[] = [{ type: "question", text: t("?"), options: [{ text: t("a"), correct: true }, { text: t("b") }] }]) => ({ title: t(title), slides });

/** D1's part that is used here, over a real SQLite, with a moment between statements for someone else to act in. */
async function table() {
  const db = new Database(":memory:");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  db.run(await Bun.file("migrations/0002_quizzes.sql").text());
  db.run(await Bun.file("migrations/0004_search.sql").text());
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
  return { quizzes: new Quizzes({ prepare } as unknown as D1Database, viewer), right: (when: RegExp, act: () => Promise<unknown>) => void (meanwhile = { when, act }) };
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
