// What the website's own style sheets become in the app for phones: app/css.ts reads them, app/look.ts says what each element looks like.
import { expect, test } from "bun:test";
import { Fragment, type ReactElement, createElement as h } from "react";
import { type Chosen, choose } from "../src/client/hand";
import { type Sheet, read, usual } from "../app/css";
import { flat, nothingIn } from "../app/flat";
import { aboutFoot } from "../app/foot";
import { Handle, Matrix } from "../app/handle";
import { evenly, linesOf } from "../app/measure";
import { type Piece, layersOf } from "../app/layers";
import { type Node, type Screen, type Way, nodeOf, sum, worldOf } from "../app/look";
import { holds, middleOf, ringsOf } from "../app/outline";
import { sheetOf } from "../app/sheets";

const PHONE: Screen = { width: 400, height: 800, top: 50, right: 0, bottom: 30, left: 0 };
const made = (css: string, screen = PHONE) => worldOf(read(css, usual()), screen);
/** The look of the last of these, each in the one before it: ["ul", "people"], ["li"]. */
const last = (world: ReturnType<typeof made>, ...all: [tag: string, named?: string, attrs?: Record<string, string>, style?: Record<string, unknown>][]) => all.reduce<Node | null>((up, [tag, named, attrs, style]) => nodeOf(up, world, tag, named, attrs, style), null)!.look;

test("lengths are worked out for this screen", () => {
  const px = (text: string, size = 18) => sum(text, PHONE, size)?.px;
  expect(px("2rem")).toBe(36);
  expect(px("1.5em", 20)).toBe(30);
  expect(px("calc(100vw - 2 * 16px)")).toBe(368);
  expect(px("clamp(1.5rem, 4dvh, 2.35rem)")).toBe(32);
  expect(px("max(10px, env(safe-area-inset-top))")).toBe(50);
  expect(sum("calc(-100% + 1.1em)", PHONE, 20)).toEqual({ part: -100, px: 22 });
});

test("the rule that counts is the one that would count in a browser", () => {
  const world = made(".b { color: #111; } .a .b { color: #222; } .b { color: #333; } :is(body.page, body.desk) .c { color: #444; } .c { color: #555; } p { color: #666; }");
  expect(last(world, ["div", "a"], ["p", "b"]).text.color).toBe("#222");
  expect(last(world, ["div"], ["p", "b"]).text.color).toBe("#333");
  expect(last(world, ["body", "page"], ["p", "c"]).text.color).toBe("#444");
  expect(last(world, ["body", "stage"], ["p", "c"]).text.color).toBe("#555");
  expect(last(world, ["div"], ["p", "", undefined, { color: "#777" }]).text.color).toBe("#777");
  expect(last(made(".a { width: auto !important; } .b .a { width: 100%; }"), ["div", "b"], ["p", "a"]).box.width).toBeUndefined();
  // Letters without the shadow that another rule gives them, or that they have from what is around them.
  for (const css of [".a h1 { text-shadow: none; } h1 { text-shadow: 0 .1em 0 #123; }", ".a { text-shadow: 0 1px 0 #123; } .a h1 { text-shadow: none; }"]) expect(last(made(css), ["div", "a"], ["h1"]).text).toMatchObject({ textShadowColor: "transparent", textShadowRadius: 0 });
});

test("the colour of its own letters, which may be said after it is used", () => {
  const world = made(".on { color: #fff; } .tick { box-shadow: inset 0 0 0 3px currentColor; border: 2px solid currentColor; background: currentColor; fill: currentColor; animation: glow 1s; } .tick.dark { color: #112; } @keyframes glow { to { border-color: currentColor; } }");
  for (const [named, colour] of [["tick", "#fff"], ["tick dark", "#112"]] as const) {
    const { box, paint } = last(world, ["div", "on"], ["i", named]);
    expect([box.boxShadow, box.borderTopColor ?? box.borderColor, box.backgroundColor, paint!.fill, (box.ways as Way[])[0]!.frames["100%"]!.borderColor]).toEqual([`inset 0px 0px 0px 3px ${colour}`, colour, colour, colour, colour]);
  }
});

test("a field asks for something in the colour that the style sheets give to that", () => {
  const world = made("::placeholder { color: #626f8b; opacity: 1; } .tile { color: #fff; } .tile textarea::placeholder { color: inherit; opacity: .85; }");
  expect(last(world, ["form"], ["input"]).hint).toBe("#626f8b");
  expect(last(world, ["div", "tile"], ["textarea"]).hint).toBe("#ffffffd9");
  expect(last(world, ["div", "tile"], ["p"]).hint).toBeUndefined();
});

test("keys that share a row share its width, unless the row is only as wide as they are", () => {
  const world = made(".tabs { display: flex; } .tabs button { flex: 1 1 0; } .window .tabs { justify-self: start; } .window { display: grid; }");
  expect(last(world, ["div"], ["div", "tabs"], ["button"]).box.flexBasis).toBe(0);
  expect(last(world, ["div", "window"], ["div", "tabs"], ["button"]).box).toMatchObject({ flexGrow: 1, flexBasis: "auto" });
  expect(last(world, ["div", "window"], ["div", "tabs"]).box).toMatchObject({ alignSelf: "flex-start", maxWidth: "100%" });
});

