import { describe, expect, test } from "bun:test";
import { collection, compose } from "../scripts/ready/compose";
import { parts, sql } from "../scripts/ready/load";
import { RESURSE_CRESTINE } from "../src/shared/limits";
import { quizSchema } from "../src/shared/quiz";
import { BOOKS, passage } from "../src/worker/bible";
import { Refused } from "../src/worker/quizzes";
import { fill } from "../src/worker/shelf";
import { TOOLS } from "../src/worker/tools";
import { table } from "./database";

const both = (ro: string, en = ro) => ({ ro, en });
const ask = (id: string, text: { ro: string; en: string }, more: object = {}) =>
  ({ type: "question", id, text, options: [{ text: both("Corect", "Right"), correct: true }, { text: both("Greșit", "Wrong") }], ...more });
const DAVID = ask("goliath", both("Cu ce l-a doborât David pe uriaș?", "What did David use to knock the giant down?"), { tags: [both("David"), both("Goliat", "Goliath")], category: "things", reference: both("1 Samuel 17:49-50") });
const SAUL = ask("saul", both("Cine a cântat la harpă?", "Who played the harp?"), { tags: [both("Împăratul Saul", "King Saul"), both("David")], category: "people", reference: both("1 Samuel 16:23") });
const LOVE = ask("love", both("De ce L-a trimis Dumnezeu pe Fiul?", "Why did God send his Son?"), { tags: [both("Dragostea", "Love")], category: "teaching", reference: both("Ev. Ioan 3:15-17", "John 3:15-17") });
const LETTER = ask("letter", both("Ce este păcatul?", "What is sin?"), { tags: [], category: "teaching", reference: both("1 Ioan 3:4; Romani 3:23", "1 John 3:4; Romans 3:23") });
const ONLY_RO = ask("only-ro", both("Câte zile a ținut țara post?", ""), { tags: [both("Postul", "Fasting")] });
const quiz = (title: string, slides: unknown[], more: object = {}) => ({ title: both(title), slides, ...more });

async function shelf() {
  const t = await table();
  const publish = async (q: unknown) => { const { id } = await t.quizzes.create(q); await t.quizzes.publish(id, true); return id; };
  const kings = await publish(quiz("Regi", [DAVID, SAUL], { source: RESURSE_CRESTINE }));
  const letters = await publish(quiz("Ioan", [LOVE, LETTER, ONLY_RO, DAVID]));
  const ids = async (asked: Parameters<typeof t.quizzes.questions>[0]) => (await t.quizzes.questions(asked)).questions.map((q) => q.id).sort();
  const run = (name: string, input: unknown, quizzes = t.quizzes) => { const tool = TOOLS.find((x) => x.name === name)!; return tool.run(quizzes, tool.input.parse(input), "https://x") as Promise<any>; };
  return { ...t, publish, kings, letters, ids, run };
}

