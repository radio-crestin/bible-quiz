/**
 * Reads the website's own style sheets while the app is built, into what app/look.ts takes from them: so one style sheet dresses both, and what is changed in it is changed in both.
 * What a phone's own views have no word for (what a mouse does, what comes after another element, the big screen) is left out here; app/phone.css says it for the app where it matters.
 */

/** One part of a selector: "button.btn:not(.small)". `up`: what lies between it and the part before it, any depth or a direct child. */
export interface Part { tag?: string; id?: string; classes?: string[]; attrs?: [name: string, how: "" | "=" | "$=" | "^=" | "*=", value: string][]; is?: Part[][][]; not?: Part[][]; state?: string[]; /** What stands right before it: "li + li". */ after?: Part[]; /** What is to be in it, by the names in Sheet.asks: one of each. */ has?: string[][]; up?: ">" | " " }
/** `at`: the conditions of the screen. `weight`: which of two rules counts. `last`: the element it is about is the last part. */
/** What is before what is in an element, after it, or in a field where nothing is written yet. */
export type Pseudo = "before" | "after" | "placeholder";
export interface Rule { at?: string; /** It holds only where the box that measures what is in it ("container-type") is at most so many points wide. */ within?: number; parts: Part[]; pseudo?: Pseudo; weight: number; says: [name: string, value: string][] }
export interface Sheet { rules: Rule[]; /** What rules ask of what is in an element: ":has(> .btn)". A first part with `up` is right in it. */ asks: Record<string, Part[]>; frames: Record<string, [at: number, says: [string, string][]][]> }

const PSEUDO = /::(before|after|placeholder)$/;
/** No finger does these, or they are of another page, or of the site where versions are tried, which the app never opens. */
const NOT_HERE = /:hover|::(?!before|after)|:focus|:-webkit|:has\(\+|~(?!=)|\.(?:wall|scene|desk)(?![\w-])|\.big-|:target|:placeholder|:nth-child\([^)]*[^\d)]|:nth-(?!child)|:only|:popover|\[data-trial\]/;
/** What an element asks of its place among those beside it. */
export const BESIDE = /^(first-child|last-child|nth-child\(\d+\))$/;

/** Splits at a sign that stands outside brackets and quotes. */
export function split(text: string, at: RegExp): string[] {
  const parts: string[] = [];
  let deep = 0, quote = "", from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) c === quote && (quote = "");
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") deep++;
    else if (c === ")" || c === "]") deep--;
    else if (!deep && at.test(c)) (parts.push(text.slice(from, i)), (from = i + 1));
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** The end of the block that opens at `from`. */
function closes(text: string, from: number): number {
  let deep = 0, quote = "";
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if (quote) c === quote && (quote = "");
    else if (c === '"' || c === "'") quote = c;
    else if (c === "{") deep++;
    else if (c === "}" && --deep === 0) return i;
  }
  throw new Error(`A block has no end: ${text.slice(from, from + 80)}`);
}

const saysOf = (block: string) => split(block, /;/).map((one): [string, string] => { const at = one.indexOf(":"); return [one.slice(0, at).trim(), one.slice(at + 1).trim()]; }).filter(([name, value]) => name && value);
/** What a rule says, and what of it counts before all others. */
const LOUD = /\s*!important$/, IMPORTANT = 1_000_000;
const byWeight = (says: [string, string][]): [number, [string, string][]][] => [[0, says.filter(([, value]) => !LOUD.test(value))], [IMPORTANT, says.filter(([, value]) => LOUD.test(value)).map(([name, value]): [string, string] => [name, value.replace(LOUD, "")])]];

