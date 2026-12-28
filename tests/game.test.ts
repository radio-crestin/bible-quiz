import { describe, expect, test } from "bun:test";
import { quizProblems, playable } from "../src/shared/check";
import type { Question } from "../src/shared/quiz";
import { quizSchema } from "../src/shared/quiz";
import { pointsFor } from "../src/shared/score";
import { Game, GRACE_MS, LEAD_MS, MAX_PLAYERS, READY_MS } from "../src/worker/game";

const t = (s: string) => ({ ro: s, en: s });
const ask = (over: Partial<Question> = {}): Question => ({
  type: "question", text: t("Who built the ark?"), showText: true, seconds: 20, points: "normal", reference: t("Genesis 6"),
  options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }, { text: t("Shem"), correct: false }], ...over,
});
const start = (slides = [ask(), ask()], names = ["Ana", "Dan", "Eva"]) => {
  const game = Game.create("123456", t("Quiz"), slides, 0);
  for (const n of names) game.join(n, n, "hash", new Set(), 0);
  return game;
};
const all = new Set(["Ana", "Dan", "Eva"]);
/** Brings a game to its first open question and returns when it opened. */
const opened = (game: Game) => {
  game.next("lobby", -1, 1000);
  game.tick(1000 + READY_MS);
  expect(game.state.phase).toBe("open");
  return game.state.opensAt;
};

describe("points", () => {
  test("never grow with time, and stay between half and all", () => {
    let last = Infinity;
    for (let ms = 0; ms <= 20_000; ms += 50) {
      const p = pointsFor("normal", ms, 20);
      expect(p).toBeLessThanOrEqual(last);
      expect(p).toBeWithin(500, 1001);
      expect(pointsFor("double", ms, 20)).toBeWithin(1000, 2001);
      expect(pointsFor("none", ms, 20)).toBe(0);
      last = p;
    }
  });
});

