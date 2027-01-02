/** Kahoot's rule: `full`, all the question's points, in the first half second, down to half of them at the last moment. */
export function pointsFor(full: number, ms: number, seconds: number): number {
  if (ms < 500) return full;
  return Math.round(full * (1 - Math.min(ms / (seconds * 1000), 1) / 2));
}

export const sameChoice = (a: number[], b: number[]) => a.length === b.length && a.every((n) => b.includes(n));

/** Not set, the leaderboard is shown after each of the first so many questions, and then after every so many. */
const USUAL = 3;

/**
 * After which of a game's questions (1 is the first) the leaderboard is shown. `every`: after how many, as the quiz or whoever leads
 * the game chose; 0 is never. Not set: after each of the first three, as everybody wants to know how they began, then after every third.
 * After the last question comes the podium, so never there.
 */
export function leaderboardsAfter(questions: number, every?: number): number[] {
  const all = Array.from({ length: Math.max(0, questions - 1) }, (_, i) => i + 1);
  return all.filter((n) => (every === undefined ? n <= USUAL || n % USUAL === 0 : every > 0 && n % every === 0));
}

/** Without a big screen the phones show the leaderboard with the answer, for this long before the game goes on. */
export const BOARD_AFTER_MS = 3600;

/** Between telling everyone that a question opens and opening it, so that all open together. */
export const LEAD_MS = 400;