describe("the public questions, one by one", () => {
  test("each is given once, however many quizzes have it, with its right answer, verse, tags and source", async () => {
    const { quizzes, ids } = await shelf();
    expect(await ids({})).toEqual(["goliath", "letter", "love", "only-ro", "saul"]);
    const { total, questions, sources } = await quizzes.questions({ words: "uriaș" });
    expect(total).toBe(1);
    expect(questions).toEqual([{ id: "goliath", text: DAVID.text, options: [{ text: both("Corect", "Right"), correct: true }, { text: both("Greșit", "Wrong") }], reference: both("1 Samuel 17:49-50"), category: "things", tags: [both("David"), both("Goliat", "Goliath")], points: 1000, source: "Resurse Creștine" }]);
    expect(sources).toEqual([RESURSE_CRESTINE]);
  });

  test.each([
    [{ words: "uriaș" }, ["goliath"]], [{ words: "URIAS" }, ["goliath"]], [{ words: "giant" }, ["goliath"]], [{ words: "harpa" }, ["saul"]], [{ words: "trimite" }, []],
    [{ tags: ["David"] }, ["goliath", "saul"]], [{ tags: ["goliat"] }, ["goliath"]], [{ tags: ["David", "Goliath"] }, ["goliath"]], [{ tags: ["imparatul saul"] }, ["saul"]], [{ tags: ["Saul"] }, []],
    [{ bible: "1 Samuel" }, ["goliath", "saul"]], [{ bible: "Samuel 17" }, ["goliath"]], [{ bible: "1 Samuel 16-17" }, ["goliath", "saul"]], [{ bible: "John 3" }, ["love"]], [{ bible: "Ioan" }, ["love"]],
    [{ bible: "1 John" }, ["letter"]], [{ bible: "Romans 3:23" }, ["letter"]], [{ bible: "John 3:16" }, ["love"]], [{ bible: "John 3:14" }, []], [{ bible: "John 3:1-15" }, ["love"]], [{ bible: "Ioan 3:18-20" }, []], [{ bible: "1 Samuel 17:1-60" }, ["goliath"]], [{ bible: "John 31" }, []],
    [{ category: "teaching" }, ["letter", "love"]], [{ category: "places" }, []],
    [{ language: "ro" }, ["goliath", "letter", "love", "only-ro", "saul"]], [{ language: "en" }, ["goliath", "letter", "love", "saul"]], [{ language: "ro", words: "giant" }, []], [{ language: "en", words: "giant" }, ["goliath"]],
    [{ words: "David", tags: ["David"], bible: "1 Samuel 17", category: "things", language: "ro" }, ["goliath"]], [{ tags: ["David"], bible: "John" }, []],
    [{ words: "Corect" }, []], [{ words: "id" }, []], [{ words: "xq" }, []],
  ] as const)("%j finds %j", async (asked, found) => {
    expect(await (await shelf()).ids(asked as never)).toEqual([...found]);
  });

  test("in one language it is all in that language", async () => {
    const { quizzes } = await shelf();
    expect((await quizzes.questions({ words: "giant", language: "en" })).questions[0]).toMatchObject({ text: DAVID.text.en, options: [{ text: "Right" }, { text: "Wrong" }], tags: ["David", "Goliath"], reference: "1 Samuel 17:49-50" });
  });

  test("come in pages: all of them, none twice", async () => {
    const { quizzes, publish } = await shelf();
    await publish(quiz("Multe", Array.from({ length: 60 }, (_, i) => ask(`many-${i}`, both(`Întrebarea despre pește ${i}`, `Fish ${i}`)))));
    for (const asked of [{ words: "peste" }, {}]) {
      const seen: string[] = [];
      for (let from: number | undefined = 0, page; from !== undefined; from = page.next) seen.push(...(page = await quizzes.questions({ ...asked, from, count: 13 })).questions.map((q) => q.id));
      expect([seen.length, new Set(seen).size]).toEqual(asked.words ? [60, 60] : [65, 65]);
    }
  });

  test("a search with no result says which part finds what, and what to try; a book that isn't one is refused", async () => {
    const { quizzes } = await shelf();
    const none = await quizzes.questions({ words: "elefant", tags: ["David"] });
    expect(none).toMatchObject({ total: 0, questions: [], try: expect.stringMatching(/words "elefant": 0; tag "David": 2.*list_question_tags/) });
    expect((await quizzes.questions({ words: "elefant" })).try).toContain("Try one word");
    for (const bible of ["Narnia 3", "Jo", "3"]) expect(await quizzes.questions({ bible }).catch((e: Refused) => e.detail)).toContain("is not one book");
  });

  test("never one of a private quiz, nor of one that is no longer public, and only for someone signed in", async () => {
    const { quizzes, by, ids, kings, run, db } = await shelf();
    const secret = ask("secret", both("Taina mea", "My secret"), { tags: [both("David")] });
    const mine = await by("dan").create(quiz("Al lui Dan", [secret, { ...LOVE, text: both("De ce, după Dan?") }]));
    const all = async () => JSON.stringify([await quizzes.questions({ count: 50 }), await quizzes.questions({ words: "taina" }), await quizzes.questions({ tags: ["David"] })]);
    expect(await all()).not.toMatch(/Taina|secret|după Dan/);
    expect(await run("create_quiz", { quiz: quiz("Furt", [{ type: "public", id: "secret" }]) }).catch((e: Refused) => e.detail)).toContain('no public question with the id "secret"');
    await quizzes.publish(kings, false);
    expect(await ids({ tags: ["David"] })).toEqual(["goliath"]); // it is still in the other quiz
    expect((await quizzes.questions({ words: "uriaș" })).questions[0]!.source).toBeUndefined(); // which says no source
    await quizzes.publish(kings, true);
    expect(await ids({ tags: ["David"] })).toEqual(["goliath", "saul"]);
    await quizzes.remove(kings);
    expect(await ids({ tags: ["David"] })).toEqual(["goliath"]);
    // Made public, then private again: gone with it, whatever its owner wrote meanwhile.
    db.query("UPDATE quiz SET public = 1 WHERE id = ?").run(mine.id);
    expect(await all()).toContain("Taina");
    await by("dan").update(mine.id, 1, quiz("Al lui Dan", [ask("new", both("Alta taina"))]));
    expect(await ids({ words: "taina" })).toEqual(["new"]);
    db.query("UPDATE quiz SET public = 0 WHERE id = ?").run(mine.id);
    expect(await all()).not.toMatch(/Taina|Alta/i);
    db.query("DELETE FROM quiz").run();
    expect(db.query("SELECT (SELECT count(*) FROM question_search) + (SELECT count(*) FROM quiz_search) AS n").get()).toEqual({ n: 0 });
    const { Quizzes } = await import("../src/worker/quizzes");
    await expect(new Quizzes({} as D1Database, null).questions({})).rejects.toMatchObject({ fault: "signin" });
  });
});