describe("a question", () => {
  test("opens for all at one moment, takes one answer from each, and closes by itself", () => {
    const game = start();
    const at = opened(game);
    expect(at).toBe(1000 + READY_MS + LEAD_MS);
    expect(game.state.closesAt).toBe(at + 20_000);
    expect(game.answer("Ana", 0, [0], at - 200)).toBe(false); // before it opens
    expect(game.answer("Ana", 0, [0], at + 1000)).toBe(true);
    expect(game.answer("Ana", 0, [1], at + 1100)).toBe(false); // a second thought
    expect(game.answer("Dan", 1, [0], at + 1000)).toBe(false); // for another question
    expect(game.answer("Dan", 0, [7], at + 1000)).toBe(false); // no such option
    expect(game.answer("Dan", 0, [0, 0], at + 1000)).toBe(false);
    expect(game.answer("Dan", 0, [1], at + 2000)).toBe(true);
    expect(game.answer("nobody", 0, [0], at + 2000)).toBe(false);
    expect(game.tick(at + 19_000)).toBe(false);
    expect(game.answer("Eva", 0, [0], at + 20_000 + GRACE_MS + 1)).toBe(false); // too late
    expect(game.tick(at + 20_000 + GRACE_MS)).toBe(true);
    expect(game.state.phase).toBe("reveal");
    const [ana, dan, eva] = ["Ana", "Dan", "Eva"].map((n) => game.view("player", at, all, n).me!);
    expect(ana!.result).toMatchObject({ right: true, answered: true, points: 975, streak: 1 });
    expect(dan!.result).toMatchObject({ right: false, answered: true, points: 0, behind: { name: "Ana", gap: 975 } });
    expect(eva!.result).toMatchObject({ right: false, answered: false, points: 0 });
    expect([ana!.rank, dan!.rank, eva!.rank]).toEqual([1, 2, 3]);
  });

  test("when someone is removed, the others move up, and nobody is behind them any more", () => {
    const game = start();
    const at = opened(game);
    game.answer("Ana", 0, [0], at + 1000);
    game.answer("Dan", 0, [0], at + 9000);
    game.next("open", 0, at + 9100);
    expect(game.players.get("Dan")!.result!.behind).toMatchObject({ name: "Ana" });
    game.remove("Ana");
    expect(game.players.get("Dan")).toMatchObject({ rank: 1, result: { behind: null } });
    expect(game.players.get("Eva")).toMatchObject({ rank: 2, result: { behind: { name: "Dan" } } });
  });

  test("whoever comes in after the last question is not among the winners", () => {
    const game = start([ask()], ["Ana", "Dan"]);
    const at = opened(game);
    game.answer("Ana", 0, [0], at + 1000);
    game.next("open", 0, at + 1100);
    game.next("reveal", 0, at + 1200);
    game.join("Târziu", "Târziu", "hash", new Set(), at + 1300);
    expect(game.state.phase).toBe("podium");
    expect(game.view("screen", at + 1300, new Set()).top!.map((p) => p.name)).toEqual(["Ana", "Dan"]);
    game.again(at + 1400);
    expect(game.view("host", at + 1400, new Set()).names!.map((p) => p.name)).toEqual(["Ana", "Dan", "Târziu"]);
  });

  test("waits for a phone that let go for a moment, not for someone who left before it", () => {
    const game = start();
    const at = opened(game);
    const eva = game.players.get("Eva")!;
    const here = new Set(["Ana", "Dan"]);
    game.answer("Ana", 0, [0], at + 1000);
    expect(game.allAnswered(all)).toBe(false);
    game.answer("Dan", 0, [1], at + 1000);
    expect(game.allAnswered(all)).toBe(false);
    eva.left = at + 500;
    expect(game.allAnswered(here)).toBe(false);
    game.answer("Eva", 0, [0], at + 3000);
    expect(game.allAnswered(here)).toBe(true);
    game.answers.delete("Eva");
    eva.left = at - 60_000;
    expect(game.allAnswered(here)).toBe(true);
  });

  test("with two right options needs both", () => {
    const options = [true, true, false, false].map((correct, i) => ({ text: t(`o${i}`), correct }));
    const game = start([ask({ options })]);
    const at = opened(game);
    game.answer("Ana", 0, [1, 0], at + 100);
    game.answer("Dan", 0, [0], at + 100);
    game.answer("Eva", 0, [0, 1, 2], at + 100);
    expect(game.allAnswered(all)).toBe(true);
    game.close(at + 200);
    expect(["Ana", "Dan", "Eva"].map((n) => game.players.get(n)!.score)).toEqual([1000, 0, 0]);
  });

  test("read aloud waits for the host, and its text is sent to nobody else", () => {
    const game = start([ask({ showText: false })]);
    game.next("lobby", -1, 0);
    expect(game.due).toBeNull();
    for (const role of ["player", "screen"] as const) expect(JSON.stringify(game.view(role, 0, all))).not.toContain("Who built");
    expect(game.view("host", 0, all).slide!.text).toEqual(t("Who built the ark?"));
    expect(game.next("ready", 0, 9000)).toBe(true);
    expect(game.state.phase).toBe("open");
    expect(JSON.stringify(game.view("player", 0, all, "Ana"))).not.toContain("Who built");
  });
});

test("until a question closes, no view but the host's says which option is right", () => {
  const game = start();
  const check = () => {
    for (const role of ["player", "screen"] as const) {
      const { slide } = game.view(role, 0, all, "Ana");
      expect(slide).not.toHaveProperty("correct");
      expect(slide).not.toHaveProperty("counts");
      expect(slide).not.toHaveProperty("reference");
    }
  };
  game.next("lobby", -1, 0);
  check();
  expect(game.view("player", 0, all, "Ana").slide).not.toHaveProperty("options");
  game.tick(READY_MS);
  const at = game.state.opensAt;
  check();
  game.answer("Ana", 0, [0], at + 10);
  check();
  expect(game.view("player", at, all, "Ana").me!.result).toBeNull();
  game.close(at + 50);
  expect(game.view("player", at, all, "Ana").slide!.correct).toEqual([0]);
  expect(game.view("player", at, all, "Ana").slide).not.toHaveProperty("counts");
  expect(game.view("screen", at, all).slide!.counts).toEqual([1, 0, 0]);
});