test("what is in an element, and what stands beside it, can be asked for", () => {
  const world = made(".way:has(:checked) { opacity: .5; } li + li { border-top: 2px solid #abc; } .x > :first-child { flex: 1; } li:nth-child(2) { z-index: 4; }");
  expect(last(world, ["label", "way"]).box.opacity).toBeUndefined();
  expect(last(world, ["label", "way", { ":has": "|:checked|" }]).box.opacity).toBe(0.5);
  expect(last(world, ["ul"], ["li", "", { ":first-child": "" }]).box.borderTopWidth).toBeUndefined();
  const second = last(world, ["ul"], ["li", "", { ":after": "li.mine", ":nth-child(2)": "" }]).box;
  expect([second.borderTopWidth, second.borderTopColor, second.zIndex]).toEqual([2, "#abc", 4]);
  expect(last(world, ["div", "x"], ["span", "", { ":first-child": "" }]).box.flexGrow).toBe(1);
  expect(world.wanted.has(":checked") && world.beside.has("li") && world.lined.has(".x")).toBe(true);
});

test("a part of what it is in and some points more or less", () => {
  const world = made(".up { position: absolute; bottom: calc(100% + 16px); } .cover { height: calc(100% - 6px); } .wide { width: calc(100% + 40px); margin: 0 -20px; }");
  expect(last(world, ["div", "up"]).box).toMatchObject({ bottom: "100%", marginBottom: 16 });
  expect(last(world, ["li"], ["button", "cover"]).box).toMatchObject({ flexGrow: 1, marginBottom: 6 });
  expect(last(world, ["div"], ["p", "wide"]).box).toMatchObject({ marginLeft: -20, marginRight: -20 });
  // In a grid too, whose children stand in the middle, and after a rule that made it as wide as what is in it.
  const grid = made(".all { display: grid; justify-items: center; } .ideas { display: flex; width: max-content; } .all .ideas { width: calc(100% + 32px); }");
  expect(last(grid, ["div", "all"], ["div", "ideas"]).box.alignSelf).toBe("stretch");
});

test("words take the look of what they are in, and nothing else does", () => {
  const world = made(".card { color: #123; font: 600 1rem Atkinson; padding: 8px; } h1 { font-size: 40px; } .says h1 { font: inherit; }");
  const words = last(world, ["div", "card"], ["p"], ["b"]);
  expect([words.text.color, words.text.fontWeight, words.box.paddingTop]).toEqual(["#123", "900", undefined]);
  expect(last(world, ["div", "card says"], ["h1"]).text.fontSize).toBe(18);
  expect(last(world, ["div"], ["a"]).text.textDecorationLine).toBe("underline");
});

test("what may not break stays in one line, also in what is in it, until something there says else", () => {
  const world = made(".card { white-space: nowrap; } .free { white-space: normal; } .two { -webkit-line-clamp: 2; }"), lines = (...all: [string, string?][]) => last(world, ["div", "card"], ...all).lines;
  expect([last(world, ["div", "card"]).lines, lines(["span"], ["b"]), lines(["p", "free"]), lines(["p", "free"], ["b"]), lines(["p", "two"])]).toEqual([1, 1, undefined, undefined, 2]);
  expect(Object.keys(last(world, ["div", "card"]).text)).not.toContain("whiteSpace"); // no word of a phone's
});

test("while the score's card grows or shrinks to new points, they stay whole in one line: they are cut at its edge, and not made as narrow as it is", async () => {
  const world = worldOf(await sheetOf(), PHONE), up: Parameters<typeof last>[1][] = [["body", "stage"], ["div", "play"], ["header", "play-top on"], ["div", "my-score"], ["span", "fits its-points"]];
  expect(last(world, ...up).box).toMatchObject({ flexDirection: "row", overflow: "scroll" }); // only in a row that "scrolls" does a phone let something be wider than there is room
  for (const words of [["b"], ["span", "in-a-row"]] as [string, string?][]) expect(last(world, ...up, words)).toMatchObject({ lines: 1, box: { flexShrink: 0 } });
  expect(last(world, ...up.slice(0, 2)).box.overflow).toBe("hidden"); // the page itself is a column
});

test("what is made larger for a moment keeps its own size, from which the next movement begins", () => {
  const card = new Handle(null, () => {});
  expect([card.offsetWidth, card.offsetHeight]).toEqual([0, 0]); // not drawn yet
  card.native = { offsetWidth: 100, offsetHeight: 30, getBoundingClientRect: () => ({ width: 110, height: 33 }) };
  expect([card.offsetWidth, card.offsetHeight, card.clientWidth, card.getBoundingClientRect().width]).toEqual([100, 30, 100, 110]);
});

test("places: rows, grids, turns, and what has no place of its own", () => {
  const world = made(".menu { display: grid; grid-auto-flow: column; } .track { display: contents; } .two { display: grid; grid-template-columns: 1fr 380px; } .late { order: 1; } .wide { grid-column: 1 / -1; } .turn { position: static; } .up { position: relative; } .over { position: absolute; inset: 0; }");
  expect(last(world, ["nav", "menu"], ["div", "track"], ["a"]).box.flexGrow).toBe(1);
  expect(last(world, ["div", "two"]).columns).toEqual([{ flex: 1 }, { width: 380 }]);
  expect([last(world, ["div", "two"], ["p", "late"]).order, last(world, ["div", "two"], ["p", "wide"]).whole]).toEqual([1, true]);
  expect(["turn", "up", "over"].map((name) => last(world, ["div", name]).box.position)).toEqual(["static", "relative", "absolute"]);
});

