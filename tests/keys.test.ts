import { expect, test } from "bun:test";
import { isNext } from "../src/client/keys";

const press = (key: string, on: string, more: Partial<KeyboardEvent> = {}) =>
  isNext({ key, target: { closest: (what: string) => (what.split(", ").includes(on) ? {} : null) }, ...more } as unknown as KeyboardEvent);

test("a presentation's keys move the game on, and never while someone chooses from a list or moves a slider", () => {
  const keys = ["ArrowRight", "PageDown", " ", "Enter"];
  expect(keys.map((k) => press(k, "body"))).toEqual([true, true, true, true]);
  expect(keys.map((k) => press(k, "button"))).toEqual([true, true, false, false]); // these two press the button itself
  expect(keys.map((k) => press(k, "select"))).toEqual([false, false, false, false]);
  expect(keys.map((k) => press(k, 'input[type="range"]'))).toEqual([false, false, false, false]); // the volume, moved by the arrows
  expect([press("ArrowLeft", "body"), press("ArrowDown", "body"), press(" ", "body", { repeat: true }), press("Enter", "body", { ctrlKey: true })]).toEqual([false, false, false, false]);
});
