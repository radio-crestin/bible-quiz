/** How many lines some words take, without drawing them: each letter's width is known (scripts/make/fonts.py). For the letters of the questions and their answers, "Calm" at 700. */
const WIDTHS = require("./fonts/widths.json") as Record<string, number>;
const USUAL = 620; // a letter that the table doesn't know
const wideOf = (word: string) => { let all = 0; for (const letter of word) all += WIDTHS[letter] ?? USUAL; return all / 1000; };
const SPACE = (WIDTHS[" "] ?? 250) / 1000;

/** `size`: of the letters; `wide`: the room. More than there are if a single word has no room: smaller letters are then asked for. */
export function linesOf(text: string, size: number, wide: number): number {
  const room = (wide / size) * 0.985; // the phone rounds each letter's place
  let lines = 0;
  for (const part of text.split("\n")) {
    let used = -SPACE;
    lines++;
    for (const word of part.split(/[ \t]+/)) {
      const its = wideOf(word);
      if (its > room) return Infinity;
      if (used + SPACE + its > room) (lines++, (used = its));
      else used += SPACE + its;
    }
  }
  return lines;
}

/** The same words in as many lines, all about as long, as browsers break them for "text-wrap: balance"; null where they stand so already. `lines`: as the phone broke them, each with its width, by which the letters' widths are set right for any other font. */
export function evenly(lines: { text: string; width: number }[]): string | null {
  const all = lines.flatMap(({ text, width }) => {
    const its = text.trim().split(/\s+/).map((word) => [word, wideOf(word)] as const), by = width / (its.reduce((sum, [, wide]) => sum + wide + SPACE, -SPACE) || 1);
    return its.map(([word, wide]) => ({ word, wide: wide * by, space: SPACE * by }));
  });
  const broken = (room: number) => {
    const out: string[] = [];
    let used = 0;
    for (const { word, wide, space } of all) if (out.length && used + space + wide <= room) ((out[out.length - 1] += ` ${word}`), (used += space + wide)); else (out.push(word), (used = wide));
    return out;
  };
  if (lines.length < 2 || lines.length > 10 || lines.some(({ width }) => !width)) return null;
  const most = Math.max(...lines.map(({ width }) => width));
  let low = Math.max(...all.map(({ wide }) => wide)), high = most + 0.5;
  if (broken(high).length > lines.length) return null;
  while (high - low > 0.5) { const half = (low + high) / 2; if (broken(half).length > lines.length) low = half; else high = half; }
  const even = broken(high);
  return even.length !== lines.length || even.every((line, i) => line === lines[i]!.text.trim()) ? null : even.join("\n");
}
