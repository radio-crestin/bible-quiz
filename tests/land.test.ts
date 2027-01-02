import { expect, test } from "bun:test";
import { COUNTRIES, FREE, type Land, countryFor, sizeOf, worthOf } from "../src/shared/battle";
import { AROUND, WIDE } from "../scripts/make/stands";
import type { Shapes } from "../src/client/lands";
import { ringsOf } from "../src/client/outline";
import { NARROW, NEAR } from "../src/shared/near";
import { baseFor, conquer, emptyLand, fill, forAttack, forBase, forFree, settleAt, stepsFrom, turnsFor } from "../src/worker/land";

/** The maps that sides fight for, and who may take what. */
const MAPS = Object.entries(NEAR) as [string, number[][]][];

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

test("a base never stands beside another one, whoever chose first and wherever, but where a map is too small for that", () => {
  for (const [code, near] of MAPS) for (const sides of [2, 3, 4]) for (let n = 0; n < 20; n++) {
    const land = emptyLand(near, sides);
    expect(land.owners.every((owner) => owner === FREE)).toBe(true);
    for (let side = 0; side < sides; side++) {
      const from = forBase(near, land, sides - side - 1);
      expect([code, from.length > 0 && from.every((r) => land.owners[r] === FREE)]).toEqual([code, true]);
      const region = n % 2 ? baseFor(near, land, from) : from[Math.floor(Math.random() * from.length)]!; // the site chooses, or a player as they like
      expect(from).toContain(region);
      settleAt(land, side, region);
      expect([land.owners[region], land.bases[region], land.worth[region], land.towers[side]]).toEqual([side, side, 1000, 3]);
    }
    if (near.length > 9) for (let a = 0; a < sides; a++) for (let b = 0; b < a; b++) expect([code, near[land.bases.indexOf(a)]!.includes(land.bases.indexOf(b))]).toEqual([code, false]);
  }
});

test("the towers of a base stand wholly inside their region, on every map, and none is offered where they would be too small to see", async () => {
  await Promise.all(MAPS.map(async ([code, near]) => {
    const { w, h, regions }: Shapes = await Bun.file(`src/client/lands/${code}.json`).json(), phone = Math.min(358 / w, 430 / h);
    const outside = regions.flatMap(({ name, base: [x, y, by], d }) => {
      const lines = ringsOf(d).flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]!] as const)), around = AROUND.map(([a, b]) => [x + a * by, y + b * by] as const);
      const over = around.filter(([a, b]) => lines.reduce((is, [[ax, ay], [bx, by]]) => (ay > b !== by > b && a < ((bx - ax) * (b - ay)) / (by - ay) + ax ? !is : is), false) === false && Math.min(...lines.map(([p, q]) => away([a, b], p, q))) > 1);
      // Nor does a bay reach in between the towers: no corner of the border lies among them.
      const among = lines.filter(([[a, b]]) => around.every(([ax, ay], i) => { const [bx, by] = around[(i + 1) % around.length]!; return ((bx - ax) * (b - ay) - (by - ay) * (a - ax)) / Math.hypot(bx - ax, by - ay) > 1; }));
      return over.length + among.length ? [name] : [];
    });
    expect([code, outside]).toEqual([code, []]);
    const narrow = regions.flatMap(({ base }, r) => (base[2] * WIDE * phone < 18 ? [r] : []));
    expect([code, NARROW[code] ?? []]).toEqual([code, narrow]);
    for (const sides of [2, 3, 4]) for (let n = 0; n < 20; n++) {
      const land = emptyLand(near, sides);
      for (let side = 0; side < sides; side++) { const from = forBase(near, land, sides - side - 1, narrow); expect([code, from.filter((r) => narrow.includes(r))]).toEqual([code, []]); settleAt(land, side, from[Math.floor(Math.random() * from.length)]!); }
      if (near.length > 9) expect([code, land.bases.flatMap((a, r) => (a === FREE ? [] : near[r]!.filter((x) => land.bases[x] !== FREE)))]).toEqual([code, []]);
    }
  }));
});
/** How far a point is from a line. */
const away = ([x, y]: readonly [number, number], [ax, ay]: readonly number[], [bx, by]: readonly number[]) => { const along = Math.max(0, Math.min(1, ((x - ax!) * (bx! - ax!) + (y - ay!) * (by! - ay!)) / ((bx! - ax!) ** 2 + (by! - ay!) ** 2 || 1))); return Math.hypot(x - ax! - along * (bx! - ax!), y - ay! - along * (by! - ay!)); };