describe("a quiz made from them", () => {
  const own = { type: "question", text: both("A mea?", "Mine?"), options: [{ text: both("a"), correct: true }, { text: both("b") }] };

  test("has the picked ones whole and the maker's own, and only the picked ones name their source, with link and licence", async () => {
    const { quizzes, run, publish } = await shelf();
    const made = await run("create_quiz", { quiz: quiz("David", [{ type: "public", id: "goliath", points: 2000 }, own, { type: "public", id: "love" }]) });
    expect(made).toMatchObject({ slides: 3, problems: [], public: false });
    const { quiz: saved, version } = await quizzes.get(made.id);
    expect(saved.slides[0]).toMatchObject({ ...DAVID, points: 2000, source: RESURSE_CRESTINE });
    expect([saved.slides[1], saved.slides[2]].map((s) => "source" in s!)).toEqual([false, false]);
    expect(quizSchema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved); // it can be downloaded and imported
    // An assistant that changes the quiz and leaves the source out, or adds one it copied whole, doesn't lose it.
    const { source: _, ...bare } = saved.slides[0] as typeof saved.slides[0] & { source: unknown };
    await run("update_quiz", { id: made.id, version, quiz: { ...saved, slides: [bare, own] } });
    await run("add_slides", { id: made.id, version: version + 1, slides: [SAUL] });
    const after = await quizzes.get(made.id);
    expect(after.quiz.slides.map((s) => s.type === "question" && s.source?.license?.url)).toEqual([RESURSE_CRESTINE.license.url, undefined, RESURSE_CRESTINE.license.url]);
    // Its card names them too, beside the source the maker gave for the rest.
    const id = await publish({ ...after.quiz, source: { name: "Ana", url: "" } });
    expect((await quizzes.list()).find((q) => q.id === id)!.sources).toEqual([{ name: "Ana", url: "" }, RESURSE_CRESTINE]);
    expect((await quizzes.mine()).find((q) => q.id === made.id)!.sources).toEqual([RESURSE_CRESTINE]);
  });

  test("a question is not taken twice, nor one that isn't there", async () => {
    const { run } = await shelf();
    const why = (slides: unknown[]) => run("create_quiz", { quiz: quiz("x", slides) }).then(() => "made", (e: Refused) => e.detail);
    expect(await why([{ type: "public", id: "love" }, own, { type: "public", id: "love" }])).toContain("twice");
    expect(await why([{ type: "public", id: "nope" }])).toContain("search_questions gives the ids");
    const made = await run("create_quiz", { quiz: quiz("x", [{ type: "public", id: "love" }]) });
    expect(await run("add_slides", { id: made.id, version: 1, slides: [{ type: "public", id: "love" }] }).catch((e: Refused) => e.detail)).toContain("twice");
  });
});

