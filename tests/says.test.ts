import { afterAll, expect, test } from "bun:test";
import { h, render } from "preact";
import { FREE } from "../src/shared/battle";

/** What a battle's map says to each of them. The browser is played here, and taken away again for the other tests. */
const nothing = () => {};
const played = { localStorage: { getItem: () => null, setItem: nothing, removeItem: nothing }, location: { pathname: "/", origin: "http://x", search: "" }, history: { state: null, replaceState: nothing, pushState: nothing }, document: { documentElement: {}, addEventListener: nothing, querySelector: () => ({}), title: "" }, addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }), navigator: { languages: ["ro"], language: "ro", userAgent: "" } };
const had = Object.keys(played).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries(played)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const { LandMap, mapSays } = await import("../src/client/battle");
const { lang } = await import("../src/client/words"), before = lang.value; // another test may have read the page's words already, in its own language
lang.set("ro");
afterAll(() => { lang.set(before); for (const [name, was] of had) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });

const shapes = { w: 1, h: 1, regions: [{ name: "Alba și Sibiu", d: "", at: [0, 0], room: 1 }] } as never;
/** Dan's side, 1, has just won the region of `from`. */
const view = (from: number, alone: boolean) => ({ index: 3, teamNames: alone ? { 0: "Ana", 1: "Dan", 2: "Eva" } : {}, battle: { alone: alone || undefined, took: [{ region: 0, side: 1, from }] } }) as never;
const says = (from: number, alone: boolean, me?: { name: string; team: number }) => mapSays(view(from, alone), shapes, me as never).title;

test("whoever loses a region is spoken to, and the others hear whose it was", () => {
  expect(says(0, true, { name: "", team: 0 })).toBe("Dan a cucerit Alba și Sibiu de la tine!"); // alone, where they have no name
  expect(says(0, true, { name: "Ana", team: 0 })).toBe("Dan a cucerit Alba și Sibiu de la tine!");
  expect(says(0, false, { name: "Ana", team: 0 })).toBe("Verde a cucerit Alba și Sibiu de la voi!");
  for (const other of [{ name: "Eva", team: 2 }, undefined]) expect(says(0, true, other)).toBe("Dan a cucerit Alba și Sibiu de la Ana!");
  expect(says(0, true, { name: "Dan", team: 1 })).toBe("Ai cucerit Alba și Sibiu de la Ana!");
  expect(says(0, false, { name: "Dan", team: 1 })).toBe("Ați cucerit Alba și Sibiu de la Albastru!");
  expect(says(FREE, true, { name: "Ana", team: 0 })).toBe("Dan a cucerit Alba și Sibiu!");
});

test("a map takes presses only where there is a region to choose: as a picture in a key it leaves them to the key, which in the app would else never hear of them", () => {
  const taken: number[] = [], page = { nodeType: 1, childNodes: [], firstChild: null, insertBefore: nothing };
  const drawn = (more: object) => { let svg: any; render(h(() => ((svg = LandMap({ shapes, label: "", ...more })), null), {}), page as never); return svg.props; };
  for (const picture of [{}, { owners: [1] }, { gold: [0] }]) expect(drawn(picture).onClick).toBeUndefined();
  drawn({ gold: [0], onTake: (region: number) => taken.push(region) }).onClick({ target: { getAttribute: () => "0" } });
  expect(taken).toEqual([0]);
  render(null, page as never);
});
