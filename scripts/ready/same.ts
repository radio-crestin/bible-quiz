/** Finds questions that may be the same one asked twice: the same answer (or none of the three right in both), and nearly the same words, in Romanian or in English. */
import type { Ready } from "./compose";

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const SMALL = { ro: "a al ai ale au ce cine cui care cat cati cate cata cum unde cand din de la in pe cu si sa se s i l o un una unui unei lui ei lor este era erau fost avea sunt spus zis scrie isi fi fiind dupa pentru prin ca nu mai cel cea cei cele", en: "the a an of to in on at by for from with and or is was were are be did do does his her their its he she it they that this what which who whom whose how when where why many much had have has" };
const small = { ro: new Set(SMALL.ro.split(" ")), en: new Set(SMALL.en.split(" ")) };
const words = (s: string, l: "ro" | "en") => new Set(fold(s).split(" ").filter((w) => w && !small[l].has(w)).map((w) => w.slice(0, 5)));
const answer = (q: Ready, l: "ro" | "en") => q.right.map((k) => fold(q[l]!.o[k]!)).sort().join("|");

/** Pairs of ids, "a b" with a before b. `alike`: how much of the words, the rare ones counting more, must be shared (0 to 1). */
export function lookAlikes(all: Ready[], alike = 0.85): string[] {
  return [...new Set([...inOne("ro", all, alike), ...inOne("en", all.filter((q) => q.en), alike)])].sort();
}

function inOne(l: "ro" | "en", all: Ready[], alike: number): string[] {
  const said = all.map((q) => words(q[l]!.q, l));
  const often = new Map<string, number>();
  for (const s of said) for (const w of s) often.set(w, (often.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log((all.length + 1) / often.get(w)!) ** 2;
  const size = said.map((s) => Math.sqrt([...s].reduce((n, w) => n + weight(w), 0)) || 1);
  const groups = new Map<string, number[]>();
  all.forEach((q, i) => { const a = answer(q, l); (groups.get(a) ?? groups.set(a, []).get(a)!).push(i); });
  const found: string[] = [];
  for (const group of groups.values())
    for (const [n, i] of group.entries())
      for (const j of group.slice(0, n)) {
        let shared = 0;
        for (const w of said[i]!) if (said[j]!.has(w)) shared += weight(w);
        if (shared / (size[i]! * size[j]!) >= alike || fold(all[i]![l]!.q) === fold(all[j]![l]!.q)) found.push([all[i]!.id, all[j]!.id].sort().join(" "));
      }
  return found;
}