test("a window is no wider than a browser lets it be, unless the style sheets say so", () => {
  const world = made("dialog { width: calc(100vw - 24px); } .whole { max-width: none; }"), { maxWidth, width } = last(world, ["dialog"]).box;
  expect([width, maxWidth]).toEqual([376, 358]);
  expect(last(world, ["dialog", "whole"]).box.maxWidth).toBeUndefined();
});

test("cards held like a fan: each turned, moved and over the next by its own number", () => {
  const world = made(".fan { --h: clamp(100px, calc(100dvh - 600px - var(--less)), 232px); --less: 0px; } .fan li { z-index: calc(5 - var(--far)); transform: translateX(calc(var(--k) * .05 * var(--h))) rotate(calc(var(--k) * 12deg)) scale(calc(1 - var(--far) * .05)); }");
  const card = (k: number) => last(world, ["ul", "fan"], ["li", "", {}, { "--k": k, "--far": Math.abs(k) }]).box;
  expect([card(-2).zIndex, card(0).zIndex]).toEqual([3, 5]);
  expect(card(-2).transform).toEqual([{ translateX: -20 }, { rotate: "-24deg" }, { scale: 0.9 }]);
});

test("on the first page no card of the fan reaches the button, on any screen, and the chosen one only moves aside and up", async () => {
  const css = await Bun.file("src/client/styles/home.css").text(), sizes = [[320, 568], [360, 640], [390, 844], [430, 932], [568, 320], [667, 375], [740, 300], [844, 390], [932, 430], [768, 1024], [1180, 820], [1280, 720], [1440, 900], [2560, 1300]];
  for (const [width, height] of sizes as [number, number][]) {
    const world = made(css, { width, height, top: 0, right: 0, bottom: 0, left: 0 }), part = (...all: Parameters<typeof last>[1][]) => last(world, ["div", "home-band"], ...all).box;
    const fan = part(["ul", "fan"]), play = part(["div", "play-now"]), band = part(), k = width < 760 ? 2 : 3, card = part(["ul", "fan"], ["li", "", {}, { "--k": k, "--far": k }]);
    const [, { rotate }, { scale }] = card.transform as [unknown, { rotate: string }, { scale: number }], turn = (parseFloat(rotate) * Math.PI) / 180, high = card.height as number, from = (high * parseFloat(String(card.transformOrigin).split(" ")[1]!)) / 100;
    const reach = from + scale * (Math.sin(turn) * ((card.width as number) / 2) + Math.cos(turn) * (high * 1.03 - from)); // the lowest corner of the outer card, with its edge
    const free = (fan.height as number) - reach + Number(band.rowGap ?? band.gap) + Number(play.marginTop);
    expect({ width, height, free: free >= 12 }).toEqual({ width, height, free: true });
  }
  // Only the chosen card moves, aside and up: it doesn't come before another, grow or lean.
  const moved = [...css.matchAll(/([^{}]*\.fan[^{}]*(?::hover|\.up)[^{}]*)\{([^{}]*)\}/g)].map(([, who, what]) => [who!.trim(), what!.trim()]);
  expect(moved).toEqual([[".fan li.up a", expect.stringMatching(/^transform: translate\([^;]*\);$/)]]);
  // It opens from a closed deck, and no card waits for its turn: the phone can draw one that waits where it ends.
  const world = made(css), [first, end] = [-2, 2].map((k) => (last(world, ["div", "home-band"], ["ul", "fan"], ["li", "", {}, { "--k": k, "--far": 2 }]).box.ways as Way[])[0]!), leans = (way: Way) => parseFloat((way.frames["0%"]!.transform as { rotate?: string }[])[1]!.rotate!);
  expect([first!.wait, end!.wait]).toEqual([0, 0]);
  expect(Math.abs(leans(first!) - leans(end!))).toBeLessThan(5);
  expect(end!.ms).toBeGreaterThan(first!.ms);
});

test("the card that the mouse chooses in the fan: each in its turn, the one that shows from behind too, and never two in turns under a mouse that stays", () => {
  const go = (...all: [places: number[], seen?: number, still?: boolean, far?: boolean][]) => all.reduce<Chosen[]>((now, [places, seen, still, far]) => [...now, choose(now.at(-1) ?? {}, { places, seen }, still ?? true, far)], []).map(({ card }) => card);
  expect(go([[1, 0], 1], [[2, 1, 0], 2], [[3, 2, 1], 3])).toEqual([1, 2, 3]);
  expect(go([[2, 1], 2], [[1, 0], 2], [[0], 1])).toEqual([2, 1, 0]); // outwards, where the one that moved lies over the next
  // On its name it moves away, and another shows there: it stays chosen, however much the mouse trembles.
  expect(go([[2, 1], 2, false], [[2, 1], 2, false], [[2, 1], 1], [[2, 1], 1], [[2, 1], 1])).toEqual([2, 2, 2, 2, 2]);
  // From the card itself down to the one behind it: that one, also when the first lies over it again.
  expect(go([[2, 1], 2, false], [[2, 1], 2], [[2, 1], 1], [[2, 1], 1, false], [[2, 1], 2], [[2, 1], 2])).toEqual([2, 2, 1, 1, 1, 1]);
  expect(go([[2, 1], 2], [[2, 1], 2], [[2, 1], 1], [[2], 2])).toEqual([2, 2, 1, 2]);
  expect(go([[2, 1], 2], [[1], 1], [[2, 1], 2, true, false], [[1], 1, true, false], [[2, 1], 2])).toEqual([2, 1, 1, 1, 2]); // at the edge of both: one change, and no more until it has really moved
  expect(go([[2], 2], [[], 2], [[], undefined])).toEqual([2, 2, undefined]); // on what stands out of the hand, then away
});