const LINE = [[1], [0, 2], [1, 3], [2, 4], [3]]; // five in a line
const land = (owners: number[], bases = owners.map(() => FREE), towers = [3, 3]): Land => ({ owners, bases, worth: owners.map((owner, r) => (owner === FREE ? 0 : bases[r] === owner ? 1000 : 200)), towers });

test("free land is won beside one's own, where there is any left, and never what another one has marked", () => {
  const near = LINE;
  expect(forFree(near, land([0, FREE, FREE, FREE, 1]), 0)).toEqual([1]);
  expect(forFree(near, land([0, FREE, FREE, FREE, 1]), 0, [1])).toEqual([2, 3]); // somebody has marked it: any other one
  expect(forFree(near, land([0, 1, FREE, FREE, 1]), 0)).toEqual([2, 3]);
  expect(forFree(near, land([0, 0, 1, 1, 1]), 0)).toEqual([]);
});

test("what lies beside one's own may be attacked, in the last round anything; and one's own base only while a tower is down", () => {
  const bases = [0, FREE, FREE, FREE, 1];
  expect(forAttack(LINE, land([0, 0, 1, 1, 1], bases), 0)).toEqual([2]);
  expect(forAttack(LINE, land([0, 0, 1, 1, 1], bases), 0, true)).toEqual([2, 3, 4]);
  expect(forAttack(LINE, land([0, 0, 1, 1, 1], bases, [2, 3]), 0)).toEqual([2, 0]);
  expect(forAttack(LINE, land([0, 0, 0, 0, 0], bases, [2, 0]), 0)).toEqual([]); // there is nobody left
});

test("with its last tower a base brings all the land of its side, each region worth what it was, and is a base no more", () => {
  const all = land([0, 0, 1, 1, 1], [0, FREE, FREE, FREE, 1], [3, 1]), before = worthOf(all, 0) + worthOf(all, 1);
  conquer(all, 0, 1);
  expect([all.owners, all.bases, all.towers]).toEqual([[0, 0, 0, 0, 0], [0, FREE, FREE, FREE, FREE], [3, 0]]);
  expect(worthOf(all, 0)).toBe(before);
});

test("in the war each side comes first, in the middle and last as often as the others; three of them in every order there is", () => {
  const orders = turnsFor([2, 0, 1], 6);
  expect(new Set(orders.map(String)).size).toBe(6);
  for (const sides of [2, 3, 4]) {
    const all = turnsFor(Array.from({ length: sides }, (_, i) => i), sides * 2);
    for (const order of all) expect(order.toSorted()).toEqual(Array.from({ length: sides }, (_, i) => i));
    for (let at = 0; at < sides; at++) for (let side = 0; side < sides; side++) expect(all.filter((order) => order[at] === side).length).toBe(2);
  }
});

test("land that nobody answers for is dealt out to whoever has least, until none is free", () => {
  for (const [code, near] of MAPS) for (const sides of [2, 3, 4]) {
    const all = emptyLand(near, sides), those = Array.from({ length: sides }, (_, side) => side);
    for (const side of those) settleAt(all, side, baseFor(near, all, forBase(near, all)));
    fill(near, all, those);
    const sizes = those.map((side) => sizeOf(all.owners, side));
    expect([code, all.owners.includes(FREE), Math.max(...sizes) - Math.min(...sizes) <= 1]).toEqual([code, false, true]);
  }
});

test("a battle begins on Romania's map in Romanian, else where somebody is, else on the world's, and always on the one they chose last", () => {
  expect([countryFor(null, "ro", "DE", "US"), countryFor(null, "ro", "MD", "RO"), countryFor(null, "ro", null, undefined)]).toEqual(["RO", "MD", "RO"]);
  expect([countryFor(null, "en", "DE", "US"), countryFor(null, "en", null, "US"), countryFor(null, "en", undefined, undefined)]).toEqual(["DE", "US", "world"]);
  expect([countryFor(null, "en", "JP", "US"), countryFor("FR", "ro", "DE", "US"), countryFor("nowhere", "en", "IT", undefined)]).toEqual(["world", "FR", "IT"]); // no map of Japan
});
