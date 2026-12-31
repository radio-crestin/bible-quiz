import { describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { collection } from "../scripts/quizzes/compose";
import { pretendBible } from "../scripts/local/pretend-bible";
import { BOOKS, chaptersIn, placesOf } from "../src/shared/bible";
import { RESURSE_CRESTINE } from "../src/shared/limits";
import { Admin } from "../src/worker/admin";
import { named, seek } from "../src/worker/seek";
import { bringRomanian, chapterIn, missingIn, placeOf, putEnglish } from "../src/worker/verses";
import { table } from "./database";

setDefaultTimeout(60_000);
const both = (ro: string, en = ro) => ({ ro, en });
const about = (id: string, reference: string, more: object = {}) => ({ type: "question", id, text: both(`Întrebarea ${id}?`, `Question ${id}?`), tags: [], reference: both(reference), options: [{ text: both("Da"), correct: true }, { text: both("Nu", "No") }], ...more });
const CHAPTERS = BOOKS.reduce((sum, _, book) => sum + chaptersIn(book), 0);
/** Made-up verses: the Bible's own words stand in no test. */
const say = (db: Awaited<ReturnType<typeof table>>["db"], lang: string, [book, chapter, verse]: [number, number, number], said: string) => db.query("INSERT INTO verse (lang, at, said) VALUES (?, ?, ?)").run(lang, placeOf(book, chapter, verse), said);

describe("the Bible in the database", () => {
  test("in English every book, chapter and verse is there, and is written again only where a word changed", async () => {
    const { d1, db } = await table();
    expect((await missingIn(d1, "en")).length).toBe(CHAPTERS);
    expect([await putEnglish(d1), await missingIn(d1, "en"), await putEnglish(d1)]).toEqual([true, [], false]);
    expect(await db.query("SELECT count(*) AS n FROM verse").get()).toEqual({ n: 31_102 });
    expect((await chapterIn(d1, "en", 42, 3))!.verses[15]).toEqual([16, "For God so loved the world that He gave His one and only Son, that everyone who believes in Him shall not perish but have eternal life."]);
    expect([(await chapterIn(d1, "en", 18, 150))!.verses.length, (await chapterIn(d1, "en", 42, 5))!.verses[3], await chapterIn(d1, "ro", 42, 3)]).toEqual([6, [4, ""], null]);
    await db.run("UPDATE verse SET said = 'other' WHERE at = 43003016; UPDATE site SET value = 'before' WHERE key = 'bible'");
    expect([await putEnglish(d1), (await chapterIn(d1, "en", 42, 3))!.verses[15]![1].slice(0, 7)]).toEqual([true, "For God"]);
  });

  test("the Romanian one comes once, all of it, also when two sites bring it and the other side is busy or fails; nobody is asked again", async () => {
    const { d1, db } = await table(), other = pretendBible(), waits: number[] = [];
    const log = spyOn(console, "error").mockImplementation(() => {});
    let n = 0;
    const ask = (url: string, init: RequestInit) => {
      n++;
      if (n % 10 === 3) return Promise.resolve(new Response("", { status: 429, headers: { "retry-after": "4" } }));
      if (n === 5) return Promise.resolve(new Response("", { status: 500 }));
      if (n === 6) return Promise.reject(new Error("no way there"));
      return fetch(url, init);
    };
    const wait = async (ms: number) => void waits.push(ms);
    try {
      await Promise.all([bringRomanian(d1, other.url.origin, { ask, wait }), bringRomanian(d1, other.url.origin, { ask, wait })]);
      expect([await missingIn(d1, "ro"), waits.includes(4000), n < 400]).toEqual([[], true, true]);
      expect(await db.query("SELECT count(*) AS n FROM verse").get()).toEqual({ n: 31_102 });
      expect((await chapterIn(d1, "ro", 18, 119))!.verses.at(-1)).toEqual([176, "Cuvintele versetului 176 din capitolul 119, cartea Psalmii"]);
      expect(log.mock.calls.length).toBeLessThanOrEqual(3); // not a line for each try
      const before = n;
      await bringRomanian(d1, other.url.origin, { ask, wait });
      await db.run("DELETE FROM verse WHERE at / 1000 = 43003");
      await bringRomanian(d1, other.url.origin, { ask, wait, going: () => false });
      expect([n, (await missingIn(d1, "ro")).length]).toEqual([before, 1]);
    } finally {
      log.mockRestore();
      await other.stop(true);
    }
  });

  test("the database reads a question's verses as the pages do, for every ready question", async () => {
    const { d1, db } = await table(), all = [...new Set((await collection()).flatMap(({ refs }) => refs.flatMap((r) => [`xqx ${r.ro} xqx`, `xqx ${r.en} xqx`])))];
    const rows = await db.query<{ refs: string; at: string | null }>("SELECT refs, (SELECT string_agg(chapter || ':' || first || '-' || last, ',' ORDER BY chapter, first, last) FROM places(refs) WHERE chapter % 1000 > 0) AS at FROM unnest(?::text[]) AS refs").all(all);
    const wrong = rows.filter(({ refs, at }) => {
      const want = placesOf(refs.replaceAll("xqx", "")).flatMap(({ book, chapter, last, verses }) => verses.length
        ? verses.flatMap(([a, b]) => Array.from({ length: b[0] - a[0] + 1 }, (_, i) => [a[0] + i, i ? 1 : a[1], a[0] + i === b[0] ? b[1] : 999]))
          .map(([c, a, b]) => [(book + 1) * 1000 + c!, a!, b!])
        : Array.from({ length: (last ?? chapter) - chapter + 1 }, (_, i) => [(book + 1) * 1000 + chapter + i, 1, 999]));
      return (at ?? "") !== [...new Set(want.sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!).map(([c, a, b]) => `${c}:${a}-${b}`))].join(",");
    });
    expect([rows.length > 5000, wrong]).toEqual([true, []]);
    void d1;
  });
});

