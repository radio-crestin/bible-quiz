import { expect, test } from "bun:test";
import type { Slide } from "../src/shared/quiz";
import { Game } from "../src/worker/game";

/** Whoever plays alone and opens a verse under the answer, or is asked whether to leave: the open window holds the game, and closing it lets the game go on. */
const t = (s: string) => ({ ro: s, en: s });
const ask = (text: string): Slide => ({ type: "question", text: t(text), showText: true, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] });

test("an answer is held while its player reads, never a question, and is over once they are done", () => {
  const game = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: [ask("One"), ask("Two")], auto: true }, 0, "alone");
  game.join("ana", "", "secret", new Set(["ana"]), 0);
  game.next("lobby", -1, 0);
  game.tick(game.due!);
  expect(game.state.phase).toBe("open");
  const closes = game.state.closesAt;
  game.setAuto(false, 5000); // the window opened while the clock runs: it runs on
  expect(game.state).toMatchObject({ phase: "open", closesAt: closes, held: false });

  game.answer("ana", 0, [1], game.state.opensAt + 1000);
  game.close(game.state.opensAt + 1000);
  const told = game.state.since;
  expect(game.state.phase as string).toBe("reveal");
  expect(game.due).toBeGreaterThan(told);
  game.setAuto(false, told + 500);
  expect(game.due).toBeNull();
  game.tick(told + 600_000);
  expect(game.state as object).toMatchObject({ phase: "reveal", index: 0 });

  game.setAuto(true, told + 600_000);
  game.tick(told + 600_000);
  expect(game.state as object).toMatchObject({ phase: "ready", index: 1, held: false });
});
