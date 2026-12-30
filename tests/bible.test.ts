import { expect, test } from "bun:test";
import { collection } from "../scripts/ready/compose";
import { BOOKS, chaptersIn, isMeant, nameOf, placesIn, placesInWhy, placesOf } from "../src/shared/bible";

const named = (words: string) => placesOf(words).map((p) => nameOf(p, "en"));

test.each([
  ["Ioan 3:16", ["John 3:16"]], ["John 3:16-18", ["John 3:16-18"]], ["ioan 3, 16", ["John 3:16"]], ["Ioan 3,16", ["John 3:16"]], ["Ioan 3.16", ["John 3:16"]], ["Ev. Ioan 3:15–17", ["John 3:15-17"]],
  ["Daniel 6:10,16", ["Daniel 6:10,16"]], ["1 Samuel 10:1,19-24", ["1 Samuel 10:1,19-24"]], ["Exodul 7:14-12:30", ["Exodus 7:14-12:30"]],
  ["Ioan 3:16, 1 Ioan 4:9", ["John 3:16", "1 John 4:9"]], ["Ioan 3:16; 5:8", ["John 3:16", "John 5:8"]], ["1 John 3:4; Romans 3:23", ["1 John 3:4", "Romans 3:23"]], ["Ioan 3:16; Ioan 3:18", ["John 3:16,18"]],
  ["Iov 42:17 – Psalmii 1:1", ["Job 42:17", "Psalms 1:1"]], ["Tit 3:15 – Filimon 1:1", ["Titus 3:15", "Philemon 1:1"]],
  ["2 Împărați 4", ["2 Kings 4"]], ["1 Samuel 16-18", ["1 Samuel 16-18"]], ["Psalmul 23", ["Psalms 23"]], ["Ps. 23:1", ["Psalms 23:1"]], ["Iuda 5", ["Jude 1:5"]], ["2 Ioan 9-11", ["2 John 1:9-11"]],
  ["I Corinteni 13:4", ["1 Corinthians 13:4"]], ["1Cor. 13:4", ["1 Corinthians 13:4"]], ["Faptele Apostolilor 2:4", ["Acts 2:4"]], ["Fapte 2:4", ["Acts 2:4"]], ["Song of Solomon 2:1", ["Song of Songs 2:1"]], ["Plângerile 3:22", ["Lamentations 3:22"]],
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
  for (const own of ["Numărul 40 apare des în Biblie.", "S-au strâns la 10:30, 3 oameni.", "Daniel a stat 3 zile acolo.", "Iona 3 zile a stat în pește.", "În Geneza 3, 16 oameni nu apar.", "Matei era vameș.", "„Betel” înseamnă casa lui Dumnezeu.", "The score was 3:16 in the end."]) expect([own, why(own, "Geneza 7:12")]).toEqual([own, []]);
});

test("the verses that are meant are marked, also over the end of a chapter", () => {
  const [place] = placesIn("Ioan 18:28-19:16").places;
  const marked = (chapter: number, ...verses: number[]) => verses.map((v) => isMeant(place!, chapter, v));
  expect(marked(18, 27, 28, 40)).toEqual([false, true, true]);
  expect(marked(19, 1, 16, 17)).toEqual([true, true, false]);
  expect(isMeant(placesOf("Ioan 3")[0]!, 3, 1)).toBe(false);
});
