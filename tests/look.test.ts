import { expect, test } from "bun:test";
import { largest, partsOf, shares } from "../src/client/fit";

const css = (file: string) => Bun.file(`src/client/styles/${file}.css`).text();
const named = new Map([...(await css("base")).split("}")[0]!.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,8})/g)].map(([, name, color]) => [name!, color!]));
const rgb = (color: string) => { const hex = color.slice(1), full = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex; return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255); };
const channels = (color: string) => rgb(color).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
const light = (color: string) => { const [r, g, b] = channels(color); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number]; return (high + 0.05) / (low + 0.05); };
const of = (name: string) => (name.startsWith("#") ? name : (named.get(name) ?? `no --${name}`));

test("every kind of words can be read on what is behind it", () => {
  const pairs: [words: string, on: string][] = [
    ["#fff", "pink"], ["ink", "orange"], ["ink", "mint"], ["#fff", "purple"], ["#fff", "hurry"], // the answers, and the last seconds
    ["#fff", "blue7"], ["#fff", "blue6"], ["pale", "blue7"], ["pale", "blue6"], ["#fff", "good"], ["#fff", "bad"], // the stage, and what it becomes
    ["ink", "#fff"], ["soft", "#fff"], ["soft", "page"], ["soft", "mist"], ["blue6", "mist"], ["blue6", "page"], ["danger", "#fff"], ["danger", "page"], ["good", "#fff"], ["ink", "gold"], // the light pages
  ];
  for (const [words, on] of pairs) expect({ words, on, enough: contrast(of(words), of(on)) >= 4.5 }).toEqual({ words, on, enough: true });
  expect(contrast(of("gold"), of("good"))).toBeGreaterThan(3); // only the points just won, which are very large
  expect(contrast(of("field"), "#fff")).toBeGreaterThan(3); // the edge that says where to write
});

test("the four answers keep their colours in one order, and each knows its words' colour", async () => {
  const names = [...(await Bun.file("src/client/art.tsx").text()).matchAll(/\{ name: "(\w+)", symbol:/g)].map(([, name]) => name);
  expect(names).toEqual(["pink", "orange", "mint", "purple"]);
  const game = await css("game");
  for (const name of names) expect(game).toMatch(new RegExp(`\\.${name} \\{ --c: var\\(--${name}\\); --t: (#fff|var\\(--ink\\)); \\}`));
});

test("the buttons that add to a quiz have a row each beside the slides, where two in a row would not hold their words", async () => {
  const [wide, small] = (await css("panel")).split("@media (max-width: 760px), (max-height: 480px) {") as [string, string];
  expect(wide.match(/^\.strip-add \{[^}]*\}/m)![0]).not.toContain("columns");
  expect(wide.match(/\.strip-add button \{[^}]*\}/)![0]).toMatch(/padding: \d+px 1\dpx/);
  expect(small).toMatch(/\.strip-add \{ grid-template-columns: 1fr 1fr;/); // a phone is wide enough
});

test("the button that passes over a video never shrinks below its words, and on a phone what stands beside it makes room", async () => {
  const game = await css("game");
  expect(game).toContain(".go.skip { flex: none; }");
  expect(game).toMatch(/@media \(max-width: \d+px\) \{ [^@]*\.go\.skip \.long, \.mine-foot:has\(\.skip\) \.team-tag \{ display: none; \}/);
});

test("the name of whoever is away is the last to give way in a phone's lower bar: the word before it and a button's room go first; and its sign stays beside a name", async () => {
  const game = await css("game");
  expect(game).toMatch(/\.away-who \{[^}]*flex-wrap: wrap; align-content: flex-end; overflow: hidden;/); // the word goes up and out of sight, never the name
  const phone = game.match(/@media \(max-width: 480px\) \{ \.mine-foot:has\(\.away-now\) > strong[^\n]*/)![0];
  expect(phone).toContain(`.mine-foot:has(.away-now) .go { flex: 0 999 230px; min-width: max-content; }`);
  expect(game).not.toMatch(/\.my-place \{[^}]*display: none/); // the way to the leaderboard stays, at every width
  expect(game).toMatch(/\.icon\.is-away \{ display: inline-block;/);
});

test("on the way into a game everything stands in the middle of the screen, as much free above as below, and a finger's last press leaves no answer looking chosen", async () => {
  const [start, online, game, battle] = await Promise.all(["start", "online", "game", "battle"].map(css)) as [string, string, string, string];
  expect(start).toMatch(/^\.way-in \{[^}]*align-content: center;[^}]*padding: \d+px \d+px; \}/m);
  expect(game).toMatch(/^\.play-mid \{[^}]*justify-content: center;[^}]*padding: \d+px \d+px;/m);
  expect(online).toMatch(/^\.wait \{[^}]*padding-block: \d+px/m);
  for (const [, more] of [...start.matchAll(/\.way-in(?::has\([^)]*\))? \{([^}]*)\}/g), ...online.matchAll(/\.(?:wait|online-lobby)(?: > [^{]*)? \{([^}]*)\}/g)].slice(1)) expect(more).not.toMatch(/margin-top: auto|align-content: (start|end)|padding-(top|bottom): \d/);
  for (const hover of [".pick:hover", ".countries li button:hover"]) expect(start + battle).toContain(`@media (hover: hover) { ${hover}`);
});