describe("the ready quizzes on their way in", () => {
  test("come some at a time, each whole; what is there can be found; stopping and going on adds nothing twice", async () => {
    const { db, d1, quizzes } = await table();
    const made = compose(await collection()).filter((_, i) => i % 45 === 0);
    db.exec(sql(made));
    const n = (what: string) => (db.query(`SELECT count(*) AS n FROM ${what}`).get() as { n: number }).n;
    const whole = new Map(made.map((m) => [m.id, m.quiz.slides.length]));
    expect([n("quiz"), n("ready_part")]).toEqual([0, parts(made).length]);
    let hours = 0;
    for (let before = 0; await fill(d1, 10); hours++) {
      const now = db.query("SELECT id, json_array_length(data, '$.slides') AS n FROM quiz").all() as { id: string; n: number }[];
      expect(now.length).toBeGreaterThanOrEqual(before);
      expect(now.every((q) => whole.get(q.id) === q.n)).toBe(true);
      expect(n("quiz_search")).toBe((before = now.length));
      expect(n("question_search")).toBe((db.query("SELECT count(DISTINCT id) AS n FROM quiz_question").get() as { n: number }).n);
      if (!hours) expect((await quizzes.subjects()).map((s) => s.theme)).toContainValues(["books", "people"]);
      if (hours === 1) db.exec(sql(made)); // the same again, in the middle of it
    }
    expect(hours).toBeGreaterThan(3);
    expect([n("quiz"), n("ready_part")]).toEqual([made.length, 0]);
    expect((await quizzes.list()).map((q) => q.id)).toEqual(made.map((m) => m.id)); // in the order of the list, not as they came
    db.exec(sql(made));
    const before = db.query("SELECT total_changes() AS n").get() as { n: number };
    await fill(d1, 1e9);
    expect((db.query("SELECT total_changes() AS n").get() as { n: number }).n - before.n).toBe(parts(made).length); // only the parts themselves go
  });

  test("every one of the 11,708 questions, and the first quizzes' own, has a category and tags that say the same everywhere", async () => {
    const first = await Promise.all([...new Bun.Glob("content/*.json").scanSync()].map(async (f) => quizSchema.parse(await Bun.file(f).json())));
    const said = new Map<string, string>();
    const { run } = await shelf();
    const listed = await run("list_question_tags", {});
    const names = new Set([...listed.people, ...listed.events, ...listed.topics].map((tag) => JSON.stringify(tag)));
    expect(names.size).toBe(listed.people.length + listed.events.length + listed.topics.length);
    for (const { slides } of [...first, ...compose(await collection()).map((m) => m.quiz)]) for (const s of slides) {
      if (s.type !== "question") continue;
      const about = JSON.stringify([s.category, s.tags]);
      expect([s.id, s.category === undefined || s.tags === undefined]).toEqual([s.id, false]);
      expect([s.id, said.get(s.id!) ?? about]).toEqual([s.id, about]);
      expect([s.id, s.tags!.filter((tag) => !names.has(JSON.stringify(tag)))]).toEqual([s.id, []]); // an assistant can find it by each of them
      said.set(s.id!, about);
      for (const ref of s.reference.en.split(";")) if (ref) expect([ref, passage(ref.replace(/ [–,].*$/, ""))?.books.length]).toEqual([ref, 1]);
    }
    expect(said.size).toBe(11_803);
  });
});

test("a book is known by both its names, by its beginning, and with its number written in letters", () => {
  for (const [ro, en] of BOOKS) for (const name of [ro, en]) expect([name, passage(`${name} 1:1`)]).toEqual([name, { books: [ro], chapters: [1, 1], verses: [1, 1] }]);
  for (const [typed, books] of [["psalmul 23", ["Psalmii"]], ["Psalm 23", ["Psalmii"]], ["I Samuel", ["1 Samuel"]], ["II Regi 3", ["2 Împărați"]], ["1Cor 13", ["1 Corinteni"]], ["Corinthians", ["1 Corinteni", "2 Corinteni"]], ["fapte", ["Faptele Apostolilor"]], ["Song of Solomon 2", ["Cântarea Cântărilor"]], ["iona", ["Iona"]], ["Gen. 3", ["Geneza"]]] as const)
    expect([typed, passage(typed)?.books]).toEqual([typed, [...books]]);
  for (const typed of ["", "Jo", "Narnia", "12", "John x y 3", "4 Samuel"]) expect([typed, passage(typed)]).toEqual([typed, null]);
});
