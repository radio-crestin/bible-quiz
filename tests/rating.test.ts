import { describe, expect, test } from "bun:test";
import { EVERY, PARTS, TESTAMENTS, common, partOf, partsIn, partsTitle, testamentOf } from "../src/shared/parts";
import { drawName, drawOf, drawTitle } from "../src/shared/random";
import { EASE, LEVELS, type Level, SURE, easeOf, hardness, levelOf, levelsIn, commonLevels } from "../src/shared/ranks";
import { type Rated, START, changes, robotRating } from "../src/shared/rating";
import { secondsFor } from "../src/shared/reading";

/** The rules without a database: how a game moves the ratings, which part of the Bible a question is from, and how hard it is. */
const some = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 1600) + 200);
const places = (n: number): number[] => { const scores = Array.from({ length: n }, () => Math.floor(Math.random() * n)); return scores.map((s) => scores.filter((other) => other > s).length + 1); };

describe("the rating", () => {
  test("whoever is first gains, a second place gains a little where there are three or more, and everybody after loses, whoever they are", () => {
    for (let round = 0; round < 3000; round++) {
      const n = 2 + Math.floor(Math.random() * 30), at = places(n), all: Rated[] = some(n).map((rating, i) => ({ rating, place: at[i]! })), by = changes(all), level = all.every((one) => one.place === 1);
      all.forEach(({ place }, i) => {
        const d = by[i]!;
        expect(Number.isInteger(d)).toBe(true);
        if (level) expect(d).toBeWithin(0, 41);
        else if (place === 1) expect(d).toBeWithin(2, 41);
        else if (place === 2 && n > 2) expect(d).toBeWithin(1, 9);
        else expect(d).toBeWithin(-24, -1);
      });
    }
  });
  test("to beat stronger ones brings more, to lose to weaker ones costs more, and a worse place never costs less", () => {
    const wins = (mine: number, other: number) => changes([{ rating: mine, place: 1 }, { rating: other, place: 2 }]);
    expect([wins(1000, 1000), wins(1000, 1400)[0]! > wins(1000, 1000)[0]!, wins(1400, 1000)[0]! < wins(1000, 1000)[0]!, wins(1000, 1400)[1]! < wins(1400, 1000)[1]!]).toEqual([[20, -20], true, true, true]);
    for (let round = 0; round < 500; round++) {
      const n = 3 + Math.floor(Math.random() * 20), by = changes(Array.from({ length: n }, (_, i) => ({ rating: START, place: i + 1 })));
      expect(by).toEqual(by.toSorted((a, b) => b - a));
    }
    expect([changes([{ rating: START, place: 1 }]), changes([])]).toEqual([[0], []]); // alone there is nothing to win
  });
  test("to win against the same robots again and again brings less and less", () => {
    const robots = [0.35, 0.6, 0.85].map(robotRating);
    let mine = START, before = Infinity;
    for (let game = 0; game < 60; game++) {
      const [by] = changes([{ rating: mine, place: 1 }, ...robots.map((rating, i) => ({ rating, place: i + 2 }))]) as [number];
      expect(by).toBeLessThanOrEqual(before);
      (before = by), (mine += by);
    }
    expect(before).toBeLessThan(5);
  });
});