const ALL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** A colour in OKLab, as eyes see it that mix up some of its parts as `m` says. */
const seen = (hex: string, m = ALL) => {
  const c = channels(hex), [r, g, b] = [0, 3, 6].map((row) => Math.min(1, Math.max(0, m[row]! * c[0]! + m[row + 1]! * c[1]! + m[row + 2]! * c[2]!))) as [number, number, number];
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), n = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * n - .0040720468 * s, 1.9779984951 * l - 2.428592205 * n + .4505937099 * s, .0259040371 * l + .7827717662 * n - .808675766 * s];
};
/** How strong a colour is, and its place on the colour circle, in degrees. */
const strength = (color: string) => { const [, a, b] = seen(color); return 100 * Math.hypot(a!, b!); };
const place = (color: string) => { const [, a, b] = seen(color); return (Math.atan2(b!, a!) * 180 / Math.PI + 360) % 360; };
const turn = (a: string, b: string) => Math.abs(((place(a) - place(b) + 540) % 360) - 180);
const far = (a: string, b: string, m = ALL) => { const x = seen(a, m), y = seen(b, m); return 100 * Math.hypot(...x.map((v, i) => v - y[i]!)); };

test("one deep, strong colour for the stage, four answers as strong as each other all around the colour circle, and gold across from the stage", async () => {
  const [stage] = /background: radial-gradient\([^#]*var\(--s1, (#[0-9a-f]{6})\)/.exec(await css("base"))!.slice(1);
  expect(strength(stage!)).toBeGreaterThan(22); // a pale or greyish one is calm, and a game isn't
  const answers = ["pink", "orange", "mint", "purple"].map(of), strengths = answers.map(strength);
  expect(Math.min(...strengths)).toBeGreaterThan(14);
  expect(Math.max(...strengths) / Math.min(...strengths)).toBeLessThan(1.8);
  const around = answers.map(place).sort((a, b) => a - b), steps = around.map((at, i) => ((around[i + 1] ?? around[0]! + 360) - at));
  expect(Math.min(...steps)).toBeGreaterThan(45);
  expect(Math.max(...steps)).toBeLessThan(135);
  expect(turn(of("gold"), stage!)).toBeGreaterThan(155);
});

/** How a colour looks to them (Machado, Oliveira and Fernandes, 2009), then how far apart two of them are in OKLab. Red, blue, yellow and green, as in other quiz games, come as close as 5. */
const eyes = {
  all: ALL, "no red": [.152286, 1.052583, -.204868, .114503, .786281, .099216, -.003882, -.048116, 1.051998],
  "no green": [.367322, .860646, -.227968, .280085, .672501, .047413, -.01182, .04294, .968881], "no blue": [1.255528, -.076749, -.178779, -.078411, .930809, .147602, .004733, .691367, .3039],
};
test("the four answers are far apart, also for people who don't tell every colour from the others", () => {
  const answers = ["pink", "orange", "mint", "purple"];
  for (const [who, m] of Object.entries(eyes)) for (const a of answers) for (const b of answers) {
    if (a >= b) continue;
    expect({ who, a, b, enough: far(of(a), of(b), m) > 15 }).toEqual({ who, a, b, enough: true });
  }
});

test("no team wears the colour of an answer, nor a lighter shade of it, and no two teams the same", async () => {
  const teams = [...(await css("teams")).matchAll(/\.(team-\d) \{ --c: (#[0-9a-f]+); \}/g)].map(([, name, color]) => [name!, color!] as const);
  expect(teams).toHaveLength(8);
  for (const [name, color] of teams) {
    for (const answer of ["pink", "orange", "mint", "purple"]) {
      expect({ name, answer, enough: far(color, of(answer)) > 11 }).toEqual({ name, answer, enough: true });
      if (strength(color) > 4) expect({ name, answer, another: turn(color, of(answer)) > 30 }).toEqual({ name, answer, another: true }); // a light pink team beside a pink answer is still pink; white and grey are no one's shade
    }
    for (const [other, its] of teams) if (other > name) expect({ name, other, enough: far(color, its) > 10 }).toEqual({ name, other, enough: true });
    expect({ name, read: contrast(of("ink"), color) >= 4.5 }).toEqual({ name, read: true });
  }
});

test("on the map of a battle each side is told from the others and from empty land at a glance, by everybody, and is no answer", async () => {
  const sheet = await css("battle"), sides = [...sheet.matchAll(/\.land-map\.(team-\d) \{ --c: (#[0-9a-f]{6});(?: --on: (#fff);)? \}/g)].map(([, name, color, on]) => ({ name: name!, color: color!, on: on ? "#ffffff" : of("ink") }));
  const [, empty] = /\.land-map \.region \{ fill: (#[0-9a-f]{6});/.exec(sheet)!;
  expect(sides.map(({ name }) => name)).toEqual(["team-0", "team-1", "team-2", "team-3"]);
  for (const [who, m] of Object.entries(eyes)) for (const { name, color } of sides) {
    for (const other of sides) if (other.name > name) expect({ who, name, other: other.name, enough: far(color, other.color, m) > 22 }).toEqual({ who, name, other: other.name, enough: true }); // the pale teams of other games come as close as 10
    expect({ who, name, onEmpty: far(color, empty!, m) > 11 }).toEqual({ who, name, onEmpty: true });
  }
  for (const { name, color, on } of sides) {
    for (const answer of ["pink", "orange", "mint", "purple"]) expect({ name, answer, enough: far(color, of(answer)) > 11 }).toEqual({ name, answer, enough: true });
    expect({ name, read: contrast(on, color) >= 4.4 }).toEqual({ name, read: true }); // all of it in large, bold letters
  }
  for (const { name, color } of sides.slice(0, 3)) expect({ name, strong: strength(color) > 15 }).toEqual({ name, strong: true });
});

test("on the big screen the longest questions of a battle stay in their box, though the line of who answers takes room from them", async () => {
  const sheet = await css("battle"), number = (rule: RegExp) => Number(rule.exec(sheet)?.[1]), ROOM = 32; // for the question and its answers, in hundredths of the screen's width: measured in Chrome at 1280x720, with the words under that line
  const box = ROOM - number(/\.wall \.fight ~ \.tiles \{ height: calc\(var\(--u\) \* ([\d.]+)\)/);
  for (const [size, letters] of [30, 60, 110, 170, 240].entries()) { // the sizes of the question on pages/screen.tsx, and the longest of each
    const big = number(new RegExp(`\\.fight ~ \\.ask-top:not\\(\\.told\\) \\.sheet${size ? `\\.size-${size}` : ""}:not\\(\\.pictured\\) \\{ --big: ([\\d.]+);`)), lines = Math.ceil((letters * 0.54 * big) / (92 - 8));
    expect({ size, fits: lines * 1.14 * big < box }).toEqual({ size, fits: true });
  }
});

test("the button that starts a game, or moves it on, stays in view while the page around it scrolls", async () => {
  const all = (await Promise.all(["base", "game", "online", "teams"].map(css))).join("\n");
  const rules = (name: string) => [...all.matchAll(new RegExp(`(?<=^|[\\s,}])\\.${name} \\{([^}]*)\\}`, "gm"))].map(([, rule]) => rule).join(";");
  for (const button of ["press", "host-next"]) expect(rules(button)).toContain("position: sticky");
  expect(all).toMatch(/^\.play > \.mine-foot:has\(> \.go\) \{ position: sticky;[^}]* bottom: 0;/m); // among friends, on a phone held sideways, the leaderboard is higher than the window
  expect(rules("play")).not.toBe("");
  // It keeps to the window's edge only while nothing around it scrolls by itself. `hidden` makes a scroller too, `clip` does not.
  for (const around of ["play", "play-mid", "wait", "host"]) expect({ around, holds: /overflow(-[xy])?: *(hidden|auto|scroll)/.test(rules(around)) }).toEqual({ around, holds: false });
});

test("on a phone a question's letters are measured in a place as high as its card allows, with a picture or without: a place as high as the words themselves holds any of them, and a long question then stood out of its card", async () => {
  const phone = await Bun.file("src/client/phone.tsx").text(), place = /<div class="([\w-]+)"><h1>\{slide\.text \?/.exec(phone)![1]!;
  expect(await Bun.file("src/client/letters.ts").text()).toContain("words(asks, asks.parentElement!, least())");
  const rules = [...(await css("game")).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, of, says]) => ({ of: of!.trim(), says: says! }));
  const cards = rules.filter(({ of }) => /^\.turn \.sheet(\.pictured)?(:not\(.*\))?$/.test(of));
  expect(cards.find(({ of }) => of === ".turn .sheet")!.says).toContain("grid-template: minmax(0, 1fr) / minmax(0, 1fr);");
  for (const { of, says } of cards) expect({ of, rows: /grid-template(-rows)?: (?!minmax\(0, 1fr\))/.test(says), loose: /(place|align)-content: (?!stretch)/.test(says) }).toEqual({ of, rows: false, loose: false });
  expect(rules.find(({ of }) => of === `.turn .${place}`)?.says).toMatch(/grid-template-columns: minmax\(0, 1fr\);.* min-height: 0;/); // else it grows with the words after all, or as wide as a long one
  for (const file of new Bun.Glob("*.css").scanSync("src/client/styles")) if (file !== "game.css") expect(await css(file.slice(0, -4))).not.toMatch(new RegExp(`\\.${place}\\b`)); // a name of its own: the rules of another page once reached in here
});

test("letters get smaller only until they fit, and never smaller than the least that is easy to read", () => {
  const sized = (high: number, room: number, least?: number) => { let part = 0; const last = largest((now) => (part = now), () => high * part <= room, least); expect(last).toBe(part); return part; };
  expect(sized(100, 100)).toBe(1);
  expect(sized(100, 80)).toBeCloseTo(0.79, 5);
  expect([sized(100, 10), sized(100, 10, 0.8), sized(100, 85, 1)]).toEqual([0.5, 0.8, 1]);
});

test("the rows of the answers fill their place, whatever they need: a short one has all of it, and the long ones share the rest alike", () => {
  expect(shares([30, 30, 50, 30], 200)).toEqual([45, 45, 65, 45]);
  expect(shares([100, 30, 100, 30], 200)).toEqual([70, 30, 70, 30]);
  expect(shares([100, 100, 100, 100], 200)).toEqual([50, 50, 50, 50]);
  for (const needs of [[10, 200, 60, 90], [70], [500, 40], [40, 60, 100]]) {
    const high = shares(needs, 200);
    expect(high.reduce((sum, height) => sum + height)).toBeCloseTo(200, 5);
    high.forEach((height, n) => expect(height >= needs[n]! - 1e-9 || height >= Math.max(...high) - 1e-9).toBe(true)); // only the highest ones scroll
  }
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

test("the name, with or without the way back, leaves the language button its whole place, at every width of a phone", async () => {
  const base = await css("base"), REM = 18, LANGUAGE = 76.1, NAME = 10.2; // as a browser measured them in Romanian: the name with its picture in its letters' size, the rest in px
  const bar = (rule: RegExp) => { const found = rule.exec(base); expect(found, String(rule)).not.toBeNull(); return found!.slice(1).map(Number); };
  const [gap, side] = [...bar(/^\.top \{[^}]*\bgap: (\d+)px/m), ...bar(/--side: max\((\d+)px/)] as [number, number];
  const [narrow, closer, nearer] = bar(/@media \(max-width: (\d+)px\) \{ \.top \{ gap: (\d+)px; padding-inline: (\d+)px; \}/) as [number, number, number];
  const [full] = bar(/^\.logo \{[^}]*font-size: ([\d.]+)rem/m) as [number];
  const [tiny, less] = bar(/@media \(max-width: (\d+)px\) \{ \.logo \{ font-size: ([\d.]+)rem/) as [number, number];
  expect(base).not.toMatch(/\.back[^{}]*\.logo \{[^}]*font-size/); // the way back changes nothing of the name's size
  for (let w = 320; w <= 440; w++) {
    const small = w <= narrow, size = (w <= tiny ? less : full) * REM;
    const free = w - 2 * (small ? nearer : side) - (small ? closer : gap) - LANGUAGE - NAME * size;
    expect({ w, size: size > 14, free: free >= 0 }).toEqual({ w, size: true, free: true });
  }
});

test("on a phone every place in the lower bar keeps its picture, the owner's four too: only the bar at the top of a wider screen leaves them out", async () => {
  const base = (await css("base")).replace(/\/\*[\s\S]*?\*\//g, ""), LOWER = 759; // the widest screen with the bar below
  const blocks = [...base.matchAll(/(?:@media ([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\})|([^{}@]+\{[^{}]*\})/g)].map(([, media, inside, alone]) => ({ media: media?.trim() ?? "", rules: inside ?? alone! }));
  expect(blocks.some(({ media }) => media === `(max-width: ${LOWER}px)`)).toBe(true);
  const hiding = blocks.flatMap(({ media, rules }) => [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, who, what]) => /\.menu\S* .*(\.icon|span)/.test(who!) && !who!.includes(".language") && /display: none/.test(what!)).map(([, who]) => ({ who: who!.trim(), from: Number(/min-width: (\d+)px/.exec(media)?.[1] ?? 0) })));
  expect(hiding.length).toBeGreaterThan(0); // everybody's on a tablet
  for (const { who, from } of hiding) expect({ who, above: from > LOWER }).toEqual({ who, above: true });
});

test("in a game the points stand at the left, in letters that grow with the phone, and leave the buttons their place: also as \"12 in a row\", with a place of two digits", async () => {
  const game = await css("game"), REM = 18, CARD = 9.6; // the widest card in its letters' size, and the room between the way back and the buttons in px, as a browser measured them
  expect(game).not.toMatch(/\.play-top\.on \{[^}]*(grid|justify-content)/); // one after another from the left
  const sizes = (who: string) => {
    const found = new RegExp(`max-width: 405px\\) \\{ ${who}\\.my-score \\{ font-size: calc\\(([\\d.]+)vw - ([\\d.]+)px\\)`).exec(game), wider = new RegExp(`${who}\\.my-score \\{ font-size: min\\(([\\d.]+)rem, ([\\d.]+)vw - ([\\d.]+)px\\)`).exec(game);
    expect([found, wider], who).not.toContain(null);
    const [vw, less] = found!.slice(1).map(Number) as [number, number], [most, vw2, less2] = wider!.slice(1).map(Number) as [number, number, number];
    const least = new RegExp(`max-width: 355px\\) \\{ ${who}[^@]*${who}\\.my-score \\{ font-size: min\\(([\\d.]+)rem, ([\\d.]+)vw - ([\\d.]+)px\\)`).exec(game)?.slice(1).map(Number) as [number, number, number] | undefined; // only with the most buttons
    return (w: number) => (least && w <= 355 ? Math.min(least[0] * REM, (w * least[1]) / 100 - least[2]) : w <= 405 ? (w * vw) / 100 - less : Math.min(most * REM, (w * vw2) / 100 - less2));
  };
  const rooms: [string, [from: number, room: number][]][] = [["", [[320, 173], [360, 201.9], [406, 223]]], ["\\.play-top\\.on:has\\(\\.controls\\) ", [[320, 130], [356, 139], [406, 173.8]]]]; // whoever leads has more buttons
  for (const [who, steps] of rooms) {
    const size = sizes(who);
    for (let w = steps[0]![0]; w <= 440; w++) {
      const [from, room] = steps.findLast(([from]) => from <= w)!;
      expect({ who, w, read: size(w) >= 13.4, fits: size(w) * CARD <= room + w - from }).toEqual({ who, w, read: true, fits: true });
    }
  }
});

test("nothing on the page tells the new place before the card at the top does", async () => {
  expect(await css("game")).toMatch(/\.play:has\(\.my-score\.waits\) \.standing \{ visibility: hidden/);
});

test("no two movements have one name: the later one would take the other's place", async () => {
  const names = (await Promise.all([...new Bun.Glob("*.css").scanSync("src/client/styles")].map((file) => css(file.slice(0, -4))))).flatMap((sheet) => [...sheet.matchAll(/@keyframes ([\w-]+)/g)].map(([, name]) => name!));
  expect(names.length).toBeGreaterThan(10);
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});

test("nothing steps aside when a scrollbar comes: the page, and every part that scrolls by itself, keeps its place", async () => {
  const sheets = await Promise.all([...new Bun.Glob("*.css").scanSync("src/client/styles")].map((file) => css(file.slice(0, -4))));
  const rules = sheets.flatMap((sheet) => [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, of, says]) => [of!.trim(), says!] as const));
  expect(rules.find(([of]) => of === "html")?.[1]).toContain("scrollbar-gutter: stable");
  // In a window, and in its list of languages, the scrollbar lies in the margin instead: what is inside has the window's width.
  const scrolls = rules.filter(([, says]) => /overflow(-y)?: (\w+ )?(auto|scroll)/.test(says));
  expect(scrolls.length).toBeGreaterThan(5);
  expect(scrolls.filter(([of, says]) => ![".dialog-in", ".languages ul"].includes(of) && !says.includes("scrollbar-gutter: stable")).map(([of]) => of)).toEqual([]);
});

test("the way back takes the place of the logo's picture, and pushes nothing in the bar aside", async () => {
  const base = await css("base");
  expect(base).toMatch(/\.back:has\(\+ :is\(\.top-logo, \.logo\)\) \{ position: absolute; \}/);
  expect(base).toMatch(/\.back \+ :is\(\.top-logo, \.logo\) img \{ visibility: hidden; \}/); // hidden, but its place is kept
});

test("beside the open sound panel, the scrollbar's place is as dark as the page", async () => {
  const [, dark, share] = /\.beside \{[^}]*background: (#[0-9a-f]{6})([0-9a-f]{2});/.exec(await css("game"))!, base = await css("base");
  expect(base).toContain(`html:has(.beside) { --strip: color-mix(in srgb, ${dark} ${Math.round((parseInt(share!, 16) / 255) * 100)}%, var(--under)); }`);
  expect(base).toContain("body.stage { background: var(--strip); }"); // the place itself, and behind the scrollbar once there is one:
  expect(base).toContain("html::-webkit-scrollbar-track { background: var(--strip); }");
});

test("the scrollbars are the site's own with a mouse, and are seen on whatever they lie on", async () => {
  const base = await css("base"), own = /^@media \(hover: hover\) and \(pointer: fine\) and \(forced-colors: none\) \{\n([\s\S]*?)\n\}/m.exec(base)?.[1] ?? "";
  for (const part of ["::-webkit-scrollbar {", "::-webkit-scrollbar-thumb {", "scrollbar-color:"]) expect(own).toContain(part); // Chrome, Edge, Safari; and Firefox
  expect(own).toContain("::-webkit-scrollbar-thumb:hover,"); // Chrome does not know :is() there: it would leave the handle as it is under the mouse
  expect(base.replace(own, "")).not.toMatch(/::-webkit-scrollbar|scrollbar-color/); // a phone keeps its own
  expect(base).toMatch(/^html \{ --thumb: var\(--blue6\)/m);
  for (const on of ["#fff", "page"]) expect(contrast(of("blue6"), of(on))).toBeGreaterThan(3);
  // White at 65% on what a game's screen is filled with.
  expect(base).toMatch(/html:has\(\.stage\) \{ --thumb: #ffffffa6;/);
  for (const on of ["blue7", "good", "bad"]) {
    const mixed = `#${rgb(of(on)).map((c) => Math.round((c * .35 + .65) * 255).toString(16).padStart(2, "0")).join("")}`;
    expect({ on, seen: contrast(mixed, of(on)) > 3 }).toEqual({ on, seen: true });
  }
});

test("the browser moves every bar of time by itself: one that the page moves with each of its drawings stands still in between", async () => {
  const pages = (await Promise.all(["ui", "phone", "pages/screen", "report"].map((f) => Bun.file(`src/client/${f}.tsx`).text()))).join("\n");
  expect(pages.match(/<TimeBar\b/g)!.length).toBeGreaterThanOrEqual(3); // the phone, the big screen, and the window for reporting
  expect(pages.match(/class=\{?["`]time\b/g)).toHaveLength(1); // drawn in one place
  const rules = [...(await css("game")).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, of]) => /\.time\b|\.go\b/.test(of!));
  expect(rules.length).toBeGreaterThan(8);
  expect(rules.filter(([, , says]) => /var\(--part|transition:[^;]*(width|left|transform)/.test(says!)).map(([, of]) => of!.trim())).toEqual([]);
});

test("a long passage goes in parts that each fit the screen, with every verse in one of them", () => {
  expect(partsOf([10, 10, 10], 100)).toEqual([0]);
  expect(partsOf([40, 40, 40, 40], 100, 10)).toEqual([0, 2]);
  expect(partsOf([40, 40, 40], 85, 10)).toEqual([0, 1, 2]); // the space between them counts
  expect(partsOf([150, 20, 150], 100, 5)).toEqual([0, 1, 2]); // one longer than the screen is alone, and drawn smaller
  for (let i = 0; i < 200; i++) {
    const heights = Array.from({ length: 1 + (i % 30) }, () => 5 + Math.random() * 60), starts = partsOf(heights, 100, 4);
    starts.forEach((from, n) => { const some = heights.slice(from, starts[n + 1]); expect(some.reduce((a, b) => a + b + 4, -4)).toBeLessThanOrEqual(100); expect(some.length).toBeGreaterThan(0); });
  }
});

test("on the big screen's first page the address never breaks, whatever its length", async () => {
  const game = await css("game");
  expect(game).toMatch(/\.join-where > p \{[^}]*white-space: nowrap;/);
  expect(game).toMatch(/\.wall-join \.join-host \{[^}]*font-size: calc\(var\(--u\) \* min\(4, \d+ \/ var\(--letters\)\)\)/); // a longer one is smaller
  const qr = Number(game.match(/\.lobby \{ --qr: (\d+)/)![1]);
  expect(qr).toBeGreaterThanOrEqual(2 * 13); // it was 13 hundredths of the width
  expect(92 - 6 - qr - 6).toBeGreaterThan(2 * 19); // and leaves three digits of the code their place on its right
});

test("what is drawn behind a page is no larger than the screen and stands still, and nothing on any page moves for ever: an iPad's picture froze in a game, with its graphics chip busy turning rays, and a computer drew every page sixty times a second", async () => {
  const files = [...new Bun.Glob("*.css").scanSync("src/client/styles")].map((file) => file.slice(0, -4)), rays: string[] = [], endless: string[] = [];
  for (const file of files) {
    for (const [, of, says] of (await css(file)).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const wide = [...says!.matchAll(/(?:^|[\s;])(?:width|height|--d):([^;]*)/g)].flatMap(([, size]) => [...size!.matchAll(/([\d.]+)(?:vmax|vw|vh|dvh)|var\(--u\) \* ([\d.]+)/g)].map(([, a, b]) => Number(a ?? b)));
      expect({ file, of: of!.trim(), tooLarge: wide.filter((size) => size > 120) }).toEqual({ file, of: of!.trim(), tooLarge: [] });
      if (says!.includes("infinite")) endless.push(of!.trim());
      if (!says!.includes("conic-gradient")) continue;
      rays.push(of!.trim());
      expect({ file, of: of!.trim(), moves: /animation/.test(says!) }).toEqual({ file, of: of!.trim(), moves: false });
    }
  }
  expect(rays.sort()).toEqual([".walls .rays", "body.stage::after, .band::after"]);
  expect(endless.sort()).toEqual([".loading", ".turns"]); // they say that something is on its way, and go when it is there
  expect(await Bun.file("src/client/pages/play.tsx").text()).toContain("<Walls view={view} once />"); // each step of the walls draws the whole page anew: what a player holds has one in a question's last seconds, not five
  expect(await css("game")).toMatch(/\.walls \{[^}]*will-change: transform;/); // one layer all the time: where the walls became one only in a question's last seconds, the iPad lost the bar at the foot of the page
});
