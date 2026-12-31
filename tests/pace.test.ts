import { expect, test } from "bun:test";
import type { View } from "../src/shared/protocol";
import { HOLD_MS, PLACES_MS, heldUntil, isShown, suspenseUntil } from "../src/client/pace";
import { LEAD_MS, READY_MS } from "../src/worker/game";

test("the answers are on show from the moment the question opens, not from the word that it will", () => {
  const opensAt = 100_000;
  expect(isShown({ phase: "ready", opensAt }, opensAt - READY_MS)).toBe(false);
  expect(isShown({ phase: "ready", opensAt }, opensAt + 50)).toBe(false); // the server has not opened it yet
  expect(isShown({ phase: "open", opensAt }, opensAt - LEAD_MS)).toBe(false);
  expect(isShown({ phase: "open", opensAt }, opensAt)).toBe(true);
  for (const phase of ["reveal", "board"] as const) expect(isShown({ phase, opensAt }, opensAt + 9000)).toBe(true);
});

test("the right answer is held back only where a big screen takes its breath first", () => {
  expect(heldUntil({ phase: "reveal", since: 5000, screens: 1 })).toBe(5000 + HOLD_MS);
  expect([{ screens: 0 }, {}].map((more) => heldUntil({ phase: "reveal", since: 5000, ...more }))).toEqual([0, 0]);
  for (const phase of ["open", "board", "podium"] as const) expect(heldUntil({ phase, since: 5000, screens: 2 })).toBe(0);
});

test("at the end nobody is told who won before the drums are over; where nobody won against anybody, nothing is waited for", () => {
  const end = (more: object) => suspenseUntil({ phase: "podium", since: 5000, players: 2, top: [{ score: 900, rank: 1 }, { score: 0, rank: 2 }], me: {}, ...more } as unknown as View);
  const teams = (...scores: number[]) => ({ top: undefined, teams: scores.map((score, n) => ({ n, score, size: 1 })) });
  expect([end({}), end(teams(700, 0)), end({ role: "host", me: undefined })]).toEqual(Array(3).fill(5000 + PLACES_MS[0]));
  expect(end({ screens: 1 })).toBeGreaterThan(5000 + PLACES_MS[0]); // the big screen first
  expect([end({ top: [{ score: 0 }, { score: 0 }] }), end(teams(0, 0)), end({ me: { solo: true } }), end({ phase: "board" })]).toEqual([0, 0, 0, 0]);
});