describe("the parts of the Bible", () => {
  test("every verse is in one of them, by its book, whichever language says it; no verse is in none", () => {
    const at = (ro: string, en = "") => partOf({ ro, en });
    expect([at("Geneza 6"), at("Deuteronomul 34:5"), at("Iosua 1"), at("Estera 2:7"), at("Iov 1:1"), at("Cântarea Cântărilor 1"), at("Isaia 9:6"), at("Maleahi 4"), at("Matei 1"), at("Ioan 3:16; Romani 5:8"), at("Faptele Apostolilor 3:2"), at("Apocalipsa 22")])
      .toEqual(["b", "b", "k", "k", "w", "w", "p", "p", "j", "j", "c", "c"]);
    expect([at("", "Acts 3:2"), at("1 Samuel 17:4"), at(""), at("nimic")]).toEqual(["c", "k", null, null]);
    expect(PARTS.map((p) => p.to)).toEqual([...PARTS.map((p) => p.to)].sort((a, b) => a - b));
  });
  test("a choice of them has one name, and all of them together have none", () => {
    for (let bits = 1; bits < 64; bits++) {
      const parts = EVERY.filter((_, i) => bits & (1 << i)), name = drawName({ count: 15, about: null, parts: parts.toReversed() });
      expect(drawOf(name)).toEqual(bits === 63 ? { count: 15, about: null } : { count: 15, about: null, parts });
      expect(partsIn([...parts].reverse())).toEqual(parts);
      expect(partsTitle(parts).ro.length).toBeWithin(5, 60);
    }
    for (const bad of ["random-15-of-", "random-15-of-kb", "random-15-of-bb", "random-15-of-bx", `random-15-of-${EVERY.join("")}`, "random-4-of-b", "random-51-of-b"]) expect([bad, drawOf(bad)]).toEqual([bad, null]);
    expect([common(["b", "j"], ["j", "c"]), common(["b"], ["c"]), partsIn("x"), partsIn([])]).toEqual([["j"], [], null, null]);
  });
  test("the two Testaments are all of the parts between them, each verse in its own, and only the whole of one has its name", () => {
    expect([...TESTAMENTS.old, ...TESTAMENTS.new]).toEqual([...EVERY]);
    const of = (ro: string) => (["old", "new"] as const).filter((one) => TESTAMENTS[one].includes(partOf({ ro, en: "" })!));
    expect([of("Geneza 1:1"), of("Maleahi 4:6"), of("Matei 1:1"), of("Apocalipsa 22:21")]).toEqual([["old"], ["old"], ["new"], ["new"]]);
    expect([partsTitle(TESTAMENTS.old).ro, partsTitle([...TESTAMENTS.new].reverse()).ro]).toEqual(["Vechiul Testament", "Noul Testament"]);
    for (let bits = 0; bits < 64; bits++) { const parts = EVERY.filter((_, i) => bits & (1 << i)); expect(testamentOf(parts)).toBe(bits === 0b001111 ? "old" : bits === 0b110000 ? "new" : null); }
  });
  test("the difficulties chosen are in a game's name beside the parts, and a name without them is as it was", () => {
    for (let hard = 1; hard < 8; hard++) for (const parts of [undefined, TESTAMENTS.new, EVERY.slice(0, 1)]) {
      const levels = LEVELS.filter((_, i) => hard & (1 << i)), name = drawName({ count: 15, about: null, parts, levels: levels.toReversed() });
      expect(drawOf(name)).toEqual({ count: 15, about: null, ...(parts && { parts }), ...(hard < 7 && { levels }) });
      if (hard === 7) expect(name).toBe(drawName({ count: 15, about: null, parts }));
    }
    expect([drawName({ count: 15, about: null, parts: ["j", "k"], levels: [3, 1] }), drawName({ count: 15, about: "people", levels: [1] })]).toEqual(["random-15-of-kj-at-13", "random-15-people"]);
    for (const bad of ["random-15-at-", "random-15-at-4", "random-15-at-31", "random-15-at-11", "random-15-at-123", "random-15-at-1-of-b", "random-15-of-b-at-", "random-15-of-bkwpjc-at-1", "random-15-of-bat-1", "random-4-at-1", "random-15-of-b--at-1", "random-15-people-at-1"]) expect([bad, drawOf(bad)]).toEqual([bad, bad === "random-15-people-at-1" ? { count: 15, about: "people-at-1" } : null]);
    expect([levelsIn("31"), levelsIn([2]), levelsIn(""), levelsIn(null), levelsIn("4"), levelsIn("x"), commonLevels([1, 2], [2, 3]), commonLevels([1], [3])]).toEqual([[1, 3], [2], null, null, null, null, [2], []]);
    expect([drawTitle(15, partsTitle(TESTAMENTS.new), [1, 3]).ro, drawTitle(20, null, [3]).en, drawTitle(20, null).ro]).toEqual(["Noul Testament: 15 întrebări ușoare și grele la întâmplare", "20 random hard questions", "20 de întrebări la întâmplare"]);
  });
});

test("how hard a question is: our own word at first, then more and more what people answer, and a hard one is open for longer", () => {
  for (const level of [1, 2, 3] as Level[]) {
    expect([easeOf(level, 0, 0), levelOf(easeOf(level, 0, 0))]).toEqual([EASE[level], level]);
    expect(easeOf(level, SURE, 0)).toBeCloseTo(EASE[level] / 2); // as many answers as our word counts for
    expect(Math.abs(easeOf(level, 2000, 1000) - 0.5)).toBeLessThan(0.01);
  }
  for (let n = 0; n < 500; n++) { const asked = Math.floor(Math.random() * 300), hits = Math.floor(Math.random() * (asked + 1)), ease = easeOf(2, asked, hits); expect(ease).toBeWithin(0, 1); expect(hardness(ease)).toBeWithin(1, 101); }
  const ask = { text: { ro: "Cine a construit corabia în care au intrat toate?", en: "" }, options: [{ text: { ro: "Noe", en: "" }, correct: true }] }, open = (ease: number) => secondsFor(ask, undefined, ease);
  expect([open(0.3) > open(0.6), open(0.6) > open(0.95), secondsFor({ ...ask, seconds: 9 }, undefined, 0.1)]).toEqual([true, true, 9]);
});
