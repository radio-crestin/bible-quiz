import { describe, expect, test } from "bun:test";
import { KNOWN, type Known, type Memory, NEW, dueIn, isOurs, kept, levelAfter, seenIn, together, withAnswer } from "../src/shared/memory";
import type { Slide } from "../src/shared/quiz";
import { Game } from "../src/worker/game";
import { arrange } from "../src/worker/order";

/** What somebody got right and wrong, and what they are asked next because of it. */
describe("what is remembered", () => {
  test("a missed question comes back the next day, then after 3 and 10 days, and once it was right each time it is known", () => {
    let known: Known = withAnswer({}, "rc-1", false, 100);
    for (const [day, next] of [[101, 104], [104, 114]] as const) {
      expect([dueIn(known, day - 1), dueIn(known, day)]).toEqual([[], ["rc-1"]]);
      known = withAnswer(known, "rc-1", true, day);
      expect([dueIn(known, next - 1), dueIn(known, next)]).toEqual([[], ["rc-1"]]);
    }
    known = withAnswer(known, "rc-1", true, 114);
    expect(known["rc-1"]).toEqual([KNOWN, 114]);
    expect(dueIn(known, 10_000)).toEqual([]);
  });

  test("missed again, it begins anew; right before its time, it still comes back when it would have", () => {
    const missed = withAnswer({}, "rc-1", false, 100), once = withAnswer(missed, "rc-1", true, 101);
    expect(withAnswer(missed, "rc-1", true, 100)).toEqual(missed);
    expect(dueIn(withAnswer(once, "rc-1", false, 102), 103)).toEqual(["rc-1"]);
  });

  test("a question that was right the first time does not come back while there are others", () => {
    const known = withAnswer(withAnswer({}, "rc-1", true, 100), "rc-2", false, 100);
    expect([dueIn(known, 105), seenIn(known, 105), seenIn(known, 100).sort()]).toEqual([["rc-2"], ["rc-1"], ["rc-1", "rc-2"]]);
  });

  test("the level goes up after a good game and down after a bad one, a little at a time, and stays where three in four are right", () => {
    expect([levelAfter(0.5, 9, 12), levelAfter(0.5, 4, 4)]).toEqual([0.5, 0.5]);
    expect(levelAfter(0.5, 12, 12)).toBe(0.6);
    expect(levelAfter(0.5, 0, 12)).toBe(0.36);
    let level = 0.5;
    for (let n = 0; n < 50; n++) level = levelAfter(level, 12, 12);
    expect(level).toBe(1);
    for (let n = 0; n < 50; n++) level = levelAfter(level, 0, 12);
    expect(level).toBe(0);
  });

  test("two devices of one person become one: each question as it was answered last, in whichever order they meet", () => {
    const phone: Memory = { level: 0.6, at: 200, known: { a: [3, 10], b: [0, 12], c: [3, 9] } }, computer: Memory = { level: 0.3, at: 100, known: { a: [0, 11], b: [3, 12] } };
    const both = { level: 0.6, at: 200, known: { a: [0, 11], b: [0, 12], c: [3, 9] } } satisfies Memory as Memory;
    expect(together(phone, computer)).toEqual(both);
    expect(together(computer, phone)).toEqual(both);
    expect(together(both, both)).toEqual(both);
    expect(together(NEW, phone)).toEqual(phone);
  });

  test("it never grows without end, and the missed ones are the last to go", () => {
    const many: Known = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`rc-${i}`, [i % 100 ? KNOWN : 0, i]] as const)), some = kept(many);
    expect(Object.keys(some).length).toBe(1500);
    expect(Object.values(some).filter(([right]) => right === 0).length).toBe(50);
    expect(some["rc-4999"]).toBeDefined();
  });

  test("only the site's own questions count", () => {
    expect(["rc-2016-05-12", "eb-12", crypto.randomUUID(), "rc-", "rc-<b>", ""].map(isOurs)).toEqual([true, true, false, false, false, false]);
  });
});

