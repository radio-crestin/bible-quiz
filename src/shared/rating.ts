/**
 * How good somebody is at playing online, as in chess: who beats stronger ones gains more, who loses to weaker ones loses more (Elo's rule, among as many as there are, each against each).
 * With the site's own rule over it: the first always gains, the second gains a little when there are three or more, and everybody after them loses. So it is not the same sum for all together.
 */
export const START = 1000;
const MOVES = 40; // the most that one game can bring
const SPREAD = 400; // whoever has so many more than another wins ten times as often
const LEAST = 2;
const SECOND = 8; // the most for a second place
const WORST = 24; // and the most that is lost

/** `place`: from 1, the same for those who are level. */
export interface Rated { rating: number; place: number }

const expected = (mine: number, other: number) => 1 / (1 + 10 ** ((other - mine) / SPREAD));
const within = (least: number, n: number, most: number) => Math.max(least, Math.min(most, n));

/** What the game brings each of them, in the same order. Alone there is nothing to win. */
export function changes(all: readonly Rated[]): number[] {
  const last = Math.max(...all.map((one) => one.place)), n = all.length;
  return all.map((one, i) => {
    if (n < 2) return 0;
    const against = all.filter((_, j) => j !== i), sum = against.reduce((sum, other) => sum + (one.place < other.place ? 1 : one.place === other.place ? 0.5 : 0) - expected(one.rating, other.rating), 0);
    const by = Math.round((MOVES * sum) / against.length);
    if (one.place === 1) return last === 1 ? Math.max(0, by) : within(LEAST, by, MOVES);
    if (one.place === 2 && n > 2) return within(1, by, SECOND);
    return within(-WORST, by, -LEAST);
  });
}

/** How strong a robot is that gets this share of the questions right (0.35 to 0.85): so beating them again and again brings less and less. */
export const robotRating = (right: number) => Math.round(START - 200 + ((right - 0.35) / 0.5) * 500);

/** How somebody stands after a game: what they had, and what they have. */
export interface Moved { from: number; to: number }
/** One line of the ranking. `passed`: on this game's way up they were left behind, or they went by on the way down. */
export interface Rung { place: number; name: string; points: number; me: boolean; passed?: true }
/** `was`: the place before the game; `of`: how many there are. */
export interface Ladder { rungs: Rung[]; was?: number; of: number }
