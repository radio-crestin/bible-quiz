import { afterAll, expect, test } from "bun:test";
import { h, render } from "preact";
import { FREE, type News } from "../src/shared/battle";

/** What a battle's map says to each of them. The browser is played here, and taken away again for the other tests. */
const nothing = () => {};
const played = { localStorage: { getItem: () => null, setItem: nothing, removeItem: nothing }, location: { pathname: "/", origin: "http://x", search: "" }, history: { state: null, replaceState: nothing, pushState: nothing }, document: { documentElement: {}, addEventListener: nothing, querySelector: () => ({}), title: "" }, addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }), navigator: { languages: ["ro"], language: "ro", userAgent: "" } };
const had = Object.keys(played).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries(played)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const { LandMap, Sides, changeOf, mapSays } = await import("../src/client/battle"), { signed } = await import("../src/shared/names"), { comesAnew } = await import("../src/client/bible");
const { lang } = await import("../src/client/words"), before = lang.value; // another test may have read the page's words already, in its own language
lang.set("ro");
afterAll(() => { lang.set(before); for (const [name, was] of had) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });

const shapes = { w: 1, h: 1, regions: [{ name: "Alba și Sibiu", d: "", at: [0, 0], room: 1 }] } as never;
/** What has just happened, for three who play each for themselves, or in teams. The first region is a plain one; in the second stands Ana's base, with two towers. */
const view = (news: News, alone: boolean, more: object = {}) => ({ index: 3, teamNames: alone ? { 0: "Ana", 1: "Dan", 2: "Eva" } : {}, teams: [0, 1, 2].map((n) => ({ n, score: 1000, gained: news.what === "held" && n === news.side ? 100 : 0 })), battle: { alone: alone || undefined, stage: "war", land: { owners: [1, 0], bases: [FREE, 0], worth: [200, 1000], towers: [2, 3, 3] }, news: [news], ...more } }) as never;
const says = (news: News, me?: { name?: string; team: number }, alone = true) => { const { title, hint } = mapSays(view(news, alone), shapes, me && ({ name: "x", ...me } as never)); return [title, hint]; };
const [ana, dan, eva] = [{ team: 0 }, { team: 1 }, { team: 2 }];

test("whoever is attacked, loses a region or keeps it is spoken to, in a team all of them; the others hear who did what", () => {
  const attack = { what: "attack", side: 1, of: 0, region: 0 } as const, took = { ...attack, what: "took" } as const, held = { what: "held", side: 0, of: 1, region: 0 } as const;
  expect([ana, dan, eva, undefined].map((me) => says(attack, me)[0])).toEqual(["Dan te atacă!", "Ataci Alba și Sibiu!", "Dan atacă Alba și Sibiu", "Dan atacă Alba și Sibiu"]);
  expect(says(attack, { name: "", team: 0 })[0]).toBe("Dan te atacă!"); // alone, where they have no name
  expect([says(attack, ana, false)[0], says(attack, ana)[1], says(attack, eva)[1]]).toEqual(["Galben vă atacă!", "Apără Alba și Sibiu!", "Ana se apără."]);
  expect([ana, dan, eva].map((me) => says(took, me)[0])).toEqual(["Dan ți-a luat Alba și Sibiu!", "Ai cucerit Alba și Sibiu!", "Dan a cucerit Alba și Sibiu!"]);
  expect([says(took, ana, false)[0], says(took, dan, false)[0]]).toEqual(["Galben v-a luat Alba și Sibiu!", "Ați cucerit Alba și Sibiu!"]);
  expect([ana, dan].map((me) => says(held, me)[0])).toEqual(["Ți-ai apărat regiunea!", "Ana s-a apărat!"]);
});

test("of a base it says how many towers stand, and when it falls, who is out", () => {
  const at = { side: 1, of: 0, region: 1 };
  expect([ana, dan, eva].map((me) => says({ what: "attack", ...at }, me))).toEqual([["Dan îți atacă baza!", "Turnuri în picioare: 2"], ["Ataci o bază!", "Ana se apără. Turnuri în picioare: 2"], ["Dan atacă o bază!", "Ana se apără. Turnuri în picioare: 2"]]);
  expect([ana, dan].map((me) => says({ what: "tower", ...at }, me)[0])).toEqual(["Ți-a căzut un turn!", "Ai dărâmat un turn!"]);
  expect([ana, dan, eva].map((me) => says({ what: "fell", ...at }, me)[1])).toEqual(["Dan ia toate regiunile tale. Rămâi să vezi cine câștigă?", "Toate regiunile ei sunt acum ale tale.", "Ana nu mai e în luptă."]);
});

