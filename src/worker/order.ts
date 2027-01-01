/** Which of the questions drawn are asked, and in which order, so that a game begins well, gets harder, and ends well. */

/** `ease`: which part of the people who were asked got it right, from 0 to 1. */
export interface Eased<Q> { q: Q; ease: number }

const FIRST = -0.3, HARDEST = 0.25, LAST = -0.15; // how far from the level: at the beginning, at two thirds of the game, and at its end
const PEAK = 2 / 3;
const MOST_MISSED = 1 / 5; // of a game are questions to try again: more would feel like homework

/** How hard the question at this place should be, next to the level: the first one or two are easy, then it climbs, and the last one is easier again. */
export function curve(i: number, count: number, easyStart = 1): number {
  if (i < easyStart) return FIRST;
  if (i === count - 1) return LAST;
  const at = i / Math.max(1, count - 1);
  return at < PEAK ? FIRST + ((HARDEST - FIRST) * at) / PEAK : HARDEST - ((HARDEST - LAST) * (at - PEAK)) / (1 - PEAK);
}

/** `some`: at least as many as are asked, all different. `missed`: those to try again, which take the place of others in the middle of the game, never two in a row. */
export function arrange<Q>(some: readonly Eased<Q>[], missed: readonly Eased<Q>[], count: number, level: number): Eased<Q>[] {
  const n = Math.min(count, some.length + missed.length), most = Math.min(missed.length, Math.floor(n * MOST_MISSED));
  const again = missed.slice(0, most > 1 ? Math.ceil(most / 2 + Math.random() * (most / 2)) : most), places = new Set<number>(); // not as many each time
  const free = () => Array.from({ length: Math.max(0, n - 3) }, (_, i) => i + 2).filter((i) => !places.has(i) && !places.has(i - 1) && !places.has(i + 1));
  for (const _ of again) { const left = free(); if (left.length) places.add(left[Math.floor(Math.random() * left.length)]!); }
  // The easiest is at 0 and the hardest at 1, whatever the numbers are: what counts is how they compare.
  const left = some.toSorted((a, b) => b.ease - a.ease).map((one, i, all) => ({ one, hard: all.length > 1 ? i / (all.length - 1) : 0.5 }));
  const easyStart = Math.random() < 0.5 ? 1 : 2, asked: Eased<Q>[] = [];
  for (let i = 0, tried = 0; i < n; i++) {
    if ((places.has(i) && tried < again.length) || !left.length) { asked.push(again[tried++] ?? missed[tried - 1]!); continue; }
    const want = Math.max(0, Math.min(1, level + curve(i, n, easyStart))), far = left.map(({ hard }) => Math.abs(hard - want));
    asked.push(left.splice(far.indexOf(Math.min(...far)), 1)[0]!.one);
  }
  return asked;
}