test("letters measured by the box they are in, once it is known how wide that is", () => {
  const world = made("div { flex: 1; container-type: inline-size; padding: 0 10px; } strong { font-size: min(40px, 10cqi); }");
  expect(([{}, { ":wide": "220" }] as Record<string, string>[]).map((wide) => last(world, ["div", "", wide], ["strong"]).text.fontSize)).toEqual([40, 20]);
});

test("a rule for a narrow box holds only in one that is known to be so narrow", () => {
  const world = made("div { flex: 1; container-type: inline-size; padding: 0 10px; } .short { display: none; } @container (max-width: 115px) { .short { display: inline; } }");
  expect(([{}, { ":wide": "140" }, { ":wide": "130" }] as Record<string, string>[]).map((wide) => Boolean(last(world, ["div", "", wide], ["span", "short"]).hidden))).toEqual([true, true, false]);
  expect(() => made("@container (orientation: landscape) { p { color: red; } }")).toThrow("can't read");
});

test("in a button words stand in the middle, and a layout of its own takes all the room", () => {
  const world = made(".sheet { display: block; width: 100%; } .graph { display: grid; } .row { display: flex; }"), grow = (button: string, ...child: [string, string]) => last(world, ["button", button], child).box.flexGrow;
  expect([grow("sheet", "div", "graph"), grow("sheet", "b", "word"), grow("row", "div", "graph")]).toEqual([1, undefined, undefined]);
  expect(last(world, ["button", "sheet"]).box.justifyContent).toBe("center");
});

test("columns as wide as what is in them stand where they are told to, and else share the room", () => {
  const world = made(".moved { display: grid; grid-template-columns: auto auto; justify-content: center; } .both { display: grid; grid-template-columns: auto auto; }"), look = (named: string) => last(world, ["div", named]);
  expect([look("moved").stand, look("moved").columns]).toEqual(["center", [{}, {}]]);
  expect([look("both").stand, look("both").columns]).toEqual([undefined, [{ grow: true }, { grow: true }]]);
});

test("what stays in view says how far from each edge, and has no place of its own there", () => {
  const world = made(".me { position: sticky; top: max(10px, env(safe-area-inset-top)); bottom: calc(84px + env(safe-area-inset-bottom)); } .press { position: sticky; bottom: 12px; }"), me = last(world, ["li", "me"]), press = last(world, ["div", "press"]);
  expect([me.sticks, me.sticksUp, me.box.top, me.box.bottom]).toEqual([114, 50, undefined, undefined]);
  expect([press.sticks, press.sticksUp]).toEqual([12, undefined]);
});

test("a picture that loses its colours and its light says how much of each", () => {
  const world = made(".off { filter: grayscale(1) brightness(.6); } .on { filter: none; }");
  expect([last(world, ["img", "off"]).faded, last(world, ["img", "on"]).faded]).toEqual([{ grey: 1, dark: 0.4 }, undefined]);
});

test("of a picture higher than its place the same part is seen as on the website", async () => {
  const world = made(".cat { object-position: 50% 62%; }"), said = (await sheetOf()).rules.flatMap(({ says }) => says.filter(([name]) => name === "object-position").map(([, value]) => value));
  expect([last(world, ["img", "cat"]).shows, last(world, ["img"]).shows]).toEqual([62, undefined]);
  expect(said.length).toBeGreaterThan(0);
  expect(said.filter((value) => !/^50% [\d.]+%$/.test(value))).toEqual([]); // another part of its width would need more: app/elements.tsx
});

test("a part of a height that nobody knows is as high as what is in it", () => {
  const world = made(".window { display: flex; flex-direction: column; max-height: 700px; } .known { display: flex; flex-direction: column; height: 700px; } .verse { flex: 1; min-height: 0; }");
  expect(["window", "known"].map((name) => last(world, ["div", name], ["div", "verse"]).box.height)).toEqual([undefined, 0]);
});

test("what a grid's child says of \"flex\" counts for nothing", () => {
  const world = made(".go { flex: 1 1 230px; } .line { display: flex; } .write { display: grid; grid-template-columns: minmax(0, 1fr) auto; } .one { display: grid; }");
  expect(["line", "write", "one"].map((name) => last(world, ["form", name], ["button", "go"]).box.flexBasis)).toEqual([230, undefined, undefined]);
});

test("where a grid's only column takes all the room, its children are as wide as it, and else as wide as they need", () => {
  const world = made(".turn { display: flex; justify-content: center; } .told { display: grid; grid-template: 1fr auto / minmax(0, 1fr); } .wait { display: grid; justify-content: center; }");
  expect(["turn told", "wait"].map((name) => last(world, ["main", name]).box.alignItems)).toEqual([undefined, "center"]);
});

test("a shape that is taken back leaves the height to the next rule", () => {
  const world = made(".picture { width: 100%; aspect-ratio: 3 / 2; } .small .picture { aspect-ratio: auto; height: 200px; }");
  expect(last(world, ["div"], ["img", "picture"]).box.aspectRatio).toBe(1.5);
  const { aspectRatio, height, width } = last(world, ["div", "small"], ["img", "picture"]).box;
  expect([aspectRatio, height, width]).toEqual([undefined, 200, "100%"]);
});

