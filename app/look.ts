/**
 * What an element of the website's screens looks like as a part of the phone: the rules of the style sheets (app/css.ts) that are about it, as React Native's own styles.
 * An element knows those around it, so a rule about ".card .tile" counts here as in a browser. What was worked out once is kept: an element that is drawn again is only looked up.
 */
import { BESIDE, type Part, type Pseudo, type Rule, type Sheet } from "./css";

/** The phone's screen in its own points, and how much of each edge its notch and its bars take. */
export interface Screen { width: number; height: number; top: number; right: number; bottom: number; left: number; /** Android makes each size of letters a whole number of its dots, always the larger one: so many dots a point has. */ dots?: number; /** How wide the window is that an element is in, where the style sheets measure by it. */ holder?: number }
type Style = Record<string, any>;
type Mode = "block" | "flex" | "grid" | "contents";
/** Of a part of a drawing. */
export interface Paint { fill?: string; stroke?: string; strokeWidth?: number; strokeLinejoin?: string; strokeLinecap?: string; opacity?: number; /** How large a circle is. */ r?: number }
export interface Look {
  /** Of the part itself, and of the letters in it. */
  box: Style; text: Style;
  hidden?: boolean; mode: Mode; row: boolean;
  /** The columns of a grid, as parts of the room or by what is in them. */
  columns?: { flex?: number; width?: number; grow?: boolean }[];
  /** Where they stand together, when they leave some of the room. */
  stand?: string;
  /** What each of a grid's children does across its cell. */
  across?: string;
  /** The rows of a grid, where they are not all alike. */
  rows?: Row[];
  /** Where what is in it is cut off, from its own edges: top, right, bottom, left; less than nothing lies outside of them. */
  cuts?: [number, number, number, number];
  /** Whether its children share the height. */
  shares?: boolean;
  /** Whether its children share the width: each as much as the others, or what is left over what is in them. */
  spreads?: "even" | "rest";
  /** Its turn among those beside it, and whether it takes a whole line of a grid. */
  order?: number; whole?: boolean;
  /** It stays in sight, so far from the lower edge of the screen. */
  sticks?: number;
  /** And so far from the upper one, once the page is moved past it. */
  sticksUp?: number;
  /** Its height is known. */
  firm?: boolean;
  /** A number stands before each of its children. */
  numbered?: boolean;
  /** Its lines are all about as long. */
  even?: boolean;
  /** The stage's rays of light are drawn in it, and how large the whole of them would be: app/rays.tsx. */
  rays?: number;
  /** Its corners, in hundredths of its width and height, where it is no box. */
  shape?: [x: number, y: number][];
  /** It opens as a circle from a point of it, in parts of its width and height; and what colour most of it has. */
  opens?: { x: number; y: number; ms: number; ease: string; colour?: string };
  /** Its inside is measured by it, and how wide it is will only be known once it is there: its ":wide". */
  holds?: boolean;
  /** A choice that the style sheets draw themselves ("appearance: none"), and not as every browser does. */
  bare?: boolean;
  /** What is in it says nothing about how large it is ("contain: size"). */
  sized?: boolean;
  /** One that would go with the words around it, but has lines of its own. */
  apart?: boolean;
  /** A button of no other kind: its words stand in its middle. */
  words?: boolean;
  scroll?: "x" | "y"; fixed?: boolean; lines?: number; fit?: "contain" | "cover";
  /** Which part of a picture that is higher than its place is seen there: 0 its top, 100 its foot. */
  shows?: number;
  /** A picture without so much of its colours, and so much darker: from 0 to 1. */
  faded?: { grey: number; dark: number };
  before?: Look; after?: Look; content?: string;
  paint?: Paint;
  /** The colour of what a field asks for while nothing is written in it. */
  hint?: string;
}
/** A row: a part of the room that is left, so high, or as high as what is in it, and then at most so high. */
type Row = { flex: number; least: number } | { size: number | string } | { most?: string; gives: boolean };
interface Env { /** How wide what measures its own inside is. */ holder?: number; size: number; vars: Record<string, string>; text: Style; line: number | string }
type Attrs = Record<string, string>;

export interface Node { tag: string; id?: string; classes: string[]; attrs: Attrs; up: Node | null; env: Env; look: Look; kids: Map<string, Node>; world: World; /** Inside a line of words, where a part has no place of its own. */ words?: { node: Node; inWords: true }; box: { node: Node; inWords: false } }
export interface World { screen: Screen; find: (tag: string, classes: string[]) => Rule[]; frames: Sheet["frames"]; moving: Set<string>; /** Those that may be lifted over the page. */ lifted: Set<string>; /** Those that may stand elsewhere than they were written. */ placed: Set<string>; /** Those of a line of words that may have lines of their own. */ apart: Set<string>; /** And those that look otherwise by what stands beside them: by themselves, or by what they are in. */ beside: Set<string>; lined: Set<string>; /** What a rule asks of an element beside its tag and its names. */ attrs: Set<string>; asks: Sheet["asks"]; /** Which elements are asked what is in them, by their names; and the names that are asked for. */ askers: Map<string, Set<string>>; wanted: Set<string>; meets: (at: string) => boolean }

export const REM = 18;
const FAMILIES: [like: RegExp, family: string | undefined][] = [[/Rubik|--loud/, "Loud"], [/Atkinson|--calm|Numbers/, "Calm"], [/monospace/, "monospace"]];

// Numbers: what a length says on this screen. A part of something else ("50%") stays as it is, as the phone's own layout knows that word too.
interface Sum { px: number; part: number }
const units = (screen: Screen, size: number): Record<string, number> => ({
  px: 1, "": 1, em: size, rem: REM, vw: screen.width / 100, vh: screen.height / 100, dvh: screen.height / 100, svh: screen.height / 100, lvh: screen.height / 100, vmin: Math.min(screen.width, screen.height) / 100, vmax: Math.max(screen.width, screen.height) / 100,
  cqw: (screen.holder ?? screen.width) / 100, cqi: (screen.holder ?? screen.width) / 100, cqh: screen.height / 100, ch: size * 0.6, ms: 1, s: 1000, deg: 1, turn: 360, rad: 180 / Math.PI, fr: 1,
});
/** Works out "calc(100vw - 2 * max(16px, env(safe-area-inset-left)))". Nothing, if there is a word in it that is no number. `whole`: what "100%" is, where that has to be known. */
export function sum(text: string, screen: Screen, size: number, whole?: number): Sum | null {
  const words = text.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?[a-z%]*|[a-z-]+\(|[()+*/,-]|[a-z][\w-]*/gi);
  if (!words) return null;
  const by = units(screen, size);
  let i = 0, wrong = false;
  const add = (): Sum => {
    let all = times();
    while (words[i] === "+" || words[i] === "-" || (words[i] !== undefined && /^-[\d.]/.test(words[i]!))) {
      const sign = words[i] === "-" ? -1 : 1;
      if (words[i] === "+" || words[i] === "-") i++;
      const next = times();
      all = { px: all.px + sign * next.px, part: all.part + sign * next.part };
    }
    return all;
  };
  const times = (): Sum => {
    let all = one();
    while (words[i] === "*" || words[i] === "/") {
      const over = words[i++] === "/", next = one();
      if (over) all = { px: all.px / next.px, part: all.part / next.px };
      else all = all.part || !next.part ? { px: all.px * next.px, part: all.part * next.px } : { px: next.px * all.px, part: next.part * all.px };
    }
    return all;
  };
  const one = (): Sum => {
    const word = words[i++];
    if (word === undefined) return ((wrong = true), { px: 0, part: 0 });
    if (word === "(" || word === "calc(") { const all = add(); i++; return all; }
    if (word === "-") { const all = one(); return { px: -all.px, part: -all.part }; }
    if (word === "env(") {
      const edge = words[i++]?.replace("safe-area-inset-", "") as keyof Screen;
      while (words[i] !== undefined && words[i] !== ")") i++;
      i++;
      return { px: screen[edge] ?? 0, part: 0 };
    }
    if (word === "min(" || word === "max(" || word === "clamp(") {
      const all: Sum[] = [add()];
      while (words[i] === ",") (i++, all.push(add()));
      i++;
      if (all.some((n) => n.part)) {
        // min(420px, 90%): the phone has a word of its own for the most and the least something may be. `lengths` takes this apart.
        wrong = true;
        return all[0]!;
      }
      const px = all.map((n) => n.px);
      return { px: word === "min(" ? Math.min(...px) : word === "max(" ? Math.max(...px) : Math.max(px[0]!, Math.min(px[1]!, px[2]!)), part: 0 };
    }
    const [, n, unit = ""] = /^(-?[\d.]+(?:e-?\d+)?)([a-z%]*)$/i.exec(word) ?? [];
    if (n === undefined) return ((wrong = true), { px: 0, part: 0 });
    if (unit === "%") return whole === undefined ? { px: 0, part: Number(n) } : { px: (Number(n) * whole) / 100, part: 0 };
    if (!(unit in by)) wrong = true;
    return { px: Number(n) * (by[unit] ?? 0), part: 0 };
  };
  const all = add();
  return wrong || i < words.length || !Number.isFinite(all.px) ? null : all;
}