test("a second press in a hurry changes nothing, and the last question goes to the podium", () => {
  const game = start([ask(), ask()]);
  const at = opened(game);
  expect(game.next("open", 0, at)).toBe(true);
  expect(game.next("open", 0, at)).toBe(false);
  expect(game.next("reveal", 0, at)).toBe(true);
  expect(game.state.phase).toBe("board");
  expect(game.next("board", 0, at)).toBe(true);
  expect(game.state).toMatchObject({ phase: "ready", index: 1 });
  game.tick(at + READY_MS);
  game.next("open", 1, at);
  expect(game.view("host", at, all).next).toBe("podium");
  game.next("reveal", 1, at);
  expect(game.state.phase).toBe("podium");
  expect(game.next("podium", 1, at)).toBe(false);
  game.again(at);
  expect(game.state).toMatchObject({ phase: "lobby", index: -1 });
  expect([...game.players.values()].every((p) => p.score === 0)).toBe(true);
});

test("names: cleaned, short, and one of each", () => {
  const game = start([ask()], []);
  const here = new Set<string>();
  const now = 0;
  expect(game.join("1", "  Ștefan \u200b\n cel  Mare ", "h", here, now)).toMatchObject({ name: "Ștefan cel Mare" });
  expect(game.join("2", "ȘTEFAN CEL MARE", "h", here, now)).toBe("taken");
  expect(game.join("3", " \u202e ", "h", here, now)).toBe("name");
  expect(game.join("4", "x".repeat(21), "h", here, now)).toBe("name");
});

test("a full room: only someone gone for a while without a point gives their place away", () => {
  const now = 1_000_000;
  const names = Array.from({ length: MAX_PLAYERS }, (_, i) => `n${i}`);
  const game = start([ask()], names);
  const here = new Set(names);
  expect(game.join("new", "Ana", "h", here, now)).toBe("full");
  here.delete("n7");
  game.players.get("n7")!.score = 500;
  expect(game.join("new", "Ana", "h", here, now)).toBe("full");
  here.delete("n9");
  game.players.get("n9")!.left = now - 5000; // a phone that lost its connection for a moment
  expect(game.join("new", "Ana", "h", here, now)).toBe("full");
  game.players.get("n9")!.left = now - 61_000;
  expect(game.join("new", "Ana", "h", here, now)).toMatchObject({ name: "Ana" });
  expect(game.players.size).toBe(MAX_PLAYERS);
  expect(game.players.has("n9")).toBe(false);
});

describe("the quiz format", () => {
  test("a downloaded quiz comes back the same", () => {
    const quiz = quizSchema.parse({ title: "Test", slides: [ask(), { type: "info", text: "Bine ați venit" }] });
    expect(quizSchema.parse(JSON.parse(JSON.stringify(quiz)))).toEqual(quiz);
    expect(quiz.title).toEqual({ ro: "Test", en: "" });
  });

  test("says what is missing, and leaves empty options out of the game", () => {
    const empty = { text: t(""), correct: false };
    const good = ask({ options: [...ask().options.slice(0, 2), empty, empty] });
    const quiz = quizSchema.parse({ title: "", slides: [good, ask({ text: t("") }), ask({ options: [{ text: t("a"), correct: false }, { text: t("b"), correct: false }] })] });
    expect(quizProblems(quiz)).toEqual([
      { slide: null, problem: "title" }, { slide: 1, problem: "text" }, { slide: 2, problem: "correct" },
    ]);
    expect((playable(quiz)[0] as Question).options).toHaveLength(2);
  });

  test("refuses what it does not know", () => {
    expect(quizSchema.safeParse({ title: "x", slides: [{ ...ask(), colour: "red" }] }).success).toBe(false);
    expect(quizSchema.safeParse({ title: "x", slides: [], source: { name: "x", url: "javascript:alert(1)" } }).success).toBe(false);
    expect(quizSchema.safeParse({ title: "x", slides: [ask({ options: [] })] }).success).toBe(false);
  });
});