test("a width takes back the most that the one before it brought, and leaves what was said of that itself", () => {
  const world = made("p { width: min(560px, 100%); } .in p { width: 300px; } .most p { max-width: 200px; } .most.in p { width: 400px; } dialog { width: min(500px, 90%); }"), look = (named: string) => { const { width, maxWidth } = last(world, ["div", named], ["p"]).box; return [width, maxWidth]; };
  expect([look(""), look("in"), look("most"), look("most in")]).toEqual([["100%", 560], [300, undefined], ["100%", 200], [400, 200]]);
  expect(last(world, ["dialog"]).box.maxWidth).toBe(500);
});

test("a border for all sides takes back what was said of one", () => {
  const world = made(".foot { border-top: 2px solid #ccc; } .here .foot { border: 0; }");
  expect([last(world, ["div", "foot"]).box.borderTopWidth, last(world, ["div", "here"], ["div", "foot"]).box.borderTopWidth]).toEqual([2, undefined]);
});

test("what stands beside its others says which one it is", () => {
  const world = made(".picked li::before { counter-increment: nth; content: counter(nth); } .picked .out::before { counter-increment: none; content: \"\"; }");
  expect(last(world, ["ol", "picked"], ["li", "", { ":nth-child(3)": "" }]).before!.content).toBe("3");
  expect(last(world, ["ol", "picked"], ["li", "out", { ":nth-child(3)": "" }]).before!.content).toBe("");
  expect([...world.beside]).toContain("li");
});

test("rules for the big screen are left out, and what only begins with its name is not", () => {
  const world = made(".wall p { color: #111; } .wall-card p { color: #222; } .desk .top p { color: #333; }");
  expect(last(world, ["div", "wall desk"], ["div", "wall-card top"], ["p"]).text.color).toBe("#222");
  expect(last(made("p { padding: 12px max(16px, calc((100% - 868px) / 2)); }"), ["p"]).box).toMatchObject({ paddingTop: 12, paddingLeft: 16, paddingRight: 16 });
});

test("words that have lines of their own", () => {
  const world = made(".loud small { display: block; } .way small { font-weight: 600; }");
  expect(["loud", "way"].map((name) => last(world, ["label", name], ["span"], ["small"]).apart)).toEqual([true, undefined]);
  expect([...world.apart]).toContain("small");
});

test("what is cut off at lines of its own", () => {
  const world = made(".bar { font-size: 20px; clip-path: inset(-4em -9em 0); } .said { clip-path: inset(50%); }");
  expect([last(world, ["div", "bar"]).cuts, last(world, ["p", "said"]).cuts]).toEqual([[-80, -180, 0, -180], undefined]);
});

test("the rows of a grid, where they are not all alike", () => {
  const world = made(".turn { display: grid; grid-template: minmax(84px, 1fr) auto 40% / minmax(0, 1fr); } .even { display: grid; grid-template-rows: minmax(0, 1fr); }");
  const row = (n: number) => last(world, ["div", "turn"], ["div", "", { ":row": String(n) }]).box;
  expect(row(0)).toMatchObject({ flexGrow: 1, flexBasis: 0 });
  expect([row(1).flexGrow, row(2).height]).toEqual([undefined, "40%"]);
  expect(last(world, ["div", "even"], ["div"]).box.flexGrow).toBe(1);
});

test("a part that shares a height begins at nothing, whatever its floor, and is worked out anew when the height is known", () => {
  const world = made(".play { display: flex; flex-direction: column; } .play:has(.turn) { height: 800px; } .turn { flex: .35 1 0; min-height: 84px; }");
  const [free, known] = [undefined, { ":has": "|.turn|" }].map((has) => last(world, ["div", "play", has as Record<string, string>], ["div", "turn"]).box);
  expect([free!.minHeight, free!.flexGrow, free!.height]).toEqual([0, 0.35, undefined]);
  expect([known!.height, known!.flexBasis]).toEqual([0, "auto"]);
});

test("the parts of a drawing have colours and lines of their own, which may move", () => {
  const world = made(".map { --c: #0af; color: #123; } .region { fill: #46e; stroke: #1af; stroke-width: 5; stroke-linejoin: round; transition: fill .45s; } .map [class*=\"team-\"] { fill: var(--c); } .gold { fill: #fc0; animation: calls 1s infinite alternate; } @keyframes calls { to { fill: #ffd; } } .fresh { fill: none; stroke: currentColor; animation: won .5s backwards; } @keyframes won { from { stroke-width: 60; opacity: 0; } }");
  expect(last(world, ["svg", "map"], ["path", "region"]).paint).toEqual({ fill: "#46e", stroke: "#1af", strokeWidth: 5, strokeLinejoin: "round" });
  expect(last(world, ["svg", "map"], ["path", "region team-2", { class: "region team-2" }]).paint!.fill).toBe("#0af");
  expect(last(world, ["svg", "map"], ["path", "region"]).box.goes).toEqual([{ name: "fill", ms: 450, ease: "ease" }]);
  const ways = (named: string) => (last(world, ["svg", "map"], ["path", named]).box.ways as Way[])[0]!;
  expect(ways("region gold").paint).toEqual([[1, { fill: "#ffd" }]]);
  expect(ways("fresh").paint).toEqual([[0, { strokeWidth: 60, opacity: 0 }]]);
  expect(last(world, ["svg", "map"], ["path", "fresh"]).paint).toEqual({ fill: "none", stroke: "#123" });
});

