import { describe, expect, test } from "bun:test";
import { collection } from "../scripts/quizzes/compose";
import { BOOKS, chaptersIn, isMeant, isPlace, nameOf, placesIn, placesInWhy, placesOf } from "../src/shared/bible";
import { chapters } from "../src/worker/chapters";

const named = (words: string) => placesOf(words).map((p) => nameOf(p, "en"));

test.each([
  ["Ioan 3:16", ["John 3:16"]], ["John 3:16-18", ["John 3:16-18"]], ["ioan 3, 16", ["John 3:16"]], ["Ioan 3,16", ["John 3:16"]], ["Ioan 3.16", ["John 3:16"]], ["Ev. Ioan 3:15–17", ["John 3:15-17"]],
  ["Daniel 6:10,16", ["Daniel 6:10,16"]], ["1 Samuel 10:1,19-24", ["1 Samuel 10:1,19-24"]], ["Exodul 7:14-12:30", ["Exodus 7:14-12:30"]],
  ["Ioan 3:16, 1 Ioan 4:9", ["John 3:16", "1 John 4:9"]], ["Ioan 3:16; 5:8", ["John 3:16", "John 5:8"]], ["1 John 3:4; Romans 3:23", ["1 John 3:4", "Romans 3:23"]], ["Ioan 3:16; Ioan 3:18", ["John 3:16,18"]],
  ["Iov 42:17 – Psalmii 1:1", ["Job 42:17", "Psalms 1:1"]], ["Tit 3:15 – Filimon 1:1", ["Titus 3:15", "Philemon 1:1"]],
  ["2 Împărați 4", ["2 Kings 4"]], ["1 Samuel 16-18", ["1 Samuel 16-18"]], ["Psalmul 23", ["Psalms 23"]], ["Ps. 23:1", ["Psalms 23:1"]], ["Iuda 5", ["Jude 1:5"]], ["2 Ioan 9-11", ["2 John 1:9-11"]],
  ["I Corinteni 13:4", ["1 Corinthians 13:4"]], ["1Cor. 13:4", ["1 Corinthians 13:4"]], ["Faptele Apostolilor 2:4", ["Acts 2:4"]], ["Fapte 2:4", ["Acts 2:4"]], ["Song of Solomon 2:1", ["Song of Songs 2:1"]], ["Plângerile 3:22", ["Lamentations 3:22"]],
  ["Mt 5:3", ["Matthew 5:3"]], ["Mt. 5:3-10", ["Matthew 5:3-10"]], ["Lc 2:10", ["Luke 2:10"]], ["Jn 3:16", ["John 3:16"]], ["Is. 53:5", ["Isaiah 53:5"]], ["1 Pt 2:9", ["1 Peter 2:9"]], ["2 Tm 3:16", ["2 Timothy 3:16"]],
  ["Marcu", []], ["", []], ["Ioan 22:1", []], ["Corinteni 3:5", []], ["Ioan 3:18-16", ["John 3:18"]], ["Enoh 3:4", []],
])("%p is opened at %p", (words, places) => expect(named(words)).toEqual(places));

test("every verse of the ready questions can be opened, and comes back under the same name", async () => {
  const same = (s: string) => s.replace(/ – /g, "; ").split("; ");
  let count = 0;
  for (const { refs } of await collection()) for (const ref of refs) for (const lang of ["ro", "en"] as const) {
    if (!/ \d[\d:,-]*$/.test(ref[lang])) continue; // a whole book
    count++;
    expect(placesOf(ref[lang]).map((p) => nameOf(p, lang))).toEqual(same(ref[lang]));
  }
  expect(count).toBeGreaterThan(20_000);
});

test("each book is found by both of its names, with its last chapter and none after it", () => {
  for (const [book, names] of BOOKS.entries()) for (const name of names) {
    expect(placesOf(`${name} ${chaptersIn(book)}:1`)).toEqual([{ book, chapter: chaptersIn(book), verses: [[[chaptersIn(book), 1], [chaptersIn(book), 1]]] }]);
    expect(placesOf(`${name} ${chaptersIn(book) + 1}:1`)).toEqual([]);
  }
});

