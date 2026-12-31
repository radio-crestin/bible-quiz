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
