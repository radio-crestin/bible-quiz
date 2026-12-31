import type { RefObject } from "preact";
import { useLayoutEffect } from "preact/hooks";
import type { Handle } from "../../app/handle";
import { linesOf } from "../../app/measure";
import { largest } from "./fit";

const LEAST = 16; // no letters of a question or an answer are smaller
/**
 * As letters.ts, for the app: the question and its answers take the largest letters that fit in their places. The phone is asked only how large the places are: how wide each letter is stands in a table
 * (app/measure.ts), so the lines are counted before anything is drawn, and nothing jumps.
 */
export function useLetters(scene: RefObject<HTMLElement | null>, again: unknown[]) {
  useLayoutEffect(() => {
    const box = scene.current as unknown as Handle | null;
    if (!box) return;
    const around = (one: Handle, a: string, b: string) => { const its = one.node!.look.box; return (Number(its[a]) || 0) + (Number(its[b]) || 0); };
    const size = (one: Handle) => Number(one.node!.look.text.fontSize), said = (one: Handle): string => one.does.words?.() ?? "";
    /** With which part of the usual size all of them fit, each in a room so wide and high. */
    const part = (texts: Handle[], usual: number, wide: number, high: number) => {
      const line = Number(texts[0]!.node!.look.text.lineHeight) / size(texts[0]!), words = texts.map(said);
      let of = 1;
      return largest((next) => (of = next), () => words.every((one) => linesOf(one, usual * of, wide) * usual * of * line <= high), Math.min(1, LEAST / usual));
    };
    const put = (text: Handle, px: number) => { text.style.fontSize = `${Math.round(px * 10) / 10}px`; };
    const place = box.querySelector(".tiles"), tiles = box.querySelectorAll(".tile");
    if (place && tiles.length) {
      const across = place.matches(".stacked") ? 1 : 2, down = Math.ceil(tiles.length / across), gap = Number(place.node!.look.box.rowGap) || 0, usual = size(tiles[0]!), texts = tiles.map((tile) => tile.querySelector(".tile-text")!);
      const px = usual * part(texts, usual, (place.offsetWidth - gap * (across - 1)) / across - around(tiles[0]!, "paddingLeft", "paddingRight"), (place.offsetHeight - gap * (down - 1)) / down - around(tiles[0]!, "paddingTop", "paddingBottom"));
      for (const text of texts) put(text, px);
    }
    const sheet = box.querySelector(".sheet"), asks = sheet?.querySelector("h1");
    if (sheet && asks) { const usual = size(sheet); put(asks, usual * part([asks], usual, sheet.offsetWidth - around(sheet, "paddingLeft", "paddingRight"), sheet.offsetHeight - around(sheet, "paddingTop", "paddingBottom"))); }
  }, again);
}
