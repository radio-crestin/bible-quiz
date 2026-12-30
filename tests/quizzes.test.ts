import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { first } from "../scripts/quizzes/load";
import { quizSchema } from "../src/shared/quiz";
import { Refused } from "../src/worker/quizzes";
import { putReady } from "../src/worker/shelf";
import { table } from "./database";

setDefaultTimeout(30_000); // each test has a PostgreSQL database of its own, and the machine may be busy

const t = (s: string) => ({ ro: s, en: s });
const quiz = (title: string, slides: unknown[] = [{ type: "question", text: t("?"), options: [{ text: t("a"), correct: true }, { text: t("b") }] }]) => ({ title: t(title), slides });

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

test("a ready quiz goes by the number of its words, also after its owner took it off the public list and put it on again; a time set by hand stays", async () => {
  const { quizzes, db } = await table();
  const { id } = await quizzes.create(quiz("Ready", [{ type: "question", text: t("?"), seconds: 25, options: [{ text: t("a"), correct: true }, { text: t("b") }] }]));
  const seconds = async () => (await quizzes.get(id)).quiz.slides.map((s) => (s as { seconds?: number }).seconds);
  expect(await seconds()).toEqual([25]);
  await db.query("UPDATE quiz SET owner_id = NULL WHERE id = ?1").run(id);
  expect(await seconds()).toEqual([undefined]);
  await quizzes.publish(id, true);
  await quizzes.publish(id, false);
  expect(await seconds()).toEqual([undefined]);

  const ready = await quizzes.get(id);
  await quizzes.update(id, ready.version, { ...ready.quiz, slides: ready.quiz.slides.map((s) => ({ ...s, seconds: 40 })) });
  await quizzes.publish(id, true);
  expect(await seconds()).toEqual([40]);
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
    expect(await quizzes.remove(flood)).toBe(true);
    expect(await quizzes.remove((await quizzes.create(about("Alta", "Other", "?", "a", "x"))).id)).toBe(false); // not in the list, which then need not be read again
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
  const made = (id: string) => ({ id, quiz: quizSchema.parse(quiz(id)) });

  test("one that the site's owner deleted does not come back with the next version", async () => {
    const { d1, quizzes } = await table();
    await putReady(d1, [made("rc-one"), made("rc-two")]);
    await quizzes.remove("rc-one");
    await putReady(d1, [made("rc-one"), made("rc-two"), made("rc-three")]);
    expect((await quizzes.list()).map((q) => q.id)).toEqual(["rc-two", "rc-three"]);
  });

  test("the first ones are those in content/, but for one the site's owner has changed or deleted", async () => {
    const { d1, quizzes } = await table();
    const all = await first();
    expect(all.length).toBeGreaterThanOrEqual(12);
    await putReady(d1, all);
    const { version, quiz: was } = await quizzes.get("exodus");
    await quizzes.update("exodus", version, { ...was, title: t("Al meu") });
    await quizzes.remove("prophets");
    const newer = all.map((r) => ({ ...r, quiz: { ...r.quiz, title: { ro: `${r.quiz.title.ro} 2`, en: `${r.quiz.title.en} 2` } } }));
    expect(await putReady(d1, newer)).toBe(true);
    expect(await putReady(d1, newer)).toBe(false); // they are there already
    const online = new Map((await quizzes.list()).map((q) => [q.id, q]));
    expect(online.get("exodus")!.title).toEqual(t("Al meu"));
    expect(online.has("prophets")).toBe(false);
    for (const { id, quiz } of newer) if (id !== "exodus" && id !== "prophets") expect((await quizzes.get(id)).quiz).toEqual(quiz);
    expect([...online.keys()]).toEqual(all.map((r) => r.id).filter((id) => id !== "prophets")); // in their own order
    expect((await quizzes.get("christmas")).version).toBe(2); // whoever has the page open with the old one is told
  });
});

test("letters that the database has no place for are left out, and the quiz is kept and found", async () => {
  const { quizzes } = await table();
  const { id } = await quizzes.create(quiz("Noe\0 și \ud800 corabia"));
  await quizzes.publish(id, true);
  expect((await quizzes.get(id)).quiz.title.ro).toBe("Noe și \ufffd corabia");
  expect((await quizzes.search("corabia\0")).map((q) => q.id)).toEqual([id]);
});