describe("the order of a game", () => {
  const pool = (n: number) => Array.from({ length: n }, (_, i) => ({ q: `q${i}`, ease: i / (n - 1) }));
  const old = (n: number) => Array.from({ length: n }, (_, i) => ({ q: `old${i}`, ease: 0.5 }));
  const mean = (some: number[]) => some.reduce((a, b) => a + b, 0) / some.length;

  test("it asks as many as it should, none twice, whatever there is", () => {
    for (const [n, missed, count] of [[60, 0, 15], [60, 9, 15], [4, 0, 15], [3, 2, 5], [0, 3, 5], [1, 0, 1], [30, 1, 30]] as const) for (const level of [0, 0.5, 1]) {
      const asked = arrange(pool(n || 0).slice(0, n), old(missed), count, level).map(({ q }) => q);
      expect(asked.length).toBe(Math.min(count, n + missed));
      expect(new Set(asked).size).toBe(asked.length);
    }
  });

  test("it begins easy, gets harder, and ends easier than its hardest part", () => {
    for (let i = 0; i < 40; i++) {
      const ease = arrange(pool(60), [], 15, 0.5).map((one) => one.ease);
      expect(ease[0]!).toBeGreaterThan(0.75);
      expect(mean(ease.slice(8, 12))).toBeLessThan(mean(ease.slice(1, 5)) - 0.2);
      expect(ease[14]!).toBeGreaterThan(mean(ease.slice(8, 12)) + 0.15);
    }
  });

  test("the higher the level, the harder the game", () => {
    const hard = [0, 0.25, 0.5, 0.75, 1].map((level) => 1 - mean(arrange(pool(60), [], 15, level).map((one) => one.ease)));
    for (let i = 1; i < hard.length; i++) expect(hard[i]!).toBeGreaterThan(hard[i - 1]! + 0.03);
  });

  test("a few missed questions stand among new ones: at most one in five, never first, last or side by side, and those that wait longest", () => {
    const counts = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const asked = arrange(pool(60), old(9), 15, 0.5).map(({ q }) => q), at = asked.flatMap((q, i) => (q.startsWith("old") ? [i] : []));
      counts.add(at.length);
      expect(at.every((place, i) => place >= 2 && place < 14 && (!i || place - at[i - 1]! > 1))).toBe(true);
      expect(at.map((place) => asked[place]).sort()).toEqual(old(at.length).map(({ q }) => q));
    }
    expect([...counts].sort()).toEqual([2, 3]); // not as many each time
    expect(arrange(pool(60), old(1), 15, 0.5).filter(({ q }) => q === "old0").length).toBe(1);
  });
});

describe("during a game", () => {
  const t = (s: string) => ({ ro: s, en: s });
  const ask = (n: number): Slide => ({ id: `rc-${n}`, type: "question", text: t(`Question ${n}`), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] });
  /** The eighth question is the easiest of all, and each other one harder than the one before it. */
  const ease = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`rc-${i}`, i === 7 ? 0.99 : 0.9 - i / 20]));
  const make = (way: "alone" | "friends", ...names: string[]) => {
    const game = Game.create("123456", { quizId: "random-10", title: t("Quiz"), slides: Array.from({ length: 10 }, (_, i) => ask(i)), ease, auto: true }, 0, way);
    for (const name of names) game.join(name, name, "secret", new Set(), 0);
    game.next("lobby", -1, 0);
    return game;
  };
  const idOf = (game: Game) => (game.state.slides[game.state.index] as { id: string }).id;
  /** One question: what each of them picks, or null for nothing. Gives its id. */
  const play = (game: Game, picks: Record<string, 0 | 1 | null>) => {
    while (game.state.phase !== "open") game.tick(game.due!);
    for (const [who, pick] of Object.entries(picks)) if (pick !== null) game.answer(who, game.state.index, [pick], game.state.opensAt + 1000);
    while (game.state.phase === "open") game.tick(game.due!);
    return idOf(game);
  };

  test("alone, after two misses in a row the easiest question that is left comes next, and all of them are still asked once", () => {
    const game = make("alone", "ana"), asked = [1, 0, 1, 1, 0, 0, 0, 0, 0, 0].map((pick) => play(game, { ana: pick as 0 | 1 }));
    expect(asked).toEqual(["rc-0", "rc-1", "rc-2", "rc-3", "rc-7", "rc-4", "rc-5", "rc-6", "rc-8", "rc-9"]);
  });

  test("with others the questions stay as they are, as everybody gets the same", () => {
    const game = make("friends", "ana", "dan");
    expect([1, 1, 1, 1].map((pick) => play(game, { ana: pick as 1, dan: pick as 1 }))).toEqual(["rc-0", "rc-1", "rc-2", "rc-3"]);
  });

  test("it counts how many people were right at each question, without those who gave no answer, robots or names", () => {
    const game = make("friends", "ana", "dan", "eva");
    play(game, { ana: 0, dan: 1, eva: null });
    play(game, { ana: null, dan: null, eva: null });
    play(game, { ana: 0, dan: 0, eva: 0 });
    expect(game.state.tally).toEqual({ "rc-0": { asked: 2, hits: 1 }, "rc-2": { asked: 3, hits: 3 } });
  });
});