test("a tower moves about its foot as far as the map is large, and each moment of it says the same things in the same order", () => {
  const world = made(".map { --c: #0af; } .tower { color: var(--c); } .falls { opacity: 0; animation: falls 1s linear; } @keyframes falls { from { opacity: 1; } 40% { opacity: 1; translate: -7px 4px; } to { opacity: 0; rotate: 16deg; scale: 1.1 .1; } } .holds { animation: holds .5s linear; } @keyframes holds { 50% { translate: 6px 0; } } .pour { --from: 30px; fill: var(--c); animation: pours 1s backwards; } @keyframes pours { from { r: var(--from); } }");
  const wayOf = (named: string) => (last(world, ["svg", "map"], ["g", "place"], ["g", named]).box.ways as Way[])[0]!, still = { rotate: "0deg" }, as = { scaleX: 1 }, high = { scaleY: 1 };
  expect(last(world, ["svg", "map"], ["g", "place"], ["g", "tower falls"]).text.color).toBe("#0af");
  expect(aboutFoot(wayOf("falls"), 2, 0).frames).toEqual({
    "0%": { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }, still, as, high] },
    "40%": { opacity: 1, transform: [{ translateX: -14 }, { translateY: 8 }, still, as, high] },
    "100%": { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "16deg" }, { scaleX: 1.1 }, { scaleY: 0.1 }] },
  });
  expect(Object.keys(aboutFoot(wayOf("holds"), 1, 1).frames)).toEqual(["0%", "50%", "100%"]); // it begins and ends where it stands
  // And a circle that grows from where the style of it says.
  const pour = nodeOf(nodeOf(null, world, "svg", "map"), world, "circle", "pour", undefined, { "--from": "12px" }).look;
  expect((pour.box.ways as Way[])[0]!.paint).toEqual([[0, { r: 12 }]]);
});

test("as land fills or a tower falls, all that stands still on the map stays: only what moves is in a layer that moves", async () => {
  const world = worldOf(await sheetOf(), PHONE), map = nodeOf(nodeOf(null, world, "div", "map-play"), world, "svg", "land-map");
  const one = (tag: string, named: string, key: string, style?: Record<string, unknown>): Piece => ({ key, tag, props: { d: "M0 0" }, node: nodeOf(map, world, tag, named, { class: named }, style) });
  const inPlace = (named: string, key: string): Piece => { const piece = one("g", "place", key); return { ...piece, props: { transform: "translate(10 20) scale(.5)" }, inner: { node: nodeOf(piece.node, world, "g", named, { class: named }), children: key } }; };
  const all = [one("path", "region team-1", "region"), ...["pour", "front"].map((part) => one("circle", `${part} team-1 `, part, { "--from": "0px" })), one("path", "border", "border"), one("text", "worth on-0 ", "worth"), one("text", "worth on-0 late", "late"), one("text", "worth on-1 ", "worth more"),
    inPlace("tower team-1 falls right", "falls"), inPlace("ruin comes ", "ruin"), inPlace("tower team-1 ", "stands"), inPlace("tower team-2 rises", "rises"), inPlace("tower team-2 ", "stands too")];
  const layers = layersOf<string>(all, { shown: ({ key }) => key, standing: (key) => key, moving: () => ({}) });
  const its = (key: string) => layers.filter((layer) => layer.what.includes(key) || layer.grows?.key === key), moves = (key: string) => its(key).map(({ moves, foot, grows }) => Boolean(moves || foot || grows));
  for (const still of ["region", "border", "worth", "worth more", "stands", "stands too"]) expect([still, moves(still)]).toEqual([still, [false]]);
  for (const moved of ["pour", "front", "late", "falls", "ruin", "rises"]) { expect([moved, moves(moved)]).toEqual([moved, [true]]); expect(its(moved)[0]!.what.filter((other) => other !== moved)).toEqual([]); }
  expect(layers.findIndex((layer) => layer.what.includes("border"))).toBeGreaterThan(layers.findIndex(({ grows }) => grows?.key === "front")); // and each is drawn over what came before it
});

test("a number beside its words is never broken, however little room there is", async () => {
  const world = worldOf(await sheetOf(), PHONE);
  expect(last(world, ["dl", "facts deeds"], ["div", "pop"], ["dd"]).box).toMatchObject({ flexShrink: 0 });
});

test("two colours mixed are one, as shapes know no other, also where the colour moves", () => {
  const world = made(".map { --c: #14a4ff; } .may { fill: color-mix(in srgb, var(--c) 34%, #eaf0ff); animation: calls 1s infinite alternate; } @keyframes calls { to { fill: color-mix(in srgb, var(--c) 74%, #eaf0ff); } } .out { background: color-mix(in srgb, #fff 50%, #000); }"), { paint, box } = last(world, ["svg", "map"], ["path", "may"]);
  expect([paint!.fill, (box.ways as Way[])[0]!.paint]).toEqual(["#a1d6ff", [[1, { fill: "#4cb8ff" }]]]); // as a browser mixes them
  expect(last(world, ["p", "out"]).box.backgroundColor).toBe("#808080");
});

