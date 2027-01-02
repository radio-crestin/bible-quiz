/** What the website writes as finished HTML (the questions of a quiz, the names of all quizzes), as elements: the same few tags that src/shared/listed.ts writes, no more. */
import { jsx } from "./jsx/jsx-runtime";

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const plain = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, n, hex, name) => (n ? String.fromCodePoint(Number(n)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : NAMED[name] ?? all));
const ALONE = /^(br|img|hr|input)$/;
const known = new Map<string, unknown[]>();

export function htmlOf(html: string): unknown[] {
  const done = known.get(html);
  if (done) return done;
  const top: unknown[] = [], open: { tag: string; props: Record<string, unknown>; kids: unknown[] }[] = [], into = () => open.at(-1)?.kids ?? top;
  const close = () => { const { tag, props, kids } = open.pop()!; into().push(jsx(tag, { ...props, children: kids.length === 1 ? kids[0] : kids }, String(into().length))); };
  for (const [, out, tag, attrs, text] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
    if (text !== undefined) { const said = plain(text.replace(/\s+/g, " ")); if (said) into().push(said); continue; }
    if (out) { if (open.some((one) => one.tag === tag)) { while (open.at(-1)!.tag !== tag) close(); close(); } continue; }
    const props = Object.fromEntries([...attrs!.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, value === undefined ? true : plain(value)]));
    open.push({ tag: tag!, props, kids: [] });
    if (ALONE.test(tag!)) close();
  }
  while (open.length) close();
  known.set(html, top);
  return top;
}
