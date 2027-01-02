import { FREE, type Land, TOWERS, WORTH, sizeOf } from "../shared/battle";

/** The map that sides fight for: what each may choose, and what the site would choose for them. It knows no players, clock or screen. */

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

/** A map where nobody has anything yet. */
export const emptyLand = (near: Near, sides: number): Land => ({ owners: near.map(() => FREE), bases: near.map(() => FREE), worth: near.map(() => 0), towers: Array.from({ length: sides }, () => 0) });

const all = (land: Land) => land.owners.map((_, r) => r);
const freeIn = (land: Land) => all(land).filter((r) => land.owners[r] === FREE);
const touches = (near: Near, { owners }: Land, region: number, side: number) => near[region]!.some((x) => owners[x] === side);

/** Whether so many more bases find a place, none beside another. */
const fits = (near: Near, places: readonly number[], more: number): boolean => more < 1 || places.some((r) => fits(near, places.filter((x) => x > r && !near[r]!.includes(x)), more - 1));
/** Where a base may stand: on free land with room for its towers (`narrow`: the regions without), never beside another one, and so that those who choose after it (`more`) find such a place too. Only where a map is too small for that, anywhere that is free. */
export function forBase(near: Near, land: Land, more = 0, narrow: readonly number[] = []): number[] {
  const any = freeIn(land), roomy = any.filter((r) => !narrow.includes(r)), free = roomy.length ? roomy : any, apart = free.filter((r) => near[r]!.every((x) => land.bases[x] === FREE));
  const kind = apart.filter((r) => fits(near, apart.filter((x) => x !== r && !near[r]!.includes(x)), more));
  return kind.length ? kind : apart.length ? apart : free;
}

/** What a side may win of the free land: beside its own, or where none of that is left any of it. `taken`: what others have marked already. */
export function forFree(near: Near, land: Land, side: number, taken: readonly number[] = []): number[] {
  const free = freeIn(land).filter((r) => !taken.includes(r)), beside = free.filter((r) => touches(near, land, r, side));
  return beside.length ? beside : free;
}

/** What a side may attack: what others have beside its own land, in the `last` round anything of theirs; and its own base, to put up a tower that fell. */
export function forAttack(near: Near, land: Land, side: number, last = false): number[] {
  const theirs = all(land).filter((r) => land.owners[r] !== side && land.owners[r] !== FREE), beside = theirs.filter((r) => touches(near, land, r, side));
  const own = land.towers[side]! < TOWERS ? all(land).filter((r) => land.bases[r] === side) : [];
  return theirs.length ? [...(last || !beside.length ? theirs : beside), ...own] : [];
}

/** Far from the other bases, and with many ways out. */
export function baseFor(near: Near, land: Land, from: readonly number[]): number {
  const others = all(land).filter((r) => land.bases[r] !== FREE).map((r) => stepsFrom(near, r));
  return best(from, (r) => 2 * Math.min(4, ...others.map((steps) => steps[r]!)) + Math.min(5, near[r]!.length) + Math.random());
}
/** With the most free land around it, and close to what the side has. */
export const freeFor = (near: Near, land: Land, side: number, from: readonly number[]) =>
  best(from, (r) => near[r]!.filter((x) => land.owners[x] === FREE).length + 2 * near[r]!.filter((x) => land.owners[x] === side).length + 2 * Math.random());
/** What is worth much, of whoever is ahead or took something last; and a base whose towers fall. Its own base only when one tower is left. */
export const attackFor = (land: Land, side: number, from: readonly number[], ahead?: number, foe?: number) =>
  best(from, (r) => {
    const owner = land.owners[r]!, base = land.bases[r] === owner, towers = land.towers[owner]!;
    if (owner === side) return towers === 1 ? 5 : -5;
    return (base ? [0, 7, 3, 1][towers]! : land.worth[r]! / 100) + (owner === ahead ? 1.5 : 0) + (owner === foe ? 1.5 : 0) + 3 * Math.random();
  });

/** A base and its three towers. */
export function settleAt(land: Land, side: number, region: number) {
  land.owners[region] = land.bases[region] = side;
  land.worth[region] = WORTH.base;
  land.towers[side] = TOWERS;
}
export function take(land: Land, side: number, region: number, worth: number) {
  land.owners[region] = side;
  land.worth[region] = worth;
}
/** The last tower fell: all that the side had is the conqueror's, each worth what it was, and no base is left there. */
export function conquer(land: Land, side: number, from: number) {
  land.owners = land.owners.map((owner) => (owner === from ? side : owner));
  land.bases = land.bases.map((base) => (base === from ? FREE : base));
  land.towers[from] = 0;
}

/**
 * Who has their turn when, by round: as fair as it goes, as each side comes first, second and last about as often. Three sides in six rounds have every order there is, once.
 */
export function turnsFor(sides: readonly number[], rounds: number): number[][] {
  const n = sides.length, turned = (by: number, back: boolean) => { const all = [...sides.slice(by), ...sides.slice(0, by)]; return back ? [all[0]!, ...all.slice(1).reverse()] : all; };
  return Array.from({ length: rounds }, (_, round) => turned(round % n, n > 2 && round % (2 * n) >= n));
}

/** What nobody wanted to answer for goes to those who have least, so that the war can begin. */
export function fill(near: Near, land: Land, sides: readonly number[]) {
  for (let free = freeIn(land); free.length; free = freeIn(land)) {
    const side = best(sides, (one) => -sizeOf(land.owners, one));
    take(land, side, freeFor(near, land, side, forFree(near, land, side)), WORTH.share);
  }
}
