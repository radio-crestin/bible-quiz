import { expect, test } from "bun:test";

const css = (file: string) => Bun.file(`src/client/styles/${file}.css`).text();
const named = new Map([...(await css("base")).split("}")[0]!.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,8})/g)].map(([, name, color]) => [name!, color!]));
const rgb = (color: string) => { const hex = color.slice(1), full = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex; return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255); };
const light = (color: string) => { const [r, g, b] = rgb(color).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number]; return (high + 0.05) / (low + 0.05); };
const of = (name: string) => (name.startsWith("#") ? name : (named.get(name) ?? `no --${name}`));

test("every kind of words can be read on what is behind it", () => {
  const pairs: [words: string, on: string][] = [
    ["#fff", "red"], ["#fff", "blue"], ["ink", "yellow"], ["#fff", "green"], // the answers
    ["#fff", "v7"], ["#fff", "v6"], ["lilac", "v7"], ["lilac", "v6"], ["#fff", "good"], ["#fff", "bad"], // the stage, and what it becomes
    ["ink", "#fff"], ["soft", "#fff"], ["soft", "page"], ["soft", "mist"], ["v6", "mist"], ["danger", "#fff"], ["danger", "page"], ["good", "#fff"], ["ink", "gold"], // the light pages
  ];
  for (const [words, on] of pairs) expect({ words, on, enough: contrast(of(words), of(on)) >= 4.5 }).toEqual({ words, on, enough: true });
  expect(contrast(of("gold"), of("good"))).toBeGreaterThan(3); // only the points just won, which are very large
  expect(contrast(of("field"), "#fff")).toBeGreaterThan(3); // the edge that says where to write
});

test("the four answers keep their colours in one order, and each knows its words' colour", async () => {
  const names = [...(await Bun.file("src/client/art.tsx").text()).matchAll(/\{ name: "(\w+)", symbol:/g)].map(([, name]) => name);
  expect(names).toEqual(["red", "blue", "yellow", "green"]);
  const game = await css("game");
  for (const name of names) expect(game).toMatch(new RegExp(`\\.${name} \\{ --c: var\\(--${name}\\); --t: (#fff|var\\(--ink\\)); \\}`));
});

test("the button that starts a game, or moves it on, stays in view while the page around it scrolls", async () => {
  const all = (await Promise.all(["base", "game", "online", "teams"].map(css))).join("\n");
  const rules = (name: string) => [...all.matchAll(new RegExp(`(?<=^|[\\s,}])\\.${name} \\{([^}]*)\\}`, "gm"))].map(([, rule]) => rule).join(";");
  for (const button of ["press", "host-next"]) expect(rules(button)).toContain("position: sticky");
  expect(rules("play")).not.toBe("");
  // It keeps to the window's edge only while nothing around it scrolls by itself. `hidden` makes a scroller too, `clip` does not.
  for (const around of ["play", "play-mid", "wait", "host", "host-main", "host-now", "host-side"]) expect({ around, holds: /overflow(-[xy])?: *(hidden|auto|scroll)/.test(rules(around)) }).toEqual({ around, holds: false });
});

test("for less motion there are no transitions at all: with a very short one, letters that are made to fit are measured as they were before", async () => {
  const [, calm] = /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{([^}]*)\}/.exec(await css("base")) ?? [];
  expect(calm).toContain("transition: none !important");
  expect(calm).not.toContain("transition-duration");
});

test("what changes once the answer is told is styled on the part of the page that says so", async () => {
  const styled = [...new Set([...(await css("game")).matchAll(/\.([\w-]+)\.told\b/g)].map(([, name]) => name!))];
  const pages = (await Promise.all(["phone", "pages/screen"].map((f) => Bun.file(`src/client/${f}.tsx`).text()))).join("\n");
  expect(styled).toContain("ask-top"); // the big screen's question makes room for the bars and the explanation
  for (const name of styled) expect(pages).toMatch(new RegExp(`class=\\{\`${name} \\$\\{told \\? "told"`));
});
