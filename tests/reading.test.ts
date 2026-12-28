import { describe, expect, test } from "bun:test";
import { readingMs, secondsFor, wordsIn } from "../src/shared/reading";
import type { Text } from "../src/shared/text";

/** How long a question is open: by the number of its words, unless its maker said. */
const t = (ro: string, en = ro): Text => ({ ro, en });
const ask = (text: Text, ...options: Text[]) => ({ text, options: options.map((text) => ({ text, correct: false })) });
const words = (n: number) => Array.from({ length: n }, () => "cuvânt").join(" ");

const short = ask(t("Cine a construit corabia?", "Who built the ark?"), t("Noe", "Noah"), t("Lot"), t("Sem", "Shem"), t("Avraam", "Abraham"));
const middle = ask(t("Ce s-a întâmplat la Ierihon când preoții au sunat din trâmbițe și poporul a strigat?", "What happened at Jericho when the priests blew the trumpets and all of the people gave a loud shout?"),
  t("Porțile s-au deschis", "The gates opened"), t("Zidurile s-au prăbușit", "The walls fell down"), t("Râul s-a oprit", "The river stopped"), t("Turnurile au luat foc", "The towers caught fire"));
const longest = ask(t(words(60), words(48)), t(words(30)), t(words(30)), t(words(30)), t(words(30)));

test("words are counted as people read them", () => {
  for (const [text, n] of [["Ce s-a întâmplat?", 3], ["1 Samuel 17:49-50", 4], ["", 0], ["  – … „Isus”  ", 1], ["Don't", 1], ["Știință și țară", 3]] as const) expect([text, wordsIn([t(text)], "ro")]).toEqual([text, n]);
  expect(wordsIn([{ ro: "Doar în română", en: "" }], "en")).toBe(3); // shown to them in Romanian
});

test("a short, a middle and a very long question get the time their words give, in Romanian and in English", () => {
  expect([["ro"], ["en"], ["ro", "en"]].map((langs) => [short, middle, longest].map((q) => secondsFor(q, langs as ("ro" | "en")[])))).toEqual([
    [13, 21, 60], // 8 words, 28 and 180
    [13, 23, 60], // 8 words, 33 and 168
    [13, 23, 60],
  ]);
  expect(secondsFor(ask(t("Cine?"), t("Eu"), t("Tu")))).toBe(12); // nothing is shorter than this
});

test("more words are never less time, the longer language counts where both are shown, and it stays between the shortest and the longest", () => {
  let before = 0;
  for (let n = 1; n < 200; n++) {
    const q = ask(t(words(n), words(Math.ceil(n / 2))), t("da"), t("nu")), seconds = secondsFor(q);
    expect(seconds).toBeWithin(Math.max(12, before), 61);
    expect(seconds).toBe(Math.max(secondsFor(q, ["ro"]), secondsFor(q, ["en"])));
    expect(seconds * 1000).toBeGreaterThanOrEqual(Math.min(60_000, 9500 + readingMs([q.text]))); // to read, and then to think
    before = seconds;
  }
});

test("a time that the maker set by hand is kept, however many words there are", () => {
  for (const seconds of [5, 20, 240]) for (const q of [short, longest]) expect(secondsFor({ ...q, seconds })).toBe(seconds);
});

describe("in the quizzes", () => {
  test("no ready one says a time of its own", async () => {
    const files = [...new Bun.Glob("content/*.json").scanSync()];
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) for (const s of (await Bun.file(file).json()).slides) expect(s).not.toHaveProperty("seconds");
  });
});
