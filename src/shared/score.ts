/** Kahoot's rule: `full`, all the question's points, in the first half second, down to half of them at the last moment. */
export function pointsFor(full: number, ms: number, seconds: number): number {
  if (ms < 500) return full;
  return Math.round(full * (1 - Math.min(ms / (seconds * 1000), 1) / 2));
}

export const sameChoice = (a: number[], b: number[]) => a.length === b.length && a.every((n) => b.includes(n));
