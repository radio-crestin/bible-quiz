import { describe, expect, test } from "bun:test";
import { fileOf, readFile, toCsv } from "../src/client/sheets";
import { playable, quizProblems, slideProblems } from "../src/shared/check";
import { type Question, type Quiz, type Slide, quizSchema } from "../src/shared/quiz";
import { secondsFor } from "../src/shared/reading";
import { rulesOf } from "../src/shared/results";
import { bare, goodness, numberIn, numberSaid, pointsClose, reach } from "../src/shared/typed";
import { Game } from "../src/worker/game";
import { robotAnswer } from "../src/worker/robots";

/** Questions whose answer the players write: a number, where the closer one earns more, or a text. */

const t = (ro: string, en = ro) => ({ ro, en });
const typed = (kind: "number" | "text", ...right: (string | [string, string])[]) => ({ type: "question", text: t("Cât?", "How many?"), typed: kind, seconds: 20, options: right.map((r) => ({ text: Array.isArray(r) ? t(...r) : t(r) })) });
const parsed = (...slides: unknown[]) => quizSchema.parse({ title: "Test", slides });
const one = (slide: unknown) => parsed(slide).slides[0] as Question;
const forty = one(typed("number", "40")), sinai = one(typed("text", "Muntele Sinai", ["Horeb", "Mount Horeb"]));
const PEOPLE = ["Ana", "Dan", "Eva"];
/** A game at its first question, open since `at`. */
function opened(slides: Slide[], way: "hall" | "friends" | "online" | "alone" = "hall") {
  const game = Game.create("123456", { title: t("Quiz"), slides, auto: false }, 0, way);
  for (const name of way === "alone" ? ["Ana"] : PEOPLE) game.join(name, name, "hash", new Set(), 0);
  game.next("lobby", -1, 1000);
  while (game.state.phase !== "open") game.next(game.state.phase, 0, 2000);
  return { game, at: game.state.opensAt };
}
const all = new Set(PEOPLE);

describe("a number", () => {
  test("is read as people write it, and nothing else is one", () => {
    const right: [string, number][] = [["40", 40], [" 40 ", 40], ["3,5", 3.5], ["3.5", 3.5], ["0,25", 0.25], ["600 000", 600_000], ["600.000", 600_000], ["600,000", 600_000], ["1.234.567", 1_234_567], ["007", 7], ["0", 0]];
    for (const [said, is] of right) expect([said, numberIn(said)]).toEqual([said, is]);
    for (const said of ["", " ", "-5", "forty", "40 de zile", "1e3", "0x10", "1.2.3", "1.000,5", "4 0", "Infinity", "٤٠", "9".repeat(13)]) expect([said, numberIn(said)]).toEqual([said, null]);
    expect([1948, 600_000, 3.5].map((n) => numberSaid(n, "ro"))).toEqual(["1948", "600.000", "3,5"]);
    for (const n of [0, 7, 1948, 12_345, 600_000, 3.5]) for (const lang of ["ro", "en"] as const) expect(numberIn(numberSaid(n, lang))).toBe(n);
  });

  test("earns more the closer it is, all the points only when it is right, and none from far away", () => {
    for (const right of [0, 1, 3, 12, 40, 153, 969, 1948, 600_000, 3.5]) {
      const q = one(typed("number", String(right)));
      for (const full of [1, 2, 500, 1000, 5000]) {
        const points = (is: number) => (is < 0 ? 0 : pointsClose(full, goodness(q, String(is))));
        expect(points(right)).toBe(full);
        for (const side of [1, -1]) {
          let last = full;
          for (let part = 1; part <= 24; part++) {
            const now = points(Number((right + side * reach(right) * part / 20).toFixed(2)));
            expect(now).toBeLessThanOrEqual(last);
            expect(now).toBeLessThan(full); // close is never as good as right
            last = now;
          }
          expect(last).toBe(0);
        }
      }
      if (right) expect(pointsClose(0, 1)).toBe(0);
    }
  });

  test("in a game the closer one gets more points, however fast the other was", () => {
    const { game, at } = opened([forty]);
    game.answer("Ana", 0, "38", at + 19_000);
    game.answer("Dan", 0, "30", at + 100);
    game.answer("Eva", 0, "4000", at + 100);
    game.close(at + 20_000);
    const { Ana, Dan, Eva } = Object.fromEntries(game.players);
    expect([Ana, Dan, Eva].map((p) => [p!.score, p!.rank, p!.result!.right, p!.result!.close])).toEqual([[900, 1, false, true], [500, 2, false, true], [0, 3, false, undefined]]);
    expect([Ana, Dan, Eva].map((p) => p!.hits)).toEqual([0, 0, 0]); // only the right one counts as a right answer
  });

  test("one that is close keeps the right ones in a row, and does not add to them", () => {
    const choice = one({ type: "question", text: "x", options: [{ text: "a", correct: true }, { text: "b" }], seconds: 20 });
    const { game } = opened([choice, forty, choice]);
    const play = (index: number, said: string | number[]) => {
      while (game.state.phase !== "open") game.next(game.state.phase, game.state.index, 0);
      game.answer("Ana", index, said, game.state.opensAt + 100);
      game.close(game.state.opensAt + 20_000);
      return game.players.get("Ana")!.result!.streak;
    };
    expect([play(0, [0]), play(1, "39"), play(2, [0])]).toEqual([1, 1, 2]);
  });
});