test("a robot is named with its sign in all that is said, but not in what is only read aloud, where nothing is drawn", () => {
  const its = view({ what: "took", side: 1, of: 0, region: 0 }, true, { robots: [1] });
  expect(mapSays(its, shapes, ana as never).title).toContain(signed("Dan"));
  const { children } = (Sides({ view: its, me: ana as never }) as { props: { children: { props: Record<string, string> }[] } }).props;
  expect(children[0]!.props["aria-label"]).toContain("Dan 1.000");
});

test("whose turn it is hears what to do, and who took something of theirs; the others, that it may be them", () => {
  const pick = { news: undefined, pick: { side: 0, from: [0], since: 0, until: 1 } }, turn = (me?: object, more: object = {}) => mapSays(view({ what: "war" }, true, { ...pick, ...more }), shapes, me as never);
  expect(turn(ana)).toEqual({ title: "E rândul tău: pe cine ataci?", hint: "O regiune cucerită aduce 400 de puncte." });
  expect(turn(ana, { revenge: { side: 1, region: 0 } }).hint).toBe("Dan ți-a luat Alba și Sibiu. Ia-ți regiunea înapoi!");
  expect(turn(ana, { pick: { ...pick.pick, from: [0, 1] } }).hint).toBe("Sau atinge baza ta, ca să ridici un turn la loc.");
  expect([turn(dan), turn()]).toEqual([{ title: "Ana alege pe cine atacă…", hint: "Poate chiar pe tine." }, { title: "Ana alege pe cine atacă…", hint: undefined }]);
});

test("a long name of a region breaks after its dashes, and an open verse steps aside when it is this player's turn on the map, not while another one chooses", () => {
  const long = { ...(shapes as object), regions: [{ name: "Oklahoma–Arkansas–Louisiana", d: "", at: [0, 0], room: 1 }] } as never, seen = view({ what: "attack", side: 1, of: 0, region: 0 }, true) as Parameters<typeof mapSays>[0];
  expect(mapSays(seen, long, { name: "x", team: 1 } as never).title).toContain("Oklahoma–\u200aArkansas–\u200aLouisiana");
  const at = (phase: "map" | "reveal" | "ready", pick?: object) => comesAnew({ phase, battle: { ...seen.battle!, pick } as never });
  expect([at("map", { side: 0, since: 1, until: 2, from: [1] }), at("map", { side: 1, since: 1, until: 2 }), at("map"), at("reveal"), at("ready")]).toEqual([true, false, false, false, true]);
});

test("the map shows what changed since it was seen last, also while a question stood in its place, and only as long as it is told", () => {
  const at = (owners: number[], news: News[] = [], marks = {}) => changeOf({ stage: "war", land: { owners, bases: owners.map(() => FREE), worth: [], towers: [3, 3] }, marks, news });
  const took: News[] = [{ what: "took", side: 1, of: 0, region: 1 }];
  expect(at([0, 0, 1])).toBeNull(); // a page that is opened finds the map as it is
  expect(at([0, 0, 1], [{ what: "attack", side: 1, of: 0, region: 1 }])).toBeNull(); // nothing has changed hands yet
  at([0, 0, 1]); // under the question
  const change = at([0, 1, 1], took);
  expect(change!.was).toEqual(["team-0", "team-0", "team-1"]);
  expect(at([0, 1, 1], took)).toEqual(change); // the same moment told again begins nothing anew
  expect(at([0, 1, 1])).toBeNull();
  expect(at([0, 1, 1], [{ what: "held", side: 0, of: 1, region: 0 }])).toBeNull();
  // Marked first, then won: from the pale colour into the full one.
  at([FREE, 1], [], {}); at([FREE, 1], [{ what: "marked", side: 0, region: 0 }], { 0: 0 });
  expect(at([0, 1], [{ what: "won", side: 0, region: 0 }])!.was[0]).toBe("team-0 marked");
});

test("a map takes presses only where there is a region to choose: as a picture in a key it leaves them to the key, which in the app would else never hear of them", () => {
  const taken: number[] = [], page = { nodeType: 1, childNodes: [], firstChild: null, insertBefore: nothing };
  const drawn = (more: object) => { let svg: any; render(h(() => ((svg = LandMap({ shapes, label: "", ...more })), null), {}), page as never); return svg.props; };
  const land = { owners: [FREE], bases: [FREE], worth: [200], towers: [3] }, pick = { side: 0, since: 1, until: 2, from: [0] }, battle = { stage: "claim", land, pick };
  for (const picture of [{}, { battle: { land } }, { battle }]) expect(drawn(picture).onClick).toBeUndefined();
  drawn({ battle, onTake: (region: number) => taken.push(region) }).onClick({ target: { getAttribute: () => "0" } });
  expect(taken).toEqual([0]);
  render(null, page as never);
});