function partOf(text: string): Part {
  const part: Part = {};
  let rest = text;
  const take = (like: RegExp) => { const found = like.exec(rest); if (found) rest = rest.slice(found[0].length); return found; };
  const inner = () => { let deep = 1, i = 0; while (deep) { const c = rest[i++]; if (c === "(") deep++; else if (c === ")") deep--; } const said = rest.slice(0, i - 1); rest = rest.slice(i); return said; };
  while (rest) {
    let found;
    if ((found = take(/^\*/))) continue;
    if ((found = take(/^[a-z][\w-]*/i))) part.tag = found[0].toLowerCase();
    else if ((found = take(/^\.([\w-]+)/))) (part.classes ??= []).push(found[1]!);
    else if ((found = take(/^#([\w-]+)/))) part.id = found[1]!;
    else if ((found = take(/^\[([\w-]+)(?:([$^*]?=)"?([^"\]]*)"?)?\]/))) (part.attrs ??= []).push([found[1]!, (found[2] ?? "") as "", found[3] ?? ""]);
    else if ((found = take(/^:(is|where)\(/))) (part.is ??= []).push(split(inner(), /,/).map(partsOf));
    else if ((found = take(/^:not\(/))) (part.not ??= []).push(...split(inner(), /,/).map(partsOf));
    else if ((found = take(/^:has\(/))) (part.has ??= []).push(split(inner(), /,/));
    else if ((found = take(/^:(active|disabled|empty|root|checked|first-child|last-child|nth-child\(\d+\))/))) (part.state ??= []).push(found[1]!);
    else throw new Error(`A selector that the app can't read: ${text}`);
  }
  return part;
}

export function partsOf(selector: string): Part[] {
  const parts: Part[] = [];
  let up: Part["up"], after: Part | undefined;
  for (const word of split(selector.replace(/\s*([>+])\s*(?![^(]*\))/g, " $1 "), /\s/)) {
    if (word === ">") { up = ">"; continue; }
    if (word === "+") { after = parts.pop(); continue; }
    if (after) parts.push({ ...partOf(word), after: [{ ...after, up: undefined }], ...(after.up && { up: after.up }) });
    else parts.push({ ...partOf(word), ...((parts.length || up) && { up: up ?? " " }) });
    after = undefined;
    up = undefined;
  }
  return parts;
}

/** As a browser counts: a name, then classes and all like them, then tags. */
function weigh(parts: Part[]): number {
  let sum = 0;
  for (const { tag, id, classes = [], attrs = [], state = [], is = [], not = [], has = [], after } of parts) {
    sum += (id ? 10_000 : 0) + (classes.length + attrs.length + state.length) * 100 + (tag ? 1 : 0);
    for (const among of [...is, not, ...(after ? [[after]] : []), ...has.map((names) => names.map(partsOf))]) if (among.length) sum += Math.max(...among.map(weigh));
  }
  return sum;
}

/** A selector without what is said in it of other pages too: ":is(body.page, body.desk) .card". */
const ofHere = (selector: string) => selector.replace(/:(is|not|where)\(([^()]*)\)/g, (all, how, list) => { const left = split(list, /,/).filter((one) => !NOT_HERE.test(one)); return left.length ? `:${how}(${left.join(", ")})` : how === "not" ? "" : all; });
/** What a browser does by itself, before any style sheet says something. */
const USUAL = "a { text-decoration: underline; } b, strong { font-weight: bolder; } small { font-size: .8333em; } dialog { max-width: calc(100vw - 6px - 2em); }";
export const usual = (): Sheet => { const sheet = read(USUAL, { rules: [], asks: {}, frames: {} }); for (const rule of sheet.rules) rule.weight = -1; return sheet; };

export function read(css: string, sheet: Sheet, at?: string, within?: number): Sheet {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (let i = 0; i < text.length; ) {
    const open = text.indexOf("{", i);
    if (open < 0) break;
    const close = closes(text, open), head = text.slice(i, open).trim(), block = text.slice(open + 1, close);
    i = close + 1;
    if (head.startsWith("@media")) {
      const when = head.slice("@media".length).trim();
      if (!/hover|print|forced-colors|pointer: fine|reduced-motion/.test(when)) read(block, sheet, at ? `${at} and ${when}` : when, within);
    } else if (head.startsWith("@container")) {
      const most = /^@container\s*\(max-width:\s*([\d.]+)px\)$/.exec(head)?.[1];
      if (!most) throw new Error(`A question about a box that the app can't read: ${head}`);
      read(block, sheet, at, Number(most));
    } else if (head.startsWith("@keyframes")) {
      const name = head.slice("@keyframes".length).trim();
      sheet.frames[name] = [];
      for (let j = 0; j < block.length; ) {
        const from = block.indexOf("{", j);
        if (from < 0) break;
        const to = closes(block, from);
        for (const when of split(block.slice(j, from), /,/)) sheet.frames[name]!.push([when === "from" ? 0 : when === "to" ? 1 : parseFloat(when) / 100, saysOf(block.slice(from + 1, to))]);
        j = to + 1;
      }
    } else if (!head.startsWith("@")) {
      const says = saysOf(block);
      if (says.length) for (const selector of split(head, /,/)) {
        const pseudo = PSEUDO.exec(selector)?.[1] as Rule["pseudo"], bare = ofHere(selector.replace(PSEUDO, "")) || "*";
        if (NOT_HERE.test(bare)) continue;
        const parts = partsOf(bare);
        const ask = (all: Part[]) => { for (const { has = [], is = [], not = [] } of all) { for (const name of has.flat()) sheet.asks[name] ??= partsOf(name); for (const among of [...is, not]) among.forEach(ask); } };
        ask(parts);
        for (const [more, its] of byWeight(says)) if (its.length) sheet.rules.push({ ...(at && { at }), ...(within && { within }), parts, ...(pseudo && { pseudo }), weight: weigh(parts) + more, says: its });
      }
    }
  }
  return sheet;
}
