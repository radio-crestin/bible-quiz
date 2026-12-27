import type { Question } from "./quiz";

const FULL: Record<Question["points"], number> = { normal: 1000, double: 2000, none: 0 };

/** Kahoot's rule: all the points in the first half second, down to half of them at the last moment. */
export function pointsFor(points: Question["points"], ms: number, seconds: number): number {
  const full = FULL[points];
  if (ms < 500) return full;
  return Math.round(full * (1 - Math.min(ms / (seconds * 1000), 1) / 2));
}

export const sameChoice = (a: number[], b: number[]) => a.length === b.length && a.every((n) => b.includes(n));
