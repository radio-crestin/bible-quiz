import { expect, test } from "bun:test";
import { isShown } from "../src/client/pace";
import { LEAD_MS, READY_MS } from "../src/worker/game";

test("the answers are on show from the moment the question opens, not from the word that it will", () => {
  const opensAt = 100_000;
  expect(isShown({ phase: "ready", opensAt }, opensAt - READY_MS)).toBe(false);
  expect(isShown({ phase: "ready", opensAt }, opensAt + 50)).toBe(false); // the server has not opened it yet
  expect(isShown({ phase: "open", opensAt }, opensAt - LEAD_MS)).toBe(false);
  expect(isShown({ phase: "open", opensAt }, opensAt)).toBe(true);
  for (const phase of ["reveal", "board"] as const) expect(isShown({ phase, opensAt }, opensAt + 9000)).toBe(true);
});
