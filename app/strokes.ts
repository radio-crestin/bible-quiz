export type Stroke = { at: number; how: "light" | "medium" | "heavy" };
const ROW = 55; // from one stroke to the next that feel like one long one

/**
 * What an iPhone gives for so many ms of trembling on, off, on and so forth, as a browser takes them: it has strokes of some strengths, but none of a length. So the longer one is, the stronger, and a long one is several close together.
 * React Native's own way leaves out every length, and a single long tremble whole.
 */
export function strokesOf(ms: readonly number[]): Stroke[] {
  const all: Stroke[] = [];
  ms.reduce((at, one, i) => {
    for (let into = 0; i % 2 === 0 && (into === 0 || one - into > ROW / 2); into += ROW) all.push({ at: at + into, how: one < 30 ? "light" : one < 60 ? "medium" : "heavy" });
    return at + one;
  }, 0);
  return all;
}