test("an explanation is a verse when it names one, or quotes the question's own; other words are left alone", () => {
  const why = (words: string, reference = "") => placesInWhy(words, reference).map((p) => nameOf(p, "en"));
  expect(why("„Fiindcă atât de mult a iubit Dumnezeu lumea…” (Ioan 3:16)")).toEqual(["John 3:16"]);
  expect(why("În 1 Ioan 4:9 și Romani 5:8 scrie de ce.")).toEqual(["1 John 4:9", "Romans 5:8"]);
  expect(why("Psalmul 23")).toEqual(["Psalms 23"]);
  expect(why("„Domnul este Păstorul meu: nu voi duce lipsă de nimic.”", "Psalmii 23:1")).toEqual(["Psalms 23:1"]);
  expect(why("„Ferice de cei săraci în duh…” (Mt 5:3)")).toEqual(["Matthew 5:3"]);
  for (const psalm of ["„Domnul este Păstorul meu: nu voi duce lipsă de nimic.” (Psalmul 23)", "„Domnul este Păstorul meu: nu voi duce lipsă de nimic.” – Psalmul 23", "Domnul este Păstorul meu (Psalmul 23)."]) expect(why(psalm)).toEqual(["Psalms 23"]);
  for (const own of ["The answer is 3:16.", "Scorul a fost in 3:16.", "Daniel 3 (trei) zile.", "Numărul 40 apare des în Biblie.", "S-au strâns la 10:30, 3 oameni.", "Daniel a stat 3 zile acolo.", "Iona 3 zile a stat în pește.", "În Geneza 3, 16 oameni nu apar.", "Matei era vameș.", "„Betel” înseamnă casa lui Dumnezeu.", "The score was 3:16 in the end."]) expect([own, why(own, "Geneza 7:12")]).toEqual([own, []]);
});

test("the verses that are meant are marked, also over the end of a chapter", () => {
  const [place] = placesIn("Ioan 18:28-19:16").places;
  const marked = (chapter: number, ...verses: number[]) => verses.map((v) => isMeant(place!, chapter, v));
  expect(marked(18, 27, 28, 40)).toEqual([false, true, true]);
  expect(marked(19, 1, 16, 17)).toEqual([true, true, false]);
  expect(isMeant(placesOf("Ioan 3")[0]!, 3, 1)).toBe(false);
});

