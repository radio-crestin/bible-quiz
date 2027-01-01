/**
 * What somebody got right and wrong, so that their next questions fit them: src/client/memory.ts keeps it in their browser, and src/worker/memory.ts with their account.
 * By the question's id: how many times in a row it was right since it was missed, KNOWN once that is enough or it never was missed, and the day of the last answer.
 */
export type Known = Record<string, [right: number, day: number]>;
/** `level`: how hard the questions are that they get, from 0, the easiest, to 1. `at`: when they last played. */
export interface Memory { level: number; at: number; known: Known }
export const NEW: Memory = { level: 0.35, at: 0, known: {} };

export const KNOWN = 3;
/** So many days after a miss it comes back, and so many after each time it was right again. */
const WAITS = [1, 3, 10];
const AIM = 0.75; // of a game's questions are right, when they are as hard as they should be
const STEP = 0.4, MOST_DOWN = 0.14; // the level follows slowly: one good game is not punished by a hard one
const FEW = 5; // answers say nothing yet
const MOST = 1500; // questions that are remembered
const MOST_SEEN = 600; // and that a game is told of

export const dayOf = (at: number) => Math.floor(at / 86_400_000);
/** Only the site's own questions come again: those of a quiz somebody made stay in it. */
export const isOurs = (id: string) => /^(rc|eb)-[\w-]{1,40}$/.test(id);

const isDue = ([right, last]: Known[string], day: number) => right < KNOWN && day - last >= WAITS[right]!;

/** After one answer. Right again before its time says little: it still comes back when it would have. */
export function withAnswer(known: Known, id: string, right: boolean, day: number): Known {
  const was = known[id];
  if (!right) return { ...known, [id]: [0, day] };
  if (!was || was[0] >= KNOWN) return { ...known, [id]: [KNOWN, day] };
  return isDue(was, day) ? { ...known, [id]: [was[0] + 1, day] } : known;
}

/** The questions to ask again now, those that wait the longest first. */
export const dueIn = (known: Known, day: number) => Object.entries(known).filter(([, one]) => isDue(one, day)).sort(([, a], [, b]) => a[1] - b[1]).map(([id]) => id);
/** And those they had lately, which are not asked while there are others. */
export const seenIn = (known: Known, day: number) => Object.entries(known).filter(([, one]) => !isDue(one, day)).sort(([, a], [, b]) => b[1] - a[1]).slice(0, MOST_SEEN).map(([id]) => id);

/** After a game: more right than there should be, and the next one is a little harder; fewer, a little easier. */
export function levelAfter(level: number, right: number, asked: number): number {
  if (asked < FEW) return level;
  const by = Math.max(-MOST_DOWN, (right / asked - AIM) * STEP);
  return Math.round(Math.max(0, Math.min(1, level + by)) * 1000) / 1000;
}

/** Of one person on two devices: each question as it was answered last, and the level of who played last. */
export function together(a: Memory, b: Memory): Memory {
  const known = { ...a.known };
  for (const [id, one] of Object.entries(b.known)) {
    const other = known[id];
    if (!other || one[1] > other[1] || (one[1] === other[1] && one[0] < other[0])) known[id] = one;
  }
  return { level: (b.at > a.at ? b : a).level, at: Math.max(a.at, b.at), known: kept(known) };
}
/** The latest, and before all the missed ones. */
export function kept(known: Known): Known {
  const all = Object.entries(known);
  return all.length <= MOST ? known : Object.fromEntries(all.sort(([, a], [, b]) => Number(a[0] >= KNOWN) - Number(b[0] >= KNOWN) || b[1] - a[1]).slice(0, MOST));
}

/** What a game is told of whoever opens it: `missed` only when they play alone, as with others it would tell on them, and be no help to the rest. */
export interface Taste { level: number; seen: string[]; missed: string[] }
