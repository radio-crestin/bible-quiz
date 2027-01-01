import { FREE, type Land, type Taken, sizeOf } from "../shared/battle";

/** The map that sides fight for: who starts where, and what may be won. It knows no players, clock or screen. */

type Near = readonly (readonly number[])[];
const oneOf = <T>(some: readonly T[]): T => some[Math.floor(Math.random() * some.length)]!;
/** The best of them by this measure, and any of those that are equally good. */
function best<T>(some: readonly T[], by: (one: T) => number): T {
  const marks = some.map(by), most = Math.max(...marks);
  return oneOf(some.filter((_, i) => marks[i] === most));
}

/** How many regions away each one is. */
export function stepsFrom(near: Near, start: number): number[] {
  const away = near.map(() => Infinity), queue = [start];
  away[start] = 0;
  for (const at of queue) for (const next of near[at]!) {
    if (away[next] !== Infinity) continue;
    away[next] = away[at]! + 1;
    queue.push(next);
  }
  return away;
}

/** How many regions each side starts with: all the same, so that about half of the questions fill the rest, and in the other half they take from each other. */
export const startsWith = (regions: number, sides: number, questions: number) =>
  Math.max(1, Math.min(Math.floor((regions - 1) / sides), Math.round((regions - questions / 2) / sides)));

const TRIES = 60;
/** Everybody's own part of the map: castles far from each other, and around each the same number of regions, in one piece where the map lets it be. */
export function dealLand(near: Near, sides: number, questions: number): Land {
  const each = startsWith(near.length, sides, questions), steps = near.map((_, i) => stepsFrom(near, i)), regions = near.map((_, i) => i);
  let kept: (Land & { mark: number }) | null = null;
  for (let i = 0; i < TRIES; i++) {
    const homes = [oneOf(regions)];
    while (homes.length < sides) homes.push(best(regions.filter((r) => !homes.includes(r)), (r) => Math.min(...homes.map((h) => steps[h]![r]!))));
    const castles = regions.map((r) => homes.indexOf(r)), owners = [...castles];
    let whole = true;
    for (let n = 1; n < each; n++) for (let side = 0; side < sides; side++) {
      const free = regions.filter((r) => owners[r] === FREE), beside = free.filter((r) => near[r]!.some((x) => owners[x] === side));
      if (!beside.length) whole = false;
      // Close to the own castle and far from the others', so that nobody is shut in.
      const others = homes.filter((_, other) => other !== side);
      owners[best(beside.length ? beside : free, (r) => Math.min(...others.map((h) => steps[h]![r]!)) - 2 * steps[homes[side]!]![r]!)] = side;
    }
    const mark = (whole ? 1000 : 0) + Math.min(...homes.flatMap((a, x) => homes.slice(x + 1).map((b) => steps[a]![b]!)));
    if (!kept || mark > kept.mark) kept = { owners, castles, mark };
  }
  return { owners: kept!.owners, castles: kept!.castles };
}

/** What a side may take now: free regions beside its own, or any free one; and once none is free, those of others beside its own, or any. Never a castle. */
export function within(near: Near, { owners, castles }: Land, side: number): number[] {
  const all = owners.flatMap((owner, r) => (owner !== side && castles[r] === FREE ? [r] : []));
  const free = all.filter((r) => owners[r] === FREE), some = free.length ? free : all;
  const beside = some.filter((r) => near[r]!.some((x) => owners[x] === side));
  return beside.length ? beside : some;
}

/** What the game takes for a side that didn't choose: from whoever has the most, and where the side has the most neighbours of its own. */
export const pickFor = (near: Near, { owners }: Land, side: number, from: readonly number[]) =>
  best(from, (r) => (owners[r] === FREE ? 0 : 100 * sizeOf(owners, owners[r]!)) + near[r]!.filter((x) => owners[x] === side).length);

export function take({ owners }: Land, side: number, region: number): Taken {
  const from = owners[region]!;
  owners[region] = side;
  return { region, side, from };
}