describe("a chapter to read", () => {
  const FROM = "https://bible.example/v1/vdcc";
  const text = (...verses: [number, string][]) => Response.json({ success: true, verses: verses.map(([verse, text]) => ({ bookSlug: "john", chapter: 3, verse, text })) });
  /** A Bible that gives these answers, one after another, and tells what it was asked and how long somebody waited. */
  const site = (...answers: (() => Response)[]) => {
    const asked: string[] = [], waited: number[] = [];
    return { asked, waited, read: chapters(async (url) => { asked.push(url); await Bun.sleep(1); return answers[Math.min(asked.length, answers.length) - 1]!(); }, async (ms) => void waited.push(ms)) };
  };

  test("Romanian comes from the site that has it, with today's letters, and is asked for once, however many read it at once", async () => {
    const { asked, read } = site(() => text([1, "Între farisei"], [16, "să aibă viaţa veşnică."]));
    const all = await Promise.all(Array.from({ length: 500 }, () => read("ro", 42, 3, FROM)));
    expect(asked).toEqual([`${FROM}/passage?book=john&chapter=3&verse=1&endVerse=200`]);
    for (const one of all) expect(one.verses).toEqual([[1, "Între farisei"], [16, "să aibă viața veșnică."]]);
    await read("ro", 21, 2, FROM);
    expect(asked[1]).toContain("book=song-of-solomon&chapter=2");
  });

  test("when it is asked too much it is asked again a little later, and after a failure the next reader tries anew", async () => {
    const busy = site(() => new Response("", { status: 429, headers: { "retry-after": "3" } }), () => new Response("", { status: 429 }), () => text([1, "da"]));
    expect((await busy.read("ro", 0, 1, FROM)).verses).toEqual([[1, "da"]]);
    expect(busy.waited).toEqual([3000, 2000]);
    for (const bad of [() => new Response("", { status: 429 }), () => new Response("", { status: 500 }), () => Response.json({ success: false }), () => text()]) {
      const down = site(...Array.from({ length: bad().status === 429 ? 4 : 1 }, () => bad), () => text([1, "da"]));
      await expect(down.read("ro", 0, 1, FROM)).rejects.toThrow();
      expect((await down.read("ro", 0, 1, FROM)).verses).toEqual([[1, "da"]]);
    }
  });

  test("one visitor can't have the whole Bible brought at once: only new chapters count, and only so many are on their way", async () => {
    let now = 0, most = 0, brought = 0, left = 40;
    const read = chapters(async () => { most = Math.max(most, ++now); brought++; await Bun.sleep(1); now--; return text([1, "da"]); });
    const may = async () => left-- > 0;
    const flood = async () => (await Promise.allSettled(Array.from({ length: 150 }, (_, n) => read("ro", 18, n + 1, FROM, may)))).flatMap((r) => (r.status === "rejected" ? [r.reason.fault] : []));
    expect(new Set(await flood())).toEqual(new Set(["slow"]));
    expect(most).toBeLessThanOrEqual(12);
    for (let i = 0; i < 5; i++) await flood();
    expect(brought).toBeLessThanOrEqual(40);
    left = 1;
    expect(await Promise.all(Array.from({ length: 500 }, () => read("ro", 42, 3, FROM, may)))).toHaveLength(500); // a hall, on one address
    expect((await read("ro", 42, 3, FROM, may)).verses).toEqual([[1, "da"]]);
  });

  test("English is here: every chapter of every book, and every verse of the ready questions, also one that the translation leaves out", async () => {
    const read = chapters(() => { throw new Error("English asks nobody"); });
    const verses = new Map<string, Set<number>>();
    for (const book of BOOKS.keys()) for (let chapter = 1; chapter <= chaptersIn(book); chapter++) {
      const all = (await read("en", book, chapter, FROM)).verses;
      expect(all[0]![0]).toBe(1);
      for (const [, words] of all) expect(words).toBe(words.trim());
      verses.set(`${book} ${chapter}`, new Set(all.map(([n]) => n)));
    }
    expect((await read("en", 42, 3, FROM)).verses[15]).toEqual([16, "For God so loved the world that He gave His one and only Son, that everyone who believes in Him shall not perish but have eternal life."]);
    expect((await read("en", 42, 5, FROM)).verses[3]).toEqual([4, ""]);
    const missing = new Set<string>();
    for (const { refs } of await collection()) for (const place of refs.flatMap((r) => placesOf(r.en))) for (const at of place.verses.flat()) if (!verses.get(`${place.book} ${at[0]}`)!.has(at[1])) missing.add(`${BOOKS[place.book]![1]} ${at.join(":")}`);
    expect([...missing]).toEqual([]);
  });
});

test("what a page says of a place is taken only when it is one", () => {
  for (const place of [...placesOf("Ioan 3:16-18,20; Psalmii 117; Matei 5-7"), ...placesOf("Ioan 3:36-4:2")]) expect(isPlace(JSON.parse(JSON.stringify(place)))).toBe(true);
  const at = { book: 42, chapter: 3, verses: [[[3, 16], [3, 16]]] };
  for (const wrong of [null, 3, {}, { ...at, book: 66 }, { ...at, book: "42" }, { ...at, chapter: 22 }, { ...at, verses: "x" }, { ...at, verses: [[3, 16]] }, { ...at, verses: [[[3, 16], [3, "<b>"]]] }, { ...at, verses: Array(21).fill([[3, 1], [3, 1]]) }, { ...at, last: 99 }]) expect(isPlace(wrong)).toBe(false);
});
