import { expect, test } from "bun:test";
import { COUNTRIES, FREE, countryFor, sizeOf } from "../src/shared/battle";
import { NEAR } from "../src/shared/near";
import { dealLand, pickFor, stepsFrom, take, within } from "../src/worker/land";

/** The maps that sides fight for, and who may take what. */
const MAPS = Object.entries(NEAR) as [string, number[][]][];
const GAMES = [[2, 5], [2, 12], [3, 12], [4, 12], [2, 20], [3, 20], [4, 20], [4, 60]] as const; // sides, questions
const inOnePiece = (near: number[][], some: number[]) => {
  const seen = new Set([some[0]!]);
  for (const r of seen) for (const x of near[r]!) if (some.includes(x)) seen.add(x);
  return seen.size === some.length;
};

test("every country that can be chosen has its map, drawn and named, and all of it can be reached", async () => {
  expect(Object.keys(NEAR)).toEqual([...COUNTRIES]);
  for (const [code, near] of MAPS) {
    const { w, h, regions } = await Bun.file(`src/client/lands/${code}.json`).json();
    expect([code, regions.length]).toEqual([code, near.length]);
    for (const { name, at: [x, y], d } of regions) expect([code, Boolean(name.en ?? name), d.startsWith("M"), x > 0 && x < w && y > 0 && y < h]).toEqual([code, true, true, true]);
    expect([code, stepsFrom(near, 0).every(Number.isFinite)]).toEqual([code, true]);
    near.forEach((some, r) => some.forEach((x) => expect(near[x]).toContain(r)));
  }
});

test("each side starts with as many regions, in one piece, around a castle of its own, and some are free", () => {
  let whole = 0, all = 0;
  for (const [code, near] of MAPS) for (const [sides, questions] of GAMES) {
    const land = dealLand(near, sides, questions), sizes = Array.from({ length: sides }, (_, side) => sizeOf(land.owners, side));
    expect([code, new Set(sizes).size]).toEqual([code, 1]);
    expect(land.owners).toContain(FREE);
    for (let side = 0; side < sides; side++) {
      expect(sizeOf(land.castles, side)).toBe(1);
      expect(land.owners[land.castles.indexOf(side)]).toBe(side);
      all++;
      whole += Number(inOnePiece(near, land.owners.flatMap((owner, r) => (owner === side ? [r] : []))));
    }
  }
  expect(whole / all).toBeGreaterThan(0.98); // on a map in a line, two may stand in a third one's way
});

test("the free regions go first, then those of the others, one at a time and never a castle: nobody is ever out", () => {
  for (const [, near] of MAPS) for (const [sides, questions] of GAMES) {
    const land = dealLand(near, sides, questions);
    for (let n = 0; n < 60; n++) {
      const side = Math.floor(Math.random() * (n % 2 ? sides : 1)), from = within(near, land, side), free = sizeOf(land.owners, FREE), before = [...land.owners];
      if (!from.length) {
        expect(sizeOf(land.owners, side)).toBe(near.length - sides + 1); // all but the others' castles
        continue;
      }
      if (free) expect(from.every((r) => land.owners[r] === FREE)).toBe(true);
      const region = pickFor(near, land, side, from);
      expect(from).toContain(region);
      expect(land.castles[region]).toBe(FREE);
      expect(take(land, side, region)).toEqual({ region, side, from: before[region]! });
      expect(land.owners.flatMap((owner, r) => (owner !== before[r] ? [r] : []))).toEqual([region]);
      for (let other = 0; other < sides; other++) expect(sizeOf(land.owners, other)).toBeGreaterThan(0);
    }
  }
});

test("a side takes what lies beside its own, where there is any", () => {
  const near = [[1], [0, 2], [1, 3], [2, 4], [3]]; // five in a line
  const castles = [0, FREE, FREE, FREE, 1];
  expect(within(near, { owners: [0, FREE, FREE, FREE, 1], castles }, 0)).toEqual([1]);
  expect(within(near, { owners: [0, 1, FREE, FREE, 1], castles }, 0)).toEqual([2, 3]); // none of the free ones touches it: any of them
  expect(within(near, { owners: [0, 0, 1, 1, 1], castles }, 0)).toEqual([2]);
  expect(within(near, { owners: [0, 0, 0, 0, 1], castles }, 0)).toEqual([]);
});

test("a battle begins on Romania's map in Romanian, else where somebody is, else on the world's, and always on the one they chose last", () => {
  expect([countryFor(null, "ro", "DE", "US"), countryFor(null, "ro", "MD", "RO"), countryFor(null, "ro", null, undefined)]).toEqual(["RO", "MD", "RO"]);
  expect([countryFor(null, "en", "DE", "US"), countryFor(null, "en", null, "US"), countryFor(null, "en", undefined, undefined)]).toEqual(["DE", "US", "world"]);
  expect([countryFor(null, "en", "JP", "US"), countryFor("FR", "ro", "DE", "US"), countryFor("nowhere", "en", "IT", undefined)]).toEqual(["world", "FR", "IT"]); // no map of Japan
});
