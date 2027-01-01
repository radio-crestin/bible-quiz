import { expect, test } from "bun:test";
import type { View } from "../src/shared/protocol";
import { HOLD_MS, PLACES_MS, heldUntil, isShown, paceOf, suspenseUntil } from "../src/client/pace";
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

test("the bar of a question's time is drawn no more often than the eye needs: at most 24 times a second and never for less than a pixel; only where such a step would be seen does it glide", () => {
  for (let px = 1; px <= 4000; px += 37) for (const ms of [1, 700, 3000, 12_000, 20_000, 60_000, 240_000]) {
    const pace = paceOf(px, ms), steps = Number(/^steps\((\d+)\)$/.exec(pace)?.[1] ?? NaN);
    if (pace === "linear") expect(px / (ms / 1000)).toBeGreaterThan(4 * 23); // it is fast
    else {
      expect(px / steps).toBeLessThanOrEqual(4);
      expect(steps).toBeLessThanOrEqual(px);
      expect(steps / (ms / 1000)).toBeLessThanOrEqual(24 + 1000 / ms);
    }
  }
  expect([paceOf(366, 20_000), paceOf(656, 20_000), paceOf(1766, 20_000)]).toEqual(["steps(366)", "steps(480)", "steps(480)"]); // a phone, an iPad, a big screen
  expect(paceOf(0, 20_000)).toBe("linear"); // not on show
});