describe("a text", () => {
  test("is right whatever its capitals, accents, punctuation and spaces, in either language, and only then", () => {
    for (const said of ["Muntele Sinai", "muntele sinai", " MUNTELE   SINAI! ", "Horeb", "mount horeb", "The Mount Horeb"]) expect([said, goodness(sinai, said)]).toEqual([said, 1]);
    for (const said of ["Sinai", "Muntele", "Muntele Sinai Horeb", "", "?!", "MunteleSinai"]) expect([said, goodness(sinai, said)]).toEqual([said, 0]);
    expect(bare("Ștefan, țarul")).toBe(bare("stefan ţarul")); // the comma and the cedilla are the same letter to people
    expect(goodness(one(typed("text", "Iosia")), "Iosua")).toBe(0); // one letter makes another person
  });

  test("a right one gets points for how fast it was, as an option does; a wrong one none", () => {
    const { game, at } = opened([sinai]);
    game.answer("Ana", 0, "horeb", at + 100);
    game.answer("Dan", 0, "Muntele Sinai", at + 10_000);
    game.answer("Eva", 0, "Nebo", at + 100);
    game.close(at + 20_000);
    expect([...game.players.values()].map((p) => [p.score, p.hits, p.result!.right])).toEqual([[1000, 1, true], [750, 1, true], [0, 0, false]]);
  });
});

describe("in a game", () => {
  test("nobody is told the right answer before the question closes, the host neither, and nobody ever what another one wrote", () => {
    for (const [q, right, said] of [[one(typed("number", "7391")), "7391", "7122"], [one(typed("text", "Nabucodonosor")), "Nabucodonosor", "Zorobabel"]] as const) {
      for (const way of ["hall", "friends", "online"] as const) {
        const game = Game.create("123456", { title: t("Quiz"), slides: [q], auto: false }, 0, way);
        for (const name of PEOPLE) game.join(name, name, "hash", all, 0);
        const seen = (id?: string) => JSON.stringify([game.view("host", 0, all), game.view("screen", 0, all), ...PEOPLE.filter((name) => name !== id).map((name) => game.view("player", 0, all, name, name === "Dan"))]);
        for (let step = 0; game.state.phase !== "open"; step++) {
          expect(seen()).not.toContain(right);
          if (step > 5) throw new Error("never opened");
          game.next(game.state.phase, game.state.index, 0);
        }
        expect(game.view("player", 0, all, "Ana").slide).toMatchObject({ typed: q.typed, options: [] });
        expect(game.answer("Ana", 0, said, game.state.opensAt + 10)).toBe(true);
        expect(seen()).not.toContain(right);
        expect(seen("Ana")).not.toContain(said);
        expect(game.view("player", 0, all, "Ana").me).toMatchObject({ choice: [], said });
        game.close(game.state.opensAt + 20_000);
        expect(seen()).toContain(right);
        expect(seen("Ana")).not.toContain(said);
        expect(JSON.stringify(game.chosen("Dan", all))).not.toContain(said);
      }
    }
  });

  test("everyone is told how many were right, close and far, and who", () => {
    const { game, at } = opened([forty], "friends");
    for (const [name, said] of [["Ana", "40"], ["Dan", "41"]] as const) game.answer(name, 0, said, at + 10);
    game.close(at + 20_000);
    expect(game.view("player", 0, all, "Eva").slide).toMatchObject({ options: [t("40")], correct: [0], counts: [1, 1, 0] });
    const { options, none } = game.chosen("Eva", all)!;
    expect([...options, none].map((some) => some.names.map((p) => p.name))).toEqual([["Ana"], ["Dan"], [], ["Eva"]]);
  });

  test("what is no answer is not taken: another kind, nothing, or too much of it", () => {
    const pick = one({ type: "question", text: "x", options: [{ text: "a", correct: true }, { text: "b" }] });
    for (const [q, wrong, right] of [[forty, ["", "forty", "-1", [0], "9".repeat(200)], "1"], [sinai, ["", "  ", "?!", [0], [], "a".repeat(121)], "x"], [pick, ["a", "0", "", [], [2]], [1]]] as const) {
      const { game, at } = opened([q]);
      for (const said of [...wrong, null, 40, { ro: "40" }, undefined]) expect([said, game.answer("Ana", 0, said as string, at + 10)]).toEqual([said, false]);
      expect(game.answer("Ana", 0, right as string, at + 10)).toBe(true);
      expect(game.answer("Ana", 0, right as string, at + 20)).toBe(false); // only once
    }
  });

  test("robots answer such questions too: sometimes right, else close or not", () => {
    for (const q of [forty, sinai]) {
      const good = Array.from({ length: 300 }, () => goodness(q, robotAnswer(0.6, q, 20).said!));
      expect(good.filter((g) => g === 1).length).toBeWithin(100, 260);
      expect(good.some((g) => g < 1)).toBe(true);
    }
  });

  test("there is more time than for picking, as it has to be typed; and the answers' words are not read", () => {
    const { seconds: _, ...open } = forty;
    expect(secondsFor(open)).toBeGreaterThan(secondsFor({ ...open, typed: undefined }));
    expect(secondsFor({ ...open, options: [] })).toBe(secondsFor(open));
    expect(secondsFor(forty)).toBe(20);
  });
});