/** Words of a value, those in brackets as one. */
const cache = new Map<string, string[]>();
function words(value: string, at = /\s/): string[] {
  const key = at.source + value;
  let its = cache.get(key);
  if (!its) {
    its = [];
    let deep = 0, from = 0;
    for (let i = 0; i <= value.length; i++) {
      const c = value[i];
      if (c === "(") deep++;
      else if (c === ")") deep--;
      else if (c === undefined || (!deep && at.test(c))) {
        const word = value.slice(from, i).trim();
        if (word) its.push(word);
        from = i + 1;
      }
    }
    cache.set(key, its);
  }
  return its;
}

const side = (name: string) => name[0]!.toUpperCase() + name.slice(1);
const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
const PLACE: Record<string, string> = { start: "flex-start", end: "flex-end", left: "flex-start", right: "flex-end", normal: "stretch", "flex-start": "flex-start", "flex-end": "flex-end", center: "center", stretch: "stretch", baseline: "baseline", "space-between": "space-between", "space-around": "space-around", "space-evenly": "space-evenly" };
const place = (value: string) => PLACE[value.replace(/^(un)?safe /, "")];
/** All that is passed on from an element to what is in it, wherever it is not said again. */
const HANDED = ["color", "fontFamily", "fontWeight", "fontSize", "lineHeight", "textAlign", "letterSpacing", "fontVariant", "fontStyle", "textShadowColor", "textShadowOffset", "textShadowRadius", "textWrap", "whiteSpace"];

/** A value with what its names stand for. Null: one of them stands for nothing here. */
function told(value: string, vars: Record<string, string>, deep = 0): string | null {
  if (!value.includes("var(")) return value;
  if (deep > 12) return null;
  const at = value.indexOf("var(");
  let open = 1, i = at + 4;
  while (i < value.length && open) { if (value[i] === "(") open++; else if (value[i] === ")") open--; i++; }
  const inside = value.slice(at + 4, i - 1), comma = words(inside, /,/), name = comma[0]!, usual = comma.length > 1 ? inside.slice(inside.indexOf(",") + 1).trim() : null;
  const is = vars[name] ?? usual;
  return is === null ? null : told(value.slice(0, at) + is + value.slice(i), vars, deep + 1);
}