test("a finger finds the region under it, its islands too, and a hole belongs to nobody", () => {
  const island = "M10 10l40 0 0 40 -40 0zM100 10l20 0 0 20 -20 0z", ring = "M0 0l30 0 0 30 -30 0zM10 10l10 0 0 10 -10 0z";
  expect(ringsOf(island)).toEqual([[[10, 10], [50, 10], [50, 50], [10, 50]], [[100, 10], [120, 10], [120, 30], [100, 30]]]);
  expect([[30, 30], [110, 20], [70, 20], [30, 60]].map(([x, y]) => holds(island, x!, y!))).toEqual([true, true, false, false]);
  expect([holds(ring, 5, 5), holds(ring, 15, 15)]).toEqual([true, false]);
  expect(middleOf(island)).toEqual([30, 30]);
  expect(ringsOf("M10 10c5 5 10 10 20 20z")).toEqual([]); // an icon, which nobody presses
  // From the screen to the map and back.
  const by = new Matrix(0.4, 20, 300), { x, y } = by.of(500, 250);
  expect([x, y]).toEqual([220, 400]);
  expect(by.inverse().of(x, y)).toEqual({ x: expect.closeTo(500), y: expect.closeTo(250) });
});

test("all of a grid's row is not all of the grid, and a box of a known size hears nothing from what is in it", () => {
  const world = made(".all { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; height: 600px; } .map { height: 100%; } .picture { contain: size; width: 38%; }");
  const map = last(world, ["main", "all"], ["svg", "map", { ":row": "1" }]).box;
  expect([map.height, map.flexGrow]).toEqual([0, 1]); // from nothing, it grows to what its row has
  expect(last(world, ["main"], ["svg", "map"]).box.height).toBe("100%");
  expect(last(world, ["span", "picture"]).sized).toBe(true);
});

test("gradients are said as a phone takes them", () => {
  const { box } = last(made(".wash { --s1: #123456; background: radial-gradient(circle at 104% -4%, var(--s1) 0 48vmax, #0000 calc(48vmax + 1px)), linear-gradient(118deg, #222 0 32%, #0000 calc(32% + 1px)), #333; }"), ["div", "wash"]);
  expect(box.experimental_backgroundImage).toStartWith("radial-gradient(circle at 104% -4%, #123456 0%, #123456 384px, #0000 385px), linear-gradient(118deg, #222 0%, #222 32%");
  expect(box.backgroundColor).toBe("#333");
});

test("the stage's rays reach as far as on the website, and stand still", async () => {
  const world = worldOf(await sheetOf(), PHONE), stage = last(world, ["body", "stage"]).after!, band = last(world, ["body", "page"], ["div", "band"]).after!, walls = last(world, ["body", "stage"], ["div", "play"], ["div", "walls"], ["i", "rays"]);
  expect([stage.rays, band.rays].map((size) => Math.round(size!))).toEqual([2080, 1898]); // 260 hundredths of the screen's longer side, and a place of their own
  expect(walls.rays).toBeGreaterThan(0);
  for (const { box } of [stage, band, walls]) expect([box.ways, box.top, box.left, box.right, box.bottom]).toEqual([undefined, 0, 0, 0, 0]); // no larger than what they light
  expect(last(world, ["body", "page"]).after?.rays).toBeUndefined();
});

test("Android's letters are as large as the website's, not a dot larger", () => {
  const size = last(made("p { font-size: 18px; }", { ...PHONE, dots: 2.625 }), ["p"]).text.fontSize as number;
  expect(Math.ceil(size * 2.625)).toBe(47); // 47.25 of them, which React Native alone would make 48
});

test("the longest name in the lower bar keeps to one word in its place, at every width of a phone", async () => {
  const sheet = await sheetOf(), WORD = 5.4; // "Clasament" in its letters' size, as an Android phone drew it
  for (let width = 320; width <= 440; width++) {
    const world = worldOf(sheet, { ...PHONE, width }), up: [string, string?][] = [["body", "stage"], ["header", "top"], ["nav", "menu"]], bar = last(world, ...up).box, place = last(world, ...up, ["div", "menu-track"], ["a"]);
    const sides = (box: Record<string, unknown>) => ["Left", "Right"].reduce((sum, side) => sum + Number(box[`padding${side}`] ?? box.paddingHorizontal ?? box.padding ?? 0), 0);
    const room = (width - sides(bar)) / 4 - sides(place.box) /* the owner has four */, word = WORD * (place.text.fontSize as number);
    expect({ width, whole: word > 60 && word <= room }).toEqual({ width, whole: true });
  }
});

test("lines are counted as they will be drawn", () => {
  expect(linesOf("one", 20, 300)).toBe(1);
  expect(linesOf("one\ntwo", 20, 300)).toBe(2);
  expect(linesOf("What was the man to do in the Garden of Eden?", 42, 355)).toBe(3);
  expect(linesOf("unbreakable", 60, 100)).toBe(Infinity);
});

test("on the way into a game, pictures are only so high as what a phone's own edges leave: every answer is above the bar", async () => {
  const sheet = await sheetOf();
  const heights = (height: number, top: number, bottom: number) => {
    const world = worldOf(sheet, { ...PHONE, width: 402, height, top, bottom }), of = (...path: [string, string][]) => path.reduce<Node | null>((up, [tag, named]) => nodeOf(up, world, tag, named), null)!.look.box.height as number, way: [string, string][] = [["body", "stage"], ["main", "way-in"]];
    return [of(...way, ["button", "cat"]), of(...way, ["button", "pick of-game"], ["span", "its-picture"])].map(Math.round);
  };
  for (const height of [874, 914]) expect(heights(height, 62, 34)).toEqual(heights(height - 62 - 34, 0, 0));
});