describe("in a quiz", () => {
  test("its answers are the right ones, whatever is said of them; and it is finished only with one that can be given", () => {
    expect(forty.options).toEqual([{ text: t("40"), correct: true }]);
    expect(one({ ...typed("text", "a"), options: [{ text: "a", correct: false }, { text: "" }] }).options.map((o) => o.correct)).toEqual([true, false]);
    const problems = (q: unknown) => slideProblems(one(q));
    for (const q of [typed("number", "40"), typed("number", "3,5"), typed("number", "600.000"), typed("text", "a", "b", "c", "d"), typed("text", "", "b")]) expect(problems(q)).toEqual([]);
    for (const q of [typed("number", ""), typed("number", "forty"), typed("number", "40", "41"), typed("number", "-3"), typed("text", ""), typed("text", "?!")]) expect(problems(q)).toEqual(["answer"]);
    expect(quizSchema.safeParse({ title: "x", slides: [typed("text")] }).success).toBe(false);
    expect(quizSchema.safeParse({ title: "x", slides: [{ ...typed("text", "a"), typed: "date" }] }).success).toBe(false);
    expect(quizSchema.safeParse({ title: "x", slides: [{ ...typed("text", "a"), typed: undefined }] }).success).toBe(false); // two to pick from, at least
    expect((playable(parsed(typed("text", "", "b", "")))[0] as Question).options).toHaveLength(1);
  });

  test("a quiz from before stays as it was, and so do its results", () => {
    const before = { type: "question" as const, text: t("x"), options: [{ text: t("40"), correct: true }, { text: t("41"), correct: false }], points: 1000, seconds: 20 };
    const q = one(before);
    expect(q).not.toHaveProperty("typed");
    expect(rulesOf([q])).toBe(JSON.stringify([[1000, 20, "x", "x", [[true, "40", "40"], [false, "41", "41"]]]]));
    expect(rulesOf([forty])).not.toBe(rulesOf([{ ...forty, typed: "text" }]));
  });

  test("it comes back the same from Excel, CSV and JSON", async () => {
    const quiz = parsed(typed("number", "40"), typed("text", ["Sinai", "Mount Sinai"], "Horeb"), typed("number", "3,5"), typed("text", "3"));
    for (const lang of ["ro", "en"] as const) for (const format of ["xlsx", "csv", "json"] as const) {
      const { quiz: back, found } = await readFile(Object.assign(fileOf(quiz, format, lang), { name: `a.${format}` }));
      expect(found?.notes ?? []).toEqual([]);
      expect(quizSchema.parse(back)).toEqual(quiz);
    }
  });

  test("in a table the answer may stand under the options or under the right answer, and the type is said in words", async () => {
    const rows = ["Question;Option 1;Option 2;Right answer;Type", "How many days?;;;40;number", "How many?;40;;;Number", "Which mountain?;Sinai;Horeb;;typed", "Which mountain?;;;Sinai;typed", "How many?;;;forty;number", "Hello;;;;text", "Who?;Noah;Lot;1;"];
    const { quiz } = await readFile(Object.assign(new Blob([rows.join("\n")]), { name: "a.csv" }));
    const { slides } = quiz as Quiz;
    expect(slides.map((s) => (s.type === "question" ? [s.typed, s.options.filter((o) => o.correct).map((o) => o.text.en)] : s.type))).toEqual([
      ["number", ["40"]], ["number", ["40"]], ["text", ["Sinai", "Horeb"]], ["text", ["Sinai"]], ["number", ["forty"]], "info", [undefined, ["Noah"]],
    ]);
    expect(quizProblems(quiz as Quiz).filter((p) => p.slide !== null)).toEqual([{ slide: 4, problem: "answer" }]);
    expect(toCsv(parsed(typed("number", "40")), "ro")).toContain("număr");
  });
});