/** Two full colours mixed are said as the one that they make: what a phone draws shapes with knows no mixing. */
const mixed = (value: string): string => value.replace(/color-mix\(in srgb, *(#[\da-f]{3,6}) *([\d.]+)%, *(#[\da-f]{3,6})\)/gi, (_, a: string, part: string, b: string) => {
  const [one, other] = [a, b].map((all) => (all.length < 6 ? [...all.slice(1)].map((n) => n + n) : all.slice(1).match(/../g)!).map((n) => parseInt(n, 16))) as [number[], number[]];
  return `#${one.map((n, i) => Math.round(n * (Number(part) / 100) + other[i]! * (1 - Number(part) / 100)).toString(16).padStart(2, "0")).join("")}`;
});

/** The curve of a movement: app/moves.ts makes of it what the phone's own animations take. */
export type Ease = string;
export interface Way { frames: Record<string, Style>; /** Of a part of a drawing: what it has at some moments, from 0 to 1. */ paint?: [at: number, has: Paint][]; ms: number; wait: number; ease: Ease; times: number | "infinite"; turns: boolean; fill: string }

class Reading {
  look: Look = { box: {}, text: {}, mode: "block", row: false };
  display = "";
  direction?: string; wrap?: string; flow?: string; wide?: string; tracks?: string; lines?: string;
  its: Record<string, string | undefined> = {};
  /** The most or the least that a width or a height brought with it, and what was said of that before: the next width takes it back. */
  lent: { width?: [limit: string, was: unknown]; height?: [limit: string, was: unknown] } = {};
  moves: Record<string, any> = {};
  turned: { translate?: string; rotate?: string; scale?: string; transform?: string } = {};
  readonly screen: Screen;
  constructor(readonly env: Env, readonly world: World, readonly up: Node | null) { this.screen = env.holder ? { ...world.screen, holder: env.holder } : world.screen; }

  px(value: string): number | string | undefined {
    if (value === "auto") return "auto";
    const all = sum(value, this.screen, this.env.size);
    if (!all) return undefined;
    if (all.part && !all.px) return `${all.part}%`;
    return all.part ? undefined : all.px;
  }
  /** Lengths inside of other words, as in a shadow: "inset 0 -.3em 0 #fff". */
  within(value: string): string {
    return words(value, /,/).map((layer) => words(layer).map((word) => (/^-?[\d.]|^(calc|min|max|clamp|env)\(/.test(word) ? this.px(word) ?? word : word)).map((word) => (typeof word === "number" ? `${Math.round(word * 100) / 100}px` : word)).join(" ")).join(", ");
  }
  set(name: string, value: string) {
    const px = this.px(value), { box } = this.look;
    if (px !== undefined) return void (box[name] = px);
    // "calc(100% + 2px)": a part of what it is in, and points. The phone takes one of them, so the points go where they come to the same.
    const both = sum(value, this.screen, this.env.size);
    if (!both && /^(padding|margin)/.test(name)) { const room = sum(value, this.screen, this.env.size, this.screen.holder ?? this.screen.width); return void (room && (box[name] = room.px)); } // "max(16px, calc((100% - 868px) / 2))"
    if (!both?.part) return;
    if (/^(top|left|right|bottom)$/.test(name)) (box[name] = `${both.part}%`), (box[`margin${side(name)}`] = both.px);
    else if (name === "width" && both.part === 100) delete box.width, delete this.its.shrinks, (this.its["align-self"] = this.its["justify-self"] = "stretch");
    else if (name === "height" && both.part === 100) delete box.height, Object.assign(box, { flexGrow: 1, marginBottom: -both.px });
  }
  /** A width or a height: also "min(420px, 90%)", which is one of them and the most it may be. */
  length(name: "width" | "height", value: string) {
    const [, how, inside] = /^(min|max)\((.*)\)$/.exec(value) ?? [], Name = side(name), { box } = this.look, lent = this.lent[name];
    if (lent) { delete this.lent[name]; if (lent[1] === undefined) delete box[lent[0]]; else box[lent[0]] = lent[1]; }
    if (/^(fit|max|min)-content/.test(value)) return void ((this.its.shrinks = "yes"), delete box[name]);
    if (value === "auto") return void delete box[name];
    if (how) {
      const parts = words(inside!, /,/).map((one) => this.px(one)), whole = parts.find((one) => typeof one === "string"), fixed = parts.filter((one) => typeof one === "number") as number[];
      if (whole !== undefined && fixed.length) { const limit = `${how === "min" ? "max" : "min"}${Name}`; this.lent[name] = [limit, box[limit]]; return void ((box[name] = whole), (box[limit] = how === "min" ? Math.min(...fixed) : Math.max(...fixed))); }
    }
    this.set(name, value);
  }
  four(name: string, value: string, end = "") {
    const all = words(value), [top = "0", right = top, bottom = top, left = right] = all;
    for (const [edge, its] of [["Top", top], ["Right", right], ["Bottom", bottom], ["Left", left]] as const) this.set(`${name}${edge}${end}`, its);
  }
  /** A gradient in a phone's own words: lengths in points, and each colour once for each of its places. */
  gradient(layer: string): string {
    const plain = layer.replace(/(-?[\d.]+)(em|rem|vmax|vmin|vw|dvh)\b/g, (one) => `${this.px(one)}px`).replace(/calc\([^()]*\)/g, (one) => { const px = this.px(one); return typeof px === "number" ? `${px}px` : px ?? "0px"; }).replace(/ 0(?=[ ,)])/g, " 0%");
    const [, how, inner] = /^([\w-]+)\((.*)\)$/s.exec(plain)!, stops = words(inner!, /,/).flatMap((stop) => { const [colour, from, to] = words(stop); return to && /^(#|rgb|[a-z]+$)/.test(colour!) && /^-?[\d.]/.test(from!) ? [`${colour} ${from}`, `${colour} ${to}`] : [stop]; });
    return `${how}(${stops.join(", ")})`;
  }
  background(value: string) {
    const layers = words(value, /,/), images = layers.filter((layer) => /^(linear|radial)-gradient\(/.test(layer)), last = words(layers.at(-1)!), { box } = this.look;
    delete box.experimental_backgroundImage;
    if (value.startsWith("repeating-conic-gradient(")) return; // the rays: "mask" says how far they reach
    if (images.length) box.experimental_backgroundImage = images.map((layer) => this.gradient(layer.replace(/\)[^)]*$/, ")"))).join(", ");
    const colour = last.find((word) => /^#|^rgb|^hsl|^(white|black|transparent|currentColor)$/i.test(word) || word === "none");
    if (colour === "none" || (!colour && !images.length)) delete box.backgroundColor;
    else if (colour) box.backgroundColor = colour;
  }
  font(value: string) {
    const { text } = this.look;
    if (value === "inherit") { for (const name of ["fontFamily", "fontWeight", "fontSize", "fontVariant"]) delete text[name]; this.its.line = undefined; return; } // as it is around it
    const all = words(value), at = all.findIndex((word) => /^[\d.]|^(calc|clamp|min|max)\(/.test(word) && !/^[1-9]00$/.test(word));
    if (at < 0) return;
    const [size, line] = words(all[at]!, /\//), weight = all.slice(0, at).find((word) => /^[1-9]00$/.test(word));
    this.say("font-weight", weight ?? "400");
    this.say("font-size", size!);
    this.say("line-height", line ?? "1.35");
    this.say("font-family", all.slice(at + 1).join(" "));
  }

  say(name: string, raw: string) {
    const its = told(raw, this.env.vars), { box, text } = this.look, { env } = this;
    if (its === null || its === "") return;
    const value = mixed(its);
    switch (name) {
      case "display": this.display = value; if (value !== "none") delete this.look.hidden; else this.look.hidden = true; return;
      case "flex-direction": this.direction = value; return;
      case "flex-wrap": this.wrap = value; return;
      case "flex-flow": for (const word of words(value)) if (/wrap/.test(word)) this.wrap = word; else this.direction = word; return;
      case "align-items": case "justify-content": case "align-content": case "justify-items": this.its[name] = place(value); return;
      case "place-items": this.its["align-items"] = this.its["justify-items"] = place(value); return;
      case "place-content": this.its["align-content"] = this.its["justify-content"] = place(value); return;
      case "align-self": case "justify-self": this.its[name] = place(value) ?? "auto"; return;
      case "grid-template-columns": this.tracks = value; return;
      case "grid-template": { const [rows, columns] = words(value, /\//); this.lines = rows; if (columns) this.tracks = columns; return; }
      case "grid-template-rows": case "grid-auto-rows": this.lines = value; return;
      case "container-type": this.its.holds = value; return;
      case "contain": this.look.sized = value === "size"; return;
      case "grid-auto-flow": this.flow = value; return;
      case "grid-auto-columns": this.wide = value; return;
      case "clip-path": { if (value.startsWith("polygon(")) return void (this.look.shape = words(value.slice(8, -1), /,/).map((one) => words(one).map(parseFloat) as [number, number])); const [, edges] = /^inset\((.*)\)$/.exec(value) ?? [], far = edges ? words(edges).map((one) => this.px(one)) : []; if (far.length && far.every((one) => typeof one === "number")) { const [top, right = top, bottom = top, left = right] = far as number[]; return void (this.look.cuts = [top!, right!, bottom!, left!]); } const [, radius, x, y] = /^circle\((\S+) at ([\d.]+)% ([\d.]+)%\)$/.exec(value) ?? []; if (radius) this.look.opens = parseFloat(radius) ? { x: Number(x) / 100, y: Number(y) / 100, ms: 550, ease: "cubic-bezier(.2, .8, .3, 1)", colour: env.vars["--s0"] } : undefined; return; }
      case "list-style": if (value === "decimal") this.look.numbered = true; return;
      case "text-wrap": text.textWrap = value; return;
      case "order": this.look.order = Number(value); return;
      case "grid-column": this.look.whole = /\/ *-1/.test(value); return;
      case "flex": {
        if (value === "none") return void Object.assign(box, { flexGrow: 0, flexShrink: 0, flexBasis: "auto" });
        const [grow = "1", shrink = "1", basis = "0"] = words(value);
        this.its.part = basis === "0" && words(value).length < 3 ? "yes" : undefined; // a part of the height, and where that is not known, as high as what is in it
        const n = (one: string) => sum(one, this.screen, env.size)?.px ?? 0;
        return void Object.assign(box, value === "auto" ? { flexGrow: 1, flexShrink: 1, flexBasis: "auto" } : { flexGrow: n(grow), flexShrink: n(shrink), flexBasis: this.px(basis) ?? "auto" });
      }
      case "flex-grow": case "flex-shrink": box[camel(name)] = Number(value); return;
      case "flex-basis": this.set("flexBasis", value); return;
      case "gap": { const [row, column = row] = words(value); this.set("rowGap", row!); this.set("columnGap", column!); return; }
      case "row-gap": case "column-gap": this.set(camel(name), value); return;
      case "padding": case "margin": this.four(name, value); return;
      case "padding-inline": case "margin-inline": case "padding-block": case "margin-block": {
        const [what, way] = name.split("-") as [string, string], [from, to = from] = words(value), [a, b] = way === "inline" ? ["Left", "Right"] : ["Top", "Bottom"];
        this.set(what + a, from!);
        this.set(what + b, to!);
        return;
      }
      case "padding-top": case "padding-right": case "padding-bottom": case "padding-left": case "margin-top": case "margin-right": case "margin-bottom": case "margin-left": this.set(camel(name), value); return;
      case "inset": { const [top = "auto", right = top, bottom = top, left = right] = words(value); for (const [edge, its] of Object.entries({ top, right, bottom, left })) { delete box[edge]; if (its !== "auto") this.set(edge, its); } return; }
      case "inset-inline": case "inset-block": { const [from, to = from] = words(value), [a, b] = name === "inset-inline" ? ["left", "right"] : ["top", "bottom"]; this.set(a!, from!); this.set(b!, to!); return; }
      case "top": case "right": case "bottom": case "left": if (value === "auto") delete box[name]; else this.set(name, value); return;
      case "width": case "height": this.length(name, value); return;
      case "min-width": case "min-height": case "max-width": case "max-height": for (const of of ["width", "height"] as const) if (this.lent[of]?.[0] === camel(name)) delete this.lent[of]; if (value === "none" || value === "auto") delete box[camel(name)]; else if (!/content/.test(value)) this.set(camel(name), value); return;
      case "position":
        delete this.look.fixed;
        delete box.position;
        if (value === "absolute") box.position = "absolute";
        else if (value === "fixed") (box.position = "absolute"), (this.look.fixed = true);
        else if (value !== "static") box.position = "relative";
        this.its.sticks = value === "sticky" ? "yes" : undefined;
        return;
      case "z-index": { const all = value !== "auto" && sum(value, this.screen, env.size); if (all) box.zIndex = Math.round(all.px); return; }
      case "overflow": case "overflow-x": case "overflow-y": {
        const [x, y = x] = words(value);
        for (const [way, how] of [["x", name === "overflow-y" ? undefined : x], ["y", name === "overflow-x" ? undefined : name === "overflow-y" ? x : y]] as const) {
          if (how === "auto" || how === "scroll") this.look.scroll = way;
          else if (how && this.look.scroll === way) delete this.look.scroll;
          if (how === "hidden" || how === "clip") (box.overflow = "hidden"), (this.its.clips = how === "clip" && way === "x" ? "yes" : undefined);
          else if (how === "visible") delete box.overflow;
        }
        return;
      }
      case "border": case "border-top": case "border-bottom": case "border-left": case "border-right": {
        const edge = name === "border" ? "" : side(name.slice(7)), all = words(value), wide = all.map((word) => this.px(word)).find((one) => typeof one === "number"), colour = all.find((word) => /^#|^rgb|^currentcolor/i.test(word));
        if (!edge) for (const one of ["Top", "Right", "Bottom", "Left"]) { delete box[`border${one}Width`]; delete box[`border${one}Color`]; } // all four are said anew
        box[`border${edge}Width`] = value === "none" ? 0 : wide ?? 0;
        if (!edge && /dashed|dotted/.test(value)) box.borderStyle = /dashed/.test(value) ? "dashed" : "dotted";
        if (colour) box[`border${edge}Color`] = colour;
        return;
      }
      case "border-width": this.four("border", value, "Width"); return;
      case "border-top-width": case "border-bottom-width": this.set(camel(name), value); return;
      case "border-color": case "border-top-color": box[camel(name)] = value; return;
      case "border-radius": {
        if (value === "inherit") { const its = this.up?.look.box.borderTopLeftRadius; for (const at of ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]) if (its !== undefined) box[`border${at}Radius`] = its; return; }
        const [a = "0", b = a, c = a, d = b] = words(words(value, /\//)[0]!);
        for (const [at, its] of [["TopLeft", a], ["TopRight", b], ["BottomRight", c], ["BottomLeft", d]] as const) this.set(`border${at}Radius`, its);
        return;
      }
      case "outline": { const all = words(value), wide = all.map((word) => this.px(word)).find((one) => typeof one === "number"); if (value === "none" || !wide) return void delete box.outlineWidth; Object.assign(box, { outlineWidth: wide, outlineStyle: "solid", outlineColor: all.find((word) => /^#|^rgb/.test(word)) ?? env.text.color }); return; }
      case "outline-offset": this.set("outlineOffset", value); return;
      case "background": case "background-image": this.background(value); return;
      case "background-color": box.backgroundColor = value; return;
      case "box-shadow": if (value === "none") delete box.boxShadow; else box.boxShadow = this.within(value); return;
      case "opacity": { const all = sum(value, this.screen, env.size); if (all) box.opacity = all.px; return; }
      case "visibility": Object.assign(box, value === "hidden" ? { opacity: 0, pointerEvents: "none" } : {}); return;
      case "pointer-events": box.pointerEvents = value === "none" ? "none" : "auto"; return;
      case "aspect-ratio": { const [wide, high = "1"] = words(value, /\//), n = (one: string) => sum(one, this.screen, env.size)?.px ?? 1; if (value === "auto") delete box.aspectRatio; else box.aspectRatio = n(wide!) / n(high); return; }
      case "filter": { const part = (name: string) => { const said = new RegExp(`${name}\\(([\\d.]+)\\)`).exec(value)?.[1]; return said === undefined ? undefined : Number(said); }; this.look.faded = value === "none" ? undefined : { grey: part("grayscale") ?? 0, dark: 1 - (part("brightness") ?? 1) }; return; }
      case "object-fit": this.look.fit = value === "cover" ? "cover" : "contain"; return;
      case "object-position": { const at = /^50% ([\d.]+)%$/.exec(value); this.look.shows = at ? Number(at[1]) : undefined; return; }
      case "translate": case "rotate": case "scale": case "transform": this.turned[name] = value === "none" ? undefined : value; return;
      case "transform-origin": box.transformOrigin = this.within(value); return;
      case "transition": this.moves.transition = value; return;
      case "transition-delay": this.moves.transitionDelay = value; return;
      case "animation": this.moves.animation = value === "none" ? undefined : value; return;
      case "animation-delay": this.moves.animationDelay = value; return;
      case "animation-name": if (this.moves.animation) this.moves.animation = this.moves.animation.replace(/^[\w-]+/, value); return;
      case "appearance": this.look.bare = value === "none"; return;
      case "content": this.look.content = /^counter\(/.test(value) ? /\d+/.exec(Object.keys(this.up?.attrs ?? {}).find((name) => name.startsWith(":nth")) ?? "")?.[0] ?? "" : value.replace(/^["']|["']$/g, ""); return;
      // The letters.
      case "color": text.color = /currentcolor|inherit/i.test(value) ? env.text.color : value; return;
      case "font": this.font(value); return;
      case "font-size": { const px = value === "inherit" ? undefined : this.px(value); const size = typeof px === "number" ? px : typeof px === "string" ? (parseFloat(px) / 100) * (this.up?.env.size ?? REM) : undefined; if (size !== undefined) text.fontSize = size; return; }
      case "font-weight": text.fontWeight = value === "bold" ? "700" : value === "bolder" ? (Number(env.text.fontWeight ?? 400) < 550 ? "700" : "900") : value === "normal" ? "400" : value === "inherit" ? env.text.fontWeight : value; return;
      case "font-family": { const its = FAMILIES.find(([like]) => like.test(raw) || like.test(value)); if (its) text.fontFamily = its[1]; return; }
      case "font-style": text.fontStyle = value; return;
      case "font-variant-numeric": text.fontVariant = value === "tabular-nums" ? ["tabular-nums"] : []; return;
      case "line-height": this.its.line = value; return;
      case "letter-spacing": { const px = this.px(value); if (typeof px === "number") text.letterSpacing = px; return; }
      case "text-align": text.textAlign = value === "start" ? "left" : value === "end" ? "right" : value; return;
      case "text-decoration": text.textDecorationLine = /underline/.test(value) ? "underline" : /line-through/.test(value) ? "line-through" : "none"; return;
      case "text-shadow": {
        const all = words(words(value, /,/)[0]!), [x = 0, y = 0, blur = 0] = all.map((word) => this.px(word)).filter((one) => typeof one === "number") as number[], colour = all.find((word) => /^#|^rgb/.test(word));
        if (colour || value === "none") Object.assign(text, { textShadowColor: colour ?? "transparent", textShadowOffset: { width: x, height: y }, textShadowRadius: colour ? blur || 0.01 : 0 });
        return;
      }
      case "white-space": text.whiteSpace = value; return;
      case "-webkit-line-clamp": this.look.lines = Number(value) || undefined; return;
      // A part of a drawing.
      case "fill": case "stroke": (this.look.paint ??= {})[name] = value; return;
      case "r": { const px = this.px(value); if (typeof px === "number") (this.look.paint ??= {}).r = px; return; }
      case "stroke-width": { const px = this.px(value); if (typeof px === "number") (this.look.paint ??= {}).strokeWidth = px; return; }
      case "stroke-linejoin": case "stroke-linecap": (this.look.paint ??= {})[camel(name) as "strokeLinejoin"] = value; return;
      case "mask": { const far = /^radial-gradient\(circle at 50% 104%, .*#0000 (calc\(.+\))\)$/.exec(value), px = far && this.px(far[1]!); if (typeof px === "number") this.look.rays = (px * 260) / 114; return; } // their light is gone at 114 hundredths, in a picture of 260
      case "--as": this.its.as = value; return;
    }
  }

  /** The turning, the moving and the growing of a part, one after the other. */
  transform(): Style[] | undefined {
    const { translate, rotate, scale, transform } = this.turned, all: Style[] = [];
    const both = (name: string, one = "0"): Style[] => { const all = sum(one, this.screen, this.env.size); return !all ? [{ [name]: 0 }] : all.part && all.px ? [{ [name]: `${all.part}%` }, { [name]: all.px }] : [{ [name]: all.part ? `${all.part}%` : all.px }]; };
    const n = (one = "0") => this.px(one) ?? 0, plain = (one = "1") => sum(one, this.screen, 1)?.px ?? 1;
    if (translate) { const [x, y] = words(translate); all.push(...both("translateX", x), ...both("translateY", y)); }
    if (rotate) all.push({ rotate: `${n(rotate)}deg` });
    if (scale) { const [x, y = x] = words(scale); all.push(...(x === y ? [{ scale: plain(x) }] : [{ scaleX: plain(x) }, { scaleY: plain(y) }])); }
    if (transform) for (const one of words(transform.replace(/\)(?=[a-z])/gi, ") "))) {
      const [, how, inside] = /^([a-zA-Z]+)\((.*)\)$/s.exec(one) ?? [], [x, y] = words(inside ?? "", /,/);
      if (how === "translate") all.push(...both("translateX", x), ...both("translateY", y));
      else if (how!.startsWith("translate")) all.push(...both(how!, x));
      else if (how!.startsWith("rotate")) all.push({ [how!]: `${n(x)}deg` });
      else if (how === "scale" && y) all.push({ scaleX: plain(x) }, { scaleY: plain(y) });
      else if (how!.startsWith("scale")) all.push({ [how!]: plain(x) });
    }
    return all.length ? all : undefined;
  }
}

/** "currentColor" is the colour of its own letters, which may be said after it. */
const coloured = <T extends Style | Paint | undefined>(look: T, colour: string): T => { const all = look as Style | undefined; for (const name in all) if (typeof all[name] === "string" && /currentcolor/i.test(all[name])) all[name] = all[name].replace(/currentcolor/gi, colour); return look; };
/** Movements, as Reanimated's own CSS animations and transitions take them: they run beside JavaScript. The curves stay words until app/elements.tsx needs them. */
function moving(reading: Reading): Style {
  const { moves, world } = reading, out: Style = {}, ms = (one: string) => sum(one, world.screen, 1)?.px ?? 0, time = /^-?[\d.]+m?s$|^calc\(/;
  if (moves.animation) {
    const ways: Way[] = [];
    for (const one of words(moves.animation, /,/)) {
      const all = words(one), name = all.find((word) => word in world.frames);
      if (!name) continue;
      const times = all.filter((word) => time.test(word)).map(ms), ease = all.find((word) => /^(cubic-bezier|steps)\(|^(ease|linear|ease-in|ease-out|ease-in-out)$/.test(word)) ?? "ease", count = all.find((word) => word === "infinite" || /^\d+(\.\d+)?$/.test(word)), fill = all.find((word) => /^(both|forwards|backwards)$/.test(word)) ?? "none";
      const frames: Record<string, Style> = {}, paint: [number, Paint][] = [];
      for (const [at, says] of world.frames[name]!) {
        const frame = new Reading(reading.env, world, reading.up);
        for (const [what, value] of says) frame.say(what, value);
        const { box, text } = frame.look, transform = frame.transform(), colour = text.color ?? reading.look.text.color ?? reading.env.text.color;
        coloured(box, colour), coloured(frame.look.paint, colour);
        paint.push([at, { ...frame.look.paint, ...(box.opacity !== undefined && { opacity: box.opacity }) }]);
        frames[`${Math.round(at * 1000) / 10}%`] = { ...box, ...(text.color && { color: text.color }), ...(transform ? { transform } : says.some(([what]) => what === "transform") && { transform: [{ translateY: 0 }] }) };
      }
      ways.push({ frames, ms: times[0] ?? 0, wait: moves.animationDelay ? ms(moves.animationDelay) : times[1] ?? 0, ease, times: count === "infinite" ? "infinite" : Number(count ?? 1), turns: all.includes("alternate"), fill, ...(reading.look.paint && { paint }) });
    }
    if (ways.length) out.ways = ways;
  }
  if (moves.transition && moves.transition !== "none") {
    const all = words(moves.transition, /,/).map((one) => words(one)), NAMES: Record<string, string[]> = { transform: ["transform"], opacity: ["opacity"], background: ["backgroundColor"], "background-color": ["backgroundColor"], color: ["color"], "box-shadow": ["boxShadow"], "border-color": ["borderColor"], fill: ["fill"], width: ["width"], height: ["height"], "max-height": ["maxHeight"] };
    const goes = all.flatMap((one) => (NAMES[one[0]!] ?? []).map((name) => ({ name, ms: ms(one.find((word) => time.test(word)) ?? "0s"), ease: one.find((word) => /^(cubic-bezier|steps)\(|^(ease|linear|ease-in|ease-out|ease-in-out)$/.test(word)) ?? "ease" })));
    if (goes.length) out.goes = goes;
  }
  return out;
}

const NONE: Attrs = {};
const attr = (node: Node, [name, how, value]: [string, string, string]) => { const its = node.attrs[name]; return its !== undefined && (!how || (how === "=" ? its === value : how === "$=" ? its.endsWith(value) : how === "^=" ? its.startsWith(value) : its.includes(value))); };
type Bare = Pick<Node, "tag" | "id" | "classes" | "attrs" | "up">;
function fits(node: Bare, part: Part): boolean {
  if (part.tag && part.tag !== node.tag) return false;
  if (part.id && part.id !== node.id) return false;
  if (part.classes) for (const name of part.classes) if (!node.classes.includes(name)) return false;
  if (part.attrs) for (const one of part.attrs) if (!attr(node as Node, one)) return false;
  if (part.state) for (const one of part.state) if (one === "root" ? node.up !== null : !(`:${one}` in node.attrs)) return false;
  if (part.after && !(node.attrs[":after"] && fits(beforeOf(node.attrs[":after"]), part.after[0]!))) return false;
  if (part.has) for (const among of part.has) if (!among.some((name) => node.attrs[":has"]?.includes(`|${name}|`))) return false;
  if (part.is) for (const among of part.is) if (!among.some((parts) => meets(node, parts))) return false;
  if (part.not) for (const parts of part.not) if (meets(node, parts)) return false;
  return true;
}
/** What stands right before an element, as elements.tsx wrote it down: "li.mine". */
const beforeOf = (said: string): Bare => { const [tag, ...classes] = said.split("."); return { tag: tag!, classes, attrs: NONE, up: null, id: undefined }; };
export function meets(node: Bare, parts: Part[], at = parts.length - 1): boolean {
  if (!fits(node, parts[at]!)) return false;
  if (at === 0) return true;
  if (parts[at]!.up === ">") return node.up !== null && meets(node.up, parts, at - 1);
  for (let one = node.up; one; one = one.up) if (meets(one, parts, at - 1)) return true;
  return false;
}

/** The rules that hold on this screen, by the last thing each asks for: so that few are looked at for one element. */
export function worldOf({ rules, asks, frames }: Sheet, screen: Screen): World {
  const by = new Map<string, Rule[]>(), order = new Map<Rule, number>(), moving = new Set<string>(), placed = new Set<string>(), apart = new Set<string>(), lifted = new Set<string>(), beside = new Set<string>(), lined = new Set<string>(), known = new Map<string, Rule[]>(), asked = new Map<string, boolean>();
  const one = (at: string): boolean => at.split(/\s+and\s+/).every((ask) => {
    const [, name, value] = /\(\s*([\w-]+)\s*:\s*([^)]+)\)/.exec(ask) ?? [];
    if (!name) return /^(screen|all)$/.test(ask.trim());
    if (name === "orientation") return (value === "landscape") === screen.width > screen.height;
    if (name === "pointer") return value === "coarse";
    if (name === "prefers-reduced-motion" || name === "display-mode") return false;
    if (name.endsWith("aspect-ratio")) { const [a, b = "1"] = value!.split("/"), ratio = Number(a) / Number(b), is = screen.width / screen.height; return name.startsWith("min") ? is >= ratio : is <= ratio; }
    const is = name.endsWith("width") ? screen.width : screen.height, want = sum(value!, screen, REM)?.px ?? 0;
    return name.startsWith("min") ? is >= want : name.startsWith("max") ? is <= want : is === want;
  });
  const meets = (at: string) => { let is = asked.get(at); if (is === undefined) asked.set(at, (is = at.split(",").some(one))); return is; };
  const keys = (part: Part): string[] => part.classes ? [`.${part.classes[0]}`] : part.tag ? [part.tag] : part.is ? part.is[0]!.flatMap((parts) => keys(parts.at(-1)!)) : ["*"];
  rules.forEach((rule, n) => {
    if (rule.at && !meets(rule.at)) return;
    order.set(rule, n);
    for (const key of new Set(keys(rule.parts.at(-1)!))) (by.get(key) ?? by.set(key, []).get(key)!).push(rule);
  });
  const attrs = new Set<string>(["aria-pressed", "aria-checked", "aria-current"]);
  const needs = (parts: Part[]) => { for (const { attrs: its = [], is = [], not = [] } of parts) { for (const [name] of its) attrs.add(name); for (const among of [...is, not]) among.forEach(needs); } };
  const askers = new Map<string, Set<string>>(), wanted = new Set<string>();
  const asking = (parts: Part[], outer?: Part) => { for (const part of parts) { for (const key of !part.has ? [] : part.id ? [`#${part.id}`] : part.state?.includes("root") ? ["html"] : keys(part.classes || part.tag || !outer ? part : outer)) for (const name of part.has!.flat()) (askers.get(key) ?? askers.set(key, new Set()).get(key)!).add(name); for (const among of [...(part.is ?? []), part.not ?? []]) among.forEach((all) => asking(all, part)); } };
  for (const { parts } of rules) (needs(parts), asking(parts));
  for (const parts of Object.values(asks)) (needs(parts), (parts.at(-1)!.state ? parts.at(-1)!.state!.map((name) => `:${name}`) : keys(parts.at(-1)!)).forEach((key) => wanted.add(key)));
  for (const { parts, says } of rules) if (says.some(([name, value]) => /^(animation|transition)$/.test(name) && value !== "none")) for (const key of keys(parts.at(-1)!)) moving.add(key);
  for (const { parts, says, at } of rules) if ((!at || meets(at)) && says.some(([name, value]) => name === "order" || (name === "position" && /absolute|fixed/.test(value)) || (name === "grid-column" && value.includes("-1")))) for (const key of keys(parts.at(-1)!)) placed.add(key);
  for (const { parts, says } of rules) if (says.some(([name, value]) => name === "display" && /^(block|flex|grid)$/.test(value))) for (const key of keys(parts.at(-1)!)) apart.add(key);
  for (const { parts, says } of rules) if (says.some(([name, value]) => name === "position" && /sticky|fixed/.test(value))) for (const key of keys(parts.at(-1)!)) lifted.add(key);
  for (const { parts, says } of rules) if (says.some(([name, value]) => name === "counter-increment" && value !== "none")) for (const key of keys(parts.at(-1)!)) beside.add(key); // which one it is, they say themselves
  for (const { parts } of rules) parts.forEach((part, i) => {
    if (!part.after && !part.state?.some((name) => BESIDE.test(name))) return;
    if (part.up === ">" && i) for (const key of keys(parts[i - 1]!)) lined.add(key);
    else for (const key of keys(part)) beside.add(key);
  });
  const find = (tag: string, classes: string[]) => {
    const key = `${tag} ${classes.join(" ")}`;
    let its = known.get(key);
    if (!its) known.set(key, (its = [...new Set(["*", tag, ...classes.map((name) => `.${name}`)].flatMap((one) => by.get(one) ?? []))].sort((a, b) => a.weight - b.weight || order.get(a)! - order.get(b)!)));
    return its;
  };
  return { screen, find, frames, moving, lifted, placed, apart, beside, lined, attrs, asks, askers, wanted, meets };
}

const BLOCK_ENDS = new Set(["button", "a", "span", "b", "strong", "small", "em", "i", "label", "img", "svg", "input", "output", "code", "time"]);
/** The look of one element in `up`. `style`: what the element itself says, which counts before every rule. */
export function nodeOf(up: Node | null, world: World, tag: string, named = "", attrs: Attrs = NONE, style?: Record<string, unknown>): Node {
  const key = `${tag}|${named}|${attrs === NONE ? "" : JSON.stringify(attrs)}|${style ? JSON.stringify(style) : ""}`, known = up?.kids.get(key);
  if (known) return known;
  const classes = named.split(/\s+/).filter(Boolean), node = { tag, id: attrs.id, classes, attrs, up, kids: new Map<string, Node>(), world } as unknown as Node;
  const from = up?.env ?? { size: REM, vars: {}, text: {}, line: 1.35 };
  const its = world.find(tag, classes).filter((rule) => (rule.within === undefined || (from.holder ?? world.screen.width) <= rule.within) && meets(node, rule.parts)), own = style ? Object.entries(style).filter(([, value]) => value !== undefined && value !== null).map(([name, value]): [string, string] => [name.startsWith("--") ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), typeof value === "number" && !name.startsWith("--") && !/^(opacity|zIndex|flex|fontWeight|lineHeight|order|scale)/.test(name) ? `${value}px` : String(value)]) : [];
  const worn = (says: [string, string][][], pseudo?: Pseudo, parent = up): { env: Env; look: Look } => {
    // Its names first, as every other word may use them; then the size of its letters, as "em" is a part of it.
    const base = pseudo ? node.env : from, vars = { ...base.vars };
    const names = new Map<string, string>();
    for (const all of says) for (const [name, value] of all) if (name.startsWith("--")) names.set(name, value);
    const named = names.size > 0, raw = { ...vars, ...Object.fromEntries(names) };
    for (const [name, value] of names) { const is = told(value, { ...raw, [name]: base.vars[name] ?? "" }); if (is !== null) vars[name] = is; }
    const reading = new Reading({ holder: base.holder, size: base.size, vars: named ? vars : base.vars, text: base.text, line: base.line }, world, parent);
    for (const all of says) for (const [name, value] of all) if (name === "font-size" || name === "font") reading.say(name, value);
    const size = reading.look.text.fontSize ?? base.size;
    Object.assign(reading.env, { size });
    for (const all of says) for (const [name, value] of all) if (name !== "font-size") reading.say(name, value);
    reading.look.text.fontSize = size;
    return done(reading, node, base, pseudo);
  };
  const of = (pseudo?: Pseudo) => its.filter((rule) => rule.pseudo === pseudo).map((rule) => rule.says);
  Object.assign(node, worn([...of(), own]));
  node.box = { node, inWords: false };
  for (const pseudo of ["before", "after"] as const) {
    const says = of(pseudo);
    if (says.some((all) => all.some(([name, value]) => name === "content" && value !== "none"))) { const { look } = worn(says, pseudo, node); if (!look.hidden) node.look[pseudo] = look; }
  }
  if (/^(input|textarea)$/.test(tag)) { const { text, box } = worn(of("placeholder"), "placeholder", node).look; node.look.hint = faint(text.color, box.opacity ?? 1); }
  up?.kids.set(key, node);
  return node;
}
/** A colour that lets so much through: "#fff" and .85 are "#ffffffd9". */
const faint = (colour: string, much: number) => { const [, hex] = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour) ?? []; return hex && much < 1 ? `#${hex.length === 3 ? hex.replace(/./g, "$&$&") : hex}${Math.round(much * 255).toString(16).padStart(2, "0")}` : colour; };

/** Whether it is moved with what is in a window or in a part of the page, and not with the page. */
const inWindow = (node: Node): boolean => { for (let one = node.up; one; one = one.up) if (one.tag === "dialog" || one.look.scroll === "y") return true; return false; };
/** What was read, put together: how its children lie, and what its letters are. */
function done(reading: Reading, node: Node, base: Env, pseudo?: string): { env: Env; look: Look } {
  const { look, its, display, env } = reading, { box, text } = look;
  // A button of no other kind holds its words in its middle.
  const plain = node.tag === "button" && !pseudo && !/flex|grid|contents/.test(display);
  if (plain) (its["align-items"] ??= "center"), (its["justify-content"] ??= "center"), (look.words = true);
  if (/^(block|flex|grid)$/.test(display)) look.apart = true;
  const mode: Mode = plain || /flex/.test(display) ? "flex" : /grid/.test(display) ? "grid" : display === "contents" ? "contents" : "block";
  look.mode = mode;
  if (mode === "flex") {
    const row = !/^column/.test(reading.direction ?? "row");
    look.row = row;
    Object.assign(box, { flexDirection: reading.direction ?? "row", ...(reading.wrap && reading.wrap !== "nowrap" && { flexWrap: reading.wrap, alignContent: "stretch" }), ...(its["align-items"] && { alignItems: its["align-items"] }), ...(its["justify-content"] && { justifyContent: its["justify-content"] }), ...(its["align-content"] && { alignContent: its["align-content"] }) });
    if (row && its.clips && box.overflow) box.overflow = "scroll"; // cut off at the edge, but as wide as it is: a phone else makes it as narrow as the row
  } else if (mode === "grid") {
    const tracks = reading.tracks ? tracksOf(reading.tracks, reading) : [];
    if (reading.lines && words(reading.lines).every((one) => /^(minmax\(0, ?)?1fr\)?$/.test(one))) look.shares = true;
    else if (reading.lines && !reading.lines.includes('"') && tracks.length < 2) look.rows = rowsOf(reading.lines, reading);
    if (/^column/.test(reading.flow ?? "") && tracks.length < 2) {
      look.row = true;
      if (/fr\)?$/.test(reading.wide ?? "")) look.spreads = "even";
      else if ((its["justify-content"] ?? "stretch") === "stretch") look.spreads = "rest";
      Object.assign(box, { flexDirection: "row", alignItems: its["align-items"] ?? "stretch", ...(its["justify-content"] && { justifyContent: its["justify-content"] }) });
    } else {
      // Columns as wide as what is in them share what room is left, unless another takes it.
      const shares = tracks.every((one) => !one.flex) && (its["justify-content"] ?? "stretch") === "stretch";
      if (tracks.length > 1) look.columns = shares ? tracks.map((one) => (one.width === undefined ? { grow: true } : one)) : tracks;
      if (tracks.length > 1 && !shares && its["justify-content"] !== "stretch") look.stand = its["justify-content"];
      look.across = its["justify-items"];
      if (tracks.length > 1) delete look.rows;
      // One under the other: across is what CSS calls "justify", down is "align".
      Object.assign(box, { flexDirection: "column", ...(tracks.length < 2 && its["justify-items"] && { alignItems: its["justify-items"] }), ...(its["align-content"] && { justifyContent: its["align-content"] }), ...(tracks.length < 2 && its["align-items"] === "center" && !its["align-content"] && { justifyContent: "center" }) });
      if (tracks.length < 2 && !tracks[0]?.flex /* a column that takes all the room leaves nothing to share out */ && its["justify-content"] && its["justify-content"] !== "stretch" && !its["justify-items"]) box.alignItems = its["justify-content"];
      if (tracks.length > 1) box.gridAlign = its["align-items"] ?? "stretch";
    }
  }
  // How it lies in what it is in.
  let around = pseudo ? null : node.up;
  while (around?.look.mode === "contents") around = around.up;
  const parent = around?.look, inRow = parent?.row, self = its["align-self"], across = its["justify-self"];
  if (parent?.mode === "grid") { delete box.flexGrow; delete box.flexShrink; delete box.flexBasis; } // a grid's children know nothing of "flex"
  if (parent && box.position !== "absolute") {
    if (inRow || parent.mode === "flex") { if (self) box.alignSelf = self; if (parent.spreads) Object.assign(box, { flexGrow: 1, ...(parent.spreads === "even" && { flexBasis: 0, minWidth: 0 }) }); }
    else if (parent.mode === "grid" && !parent.columns) { if (across) box.alignSelf = across; if (parent.shares && box.height === undefined) Object.assign(box, { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: box.minHeight ?? 0 }); }
    else if (parent.columns) { if (across) box.alignSelf = across; if ((self ?? parent.box.gridAlign) === "stretch" && box.height === undefined) box.flexGrow = 1; }
    if (inRow && box.flexShrink === undefined && box.width === undefined) box.flexShrink = 1; // as in CSS, where words in a line give way
    if (parent.words && /^(flex|grid)$/.test(display) && box.width === undefined && box.flexGrow === undefined) box.flexGrow = 1; // no words: it takes all the room, as in any other box
    if (parent.mode === "block" && !box.alignSelf && (/^inline/.test(display) || (BLOCK_ENDS.has(node.tag) && !/^(block|flex|grid)$/.test(display) && box.width === undefined))) box.alignSelf = { center: "center", right: "flex-end" }[base.text.textAlign as string] ?? "flex-start";
    // Of a row that is only as wide as what is in it, a share of the room is a share of nothing.
    if (parent.row && box.flexBasis === 0 && parent.box.width === undefined && parent.box.minWidth === undefined && /^(flex-start|center|flex-end)$/.test(parent.box.alignSelf ?? "")) box.flexBasis = "auto";
    if (look.row && !inRow && box.width === undefined && /^(flex-start|center|flex-end)$/.test(box.alignSelf ?? "")) box.maxWidth ??= "100%"; // as wide as what is in it, but no wider than there is room
    const row = parent.rows?.[Number(node.attrs[":row"] ?? NaN)];
    if (row && box.height === "100%") delete box.height; // all of its row, and not of the grid
    if (row) Object.assign(box, box.height === undefined ? inRowOf(row) : {});
    if (its.shrinks && !box.alignSelf && !inRow) box.alignSelf = parent.mode === "block" ? "flex-start" : undefined;
  }
  const transform = reading.transform();
  if (transform) box.transform = transform;
  coloured(box, text.color ?? base.text.color), coloured(look.paint, text.color ?? base.text.color);
  Object.assign(box, moving(reading));
  // A phone counts the least height as where growing begins, a browser only as its floor: the floor of what has its share of the room is left out, as it is for the smallest screens.
  const least = parent?.row ? "minWidth" : "minHeight";
  if (box.flexBasis === 0 && box.flexGrow > 0 && box[least] < node.world.screen.height / 3) box[least] = 0;
  box.position ??= "static";
  // Whether its height is known before what is in it. The phone works out only once where the growing of a part begins, and keeps it when the part around it gets a height later (":has(.turn)"); said as a height, it is read each time.
  const shared = Boolean(around?.look.firm && !parent?.row && box.flexBasis === 0 && box.flexGrow > 0);
  if (typeof box.height === "number" || shared) look.firm = true;
  if (its.part && !shared && !around?.look.firm && parent && !parent.row && box.flexBasis === 0) box.flexBasis = "auto";
  if (shared && box.height === undefined) Object.assign(box, { height: 0, flexBasis: "auto" });
  if (its.as) (look as Look & { as?: string }).as = its.as;
  const line = its.line === undefined || its.line === "inherit" ? base.line : /^[\d.]+$/.test(its.line) ? Number(its.line) : (reading.px(its.line) as number | undefined) !== undefined ? `${reading.px(its.line)}` : base.line;
  text.lineHeight = Math.round((typeof line === "number" ? line * text.fontSize : Number(line)) * 10) / 10;
  const handed = { ...base.text };
  for (const name of HANDED) if (text[name] !== undefined) handed[name] = text[name];
  if (its.sticks && typeof box.bottom === "number" && !inWindow(node)) { look.sticks = box.bottom; if (typeof box.top === "number") look.sticksUp = box.top; }
  if (its.sticks) delete box.bottom, delete box.top;
  const { textWrap, whiteSpace, ...letters } = { ...handed, ...text }, { dots } = node.world.screen;
  if (whiteSpace === "nowrap") look.lines ??= 1;
  if (textWrap === "balance") look.even = true;
  if (dots) for (const name of ["fontSize", "lineHeight"]) letters[name] = Math.round(letters[name] * dots) / dots - 0.001;
  look.text = letters;
  const holder = !its.holds ? env.holder : typeof box.width === "number" ? Math.min(box.width, Number(box.maxWidth) || Infinity) : (Number(node.attrs[":wide"]) || node.world.screen.width) - (node.attrs[":wide"] ? (Number(box.paddingLeft) || 0) + (Number(box.paddingRight) || 0) : 0);
  if (its.holds && typeof box.width !== "number") look.holds = true;
  return { env: { ...env, holder, text: handed, line }, look };
}

/** "auto minmax(88px, 1fr) 40%": a grid's rows. */
const rowsOf = (value: string, reading: Reading): Row[] => words(value).map((one): Row => {
  const [, least = "0", most = one] = /^minmax\((.*),\s*([^,]+)\)$/.exec(one) ?? [], [, fr] = /^([\d.]+)fr$/.exec(most) ?? [], [, fit] = /^fit-content\((.*)\)$/.exec(one) ?? [], floor = reading.px(least);
  if (fr) return { flex: Number(fr), least: typeof floor === "number" ? floor : 0 };
  const size = /content|auto/.test(most) ? undefined : reading.px(most);
  return size !== undefined ? { size } : { gives: one !== "auto", ...(fit && { most: String(reading.px(fit)) }) };
});
/** What a child of such a grid is in its row. */
export const inRowOf = (row: Row) => ("flex" in row ? { flexGrow: row.flex, flexShrink: 1, flexBasis: 0, minHeight: row.least } : "size" in row ? { height: row.size } : { flexShrink: row.gives ? 1 : 0, ...(row.most && { maxHeight: row.most }) });
/** "minmax(0, 1fr) auto", "repeat(3, 1fr)": a grid's columns. */
function tracksOf(value: string, reading: Reading): NonNullable<Look["columns"]> {
  return words(value).flatMap((one): NonNullable<Look["columns"]> => {
    const [, count, what] = /^repeat\(\s*([\w-]+)\s*,\s*(.*)\)$/.exec(one) ?? [];
    if (count) {
      const each = tracksOf(what!, reading);
      if (/^\d+$/.test(count)) return Array.from({ length: Number(count) }, () => each).flat();
      // As many as there is room for, each at least so wide.
      const least = sum(/minmax\((.*),/.exec(what!)?.[1]?.replace(/min\(100%,\s*([^)]+)\)/, "$1") ?? "", reading.world.screen, reading.env.size)?.px || 160, gap = Number(reading.look.box.columnGap) || 0;
      return Array.from({ length: Math.max(1, Math.floor((reading.world.screen.width - 32 + gap) / (least + gap))) }, () => ({ flex: 1 }));
    }
    const most = /^minmax\([^,]+,\s*(.*)\)$/.exec(one)?.[1] ?? one, [, fr] = /^([\d.]+)fr$/.exec(most) ?? [];
    if (fr) return [{ flex: Number(fr) }];
    const px = reading.px(most);
    return [typeof px === "number" ? { width: px } : {}];
  });
}

/** What app/elements.tsx gives to the phone for a movement that code began. */
export type Play = Style;
interface Begun { frames: Record<string, unknown>[]; how: { duration: number; easing?: string; fill?: string }; wait: number; paused: boolean }
/** The same as `animate()` in a browser: frames as code writes them, as the phone's own movement. */
export function playOf({ frames, how: { duration, easing = "linear", fill = "none" }, wait, paused }: Begun, { env, world, up }: Pick<Node, "env" | "world" | "up">): Play {
  const all: Record<string, Style> = {};
  frames.forEach((frame, i) => {
    const reading = new Reading(env, world, up), at = typeof frame.offset === "number" ? frame.offset : i / Math.max(1, frames.length - 1);
    for (const [name, value] of Object.entries(frame)) if (name !== "offset" && name !== "easing") reading.say(name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), String(value));
    const transform = reading.transform();
    all[`${Math.round(at * 1000) / 10}%`] = { ...reading.look.box, ...(transform && { transform }) };
  });
  return { frames: all, ms: duration, wait, ease: easing, fill: fill === "none" ? "backwards" : fill, paused };
}