test("an iPhone's lines are made about as long, in as many lines, and those that are so already stay", () => {
  const said = (...lines: string[]) => lines.map((text) => ({ text, width: text.trim().length * 10 }));
  expect(evenly(said("Bible games for ", "you and your ", "friends"))).toBe("Bible games\nfor you and\nyour friends");
  expect(evenly(said("Nobody is in the ranking yet. You can be ", "the first!"))).toBe("Nobody is in the ranking\nyet. You can be the first!");
  expect([evenly(said("One line")), evenly(said("Create your", "own quiz")), evenly([])]).toEqual([null, null, null]);
});

test("all of the website's own style sheets can be read", async () => {
  const sheet: Sheet = await sheetOf(), world = worldOf(sheet, PHONE);
  expect(sheet.rules.length).toBeGreaterThan(1500);
  // No word that only a browser knows reaches the phone: one in a colour that moves takes the whole screen down.
  const left = new Set<string>(), look = (at: string, all: object) => { for (const [name, value] of Object.entries(all)) if (typeof value === "string" ? /currentcolor|inherit|var\(|calc\(|env\(/i.test(value) : typeof value === "number" ? !Number.isFinite(value) : value && typeof value === "object" && !(name in { kids: 1 })) typeof value === "object" ? look(at, value) : left.add(`${at} ${name}: ${value}`); };
  for (const { parts } of sheet.rules) {
    const node = parts.reduce<Node | null>((up, { tag, classes, attrs, state }) => nodeOf(up, world, tag ?? "div", classes?.join(" "), Object.fromEntries([...(attrs ?? []).map(([name, , value]) => [name, value]), ...(state ?? []).map((one) => [`:${one}`, ""])])), nodeOf(null, world, "body", "stage"))!;
    look([node.tag, ...node.classes].join("."), [node.look.box, node.look.text, node.look.paint ?? {}]);
  }
  expect([...left]).toEqual([]);
  for (const [tag, named] of [["div", "play"], ["button", "tile pink"], ["button", "btn big"], ["div", "card"], ["dialog", ""], ["header", "top"]] as const) {
    const { box, text } = nodeOf(nodeOf(null, world, "body", "stage"), world, tag, named).look;
    for (const [name, value] of Object.entries({ ...box, ...text })) if (typeof value === "number") expect([name, Number.isFinite(value)]).toEqual([name, true]);
  }
});

/** What a browser asks for and a phone does by itself, or has no need of. */
const LEFT = "-webkit-box-orient -webkit-font-smoothing -webkit-tap-highlight-color -webkit-touch-callout -webkit-user-select accent-color background-repeat border-start-end-radius border-start-start-radius box-sizing counter-increment counter-reset cursor field-sizing grid-area grid-row grid-template-areas isolation mask-image overflow-wrap overscroll-behavior resize scroll-margin scroll-margin-block scroll-margin-bottom scroll-margin-top scroll-padding scroll-padding-bottom scrollbar-gutter scrollbar-width stroke-dasharray text-indent text-overflow text-underline-offset touch-action user-select vertical-align will-change".split(" ");
test("a new word in the style sheets is known to the app, or is left to browsers on purpose", async () => {
  const say = (await Bun.file("app/look.ts").text()).split("say(name: string, raw: string) {")[1]!.split("\n  }\n")[0]!, known = new Set([...say.matchAll(/case "([\w-]+)"/g)].map(([, name]) => name!));
  expect(known.size).toBeGreaterThan(80);
  const said = new Set((await sheetOf()).rules.flatMap(({ says }) => says.map(([name]) => name)).filter((name) => !name.startsWith("--")));
  // One is here? Say in app/look.ts what it is on a phone, and look at it there beside the website (docs/app.md). Only a word that changes nothing on a phone goes into LEFT.
  expect([...said].filter((name) => !known.has(name) && !LEFT.includes(name))).toEqual([]);
});

test("what stands in groups, one in another, has keys of its own, which stay when a part before it goes", () => {
  const keys = (shows: boolean) => flat([h("p", null), h(Fragment, null, shows && h("i", null), h("b", null), h(Fragment, null, h("u", null), h("s", null))), h("a", null), h("em", { key: "own" })]).map((one) => [(one as ReactElement).type, (one as ReactElement).key]);
  const all = keys(true);
  expect(all.map(([tag]) => tag)).toEqual(["p", "i", "b", "u", "s", "a", "em"]);
  expect(new Set(all.map(([, key]) => key)).size).toBe(7);
  expect(keys(false)).toEqual(all.filter(([tag]) => tag !== "i"));
  expect(flat(["a", 1, " b"])).toEqual(["a1 b"]);
});

test("a message that was empty is there once it has words, and what draws nothing is empty", () => {
  const draws = h(() => null, null);
  expect([nothingIn("", false), nothingIn("", true), nothingIn("No game has this code.", true)]).toEqual([true, true, false]);
  expect([nothingIn(draws, false), nothingIn(draws, true)]).toEqual([false, true]);
});

test("the code to scan is large in the window that invites, also on a small phone", async () => {
  const sheet = await sheetOf(), wide = (screen: Screen) => last(worldOf(sheet, screen), ["body", "stage"], ["dialog", "", { open: "" }], ["div", "dialog-in"], ["div", "share"], ["svg", "qr"]).box.width;
  expect(wide(PHONE)).toBe(300);
  expect(wide({ ...PHONE, width: 360, height: 640 })).toBeWithin(260, 301);
});