describe("questions by the words of their verses", () => {
  async function site() {
    const t = await table();
    const ready = [about("w1", "Matei 13:39"), about("w2", "Matei 13:30-40; Marcu 1:1"), about("w3", "Matei 13:38"), about("w4", "Matei 14"), about("w5", "Ioan 2:1", { text: both("Ce s-a sfârșit la nuntă?", "What ran out at the wedding?") }), about("w6", "Marcu")];
    const { id } = await t.quizzes.create({ title: both("Toate"), slides: ready, source: RESURSE_CRESTINE });
    await t.quizzes.publish(id, true);
    await say(t.db, "ro", [39, 13, 39], "secerișul este sfârșitul veacului");
    await say(t.db, "en", [39, 13, 39], "the harvest is the end of the age");
    await say(t.db, "ro", [39, 13, 38], "țarina este lumea");
    const ids = async (subject: Parameters<typeof seek>[1], not: string[] = []) => (await seek(t.d1, subject, 50, not)).map((q) => q.id).sort();
    return { ...t, id, ids };
  }

  test("a word that only a verse has leads to the questions on that verse, with and without Romanian letters, in either language", async () => {
    const { ids } = await site();
    for (const word of ["seceriș", "seceris", "SECERIȘUL", "harvest"]) expect([word, await ids({ words: [word] })]).toEqual([word, ["w1", "w2"]]);
    for (const word of ["sfârșit", "sfarsit"]) expect([word, await ids({ words: [word] })]).toEqual([word, ["w1", "w2", "w5"]]);
    expect([await ids({ words: ["sfârșitul veacului"] }), await ids({ words: ["țarină"] }), await ids({ words: ["nimic"] }), await ids({ words: ["xqx", "'", "a | b"] }), await ids({})]).toEqual([["w1", "w2"], ["w2", "w3"], [], [], []]);
  });

  test("a place brings the questions on its verses, then those a few verses away, and no others; what has more in common comes before, and what was taken out stays away", async () => {
    const { d1, ids } = await site();
    expect((await seek(d1, { passages: ["Matthew 13:38"] }, 50)).map((q) => q.id).sort((a, b) => (a === "w1" ? 1 : b === "w1" ? -1 : a < b ? -1 : 1))).toEqual(["w2", "w3", "w1"]);
    expect((await seek(d1, { passages: ["Matthew 13:38"] }, 50)).at(-1)!.id).toBe("w1");
    expect([await ids({ passages: ["Matthew 13:20"] }), await ids({ passages: ["Matei 13:45-50"] }), await ids({ passages: ["Matthew 14"] }), await ids({ passages: ["Mark"] }), await ids({ passages: ["Hamlet 3"] })]).toEqual([[], ["w2"], ["w4"], ["w2", "w6"], []]);
    expect((await seek(d1, { passages: ["Matthew 13"], words: ["lumea"] }, 1))[0]!.id).toMatch(/w[23]/);
    expect(await ids({ passages: ["Matthew 13"] }, ["w1", "w3"])).toEqual(["w2"]);
  });

  test("a quiz that is private, or waits for approval, lends no question, by its verses or its name; nor does one that is public no more", async () => {
    const { by, quizzes, d1, db, id, ids } = await site(), dan = by("dan");
    const his = await dan.create({ title: both("Tabăra"), description: both("seceriș"), slides: [about("mine", "Matei 13:39")] });
    for (const step of [async () => {}, () => dan.share(his.id, true)]) {
      await step();
      expect([await ids({ words: ["seceriș"] }), await named(d1, "Tabara")]).toEqual([["w1", "w2"], null]);
    }
    await new Admin(d1).approve(his.id, his.version);
    expect([await ids({ words: ["seceriș"] }), (await named(d1, "tabăra"))!.asks]).toEqual([["mine", "w1", "w2"], ["mine"]]);
    await dan.share(his.id, false);
    await quizzes.publish(id, false);
    expect([await ids({ words: ["seceriș"] }), await named(d1, "Tabăra"), await db.query("SELECT * FROM question_verse").all()]).toEqual([[], null, []]);
  });

  test("the name, keywords and description of a public quiz bring the questions it asks, each once", async () => {
    const { quizzes, d1, ids } = await site();
    const { id } = await quizzes.create({ title: both("Revelion"), slides: [about("w3", "Matei 13:38"), about("w9", "Iov 1:1")], source: RESURSE_CRESTINE });
    await quizzes.publish(id, true);
    expect(await ids({ words: ["revelion"] })).toEqual(["w3", "w9"]);
    expect((await seek(d1, { words: ["revelion"], passages: ["Matthew 13:38", "Matthew 13"] }, 50)).filter((q) => q.id === "w3").length).toBe(1);
  });
});
