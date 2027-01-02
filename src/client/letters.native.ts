import type { RefObject } from "preact";
import { useLayoutEffect } from "preact/hooks";
import type { Handle } from "../../app/handle";
import { linesOf } from "../../app/measure";
import { largest, shares } from "./fit";

const LEAST = 16; // no letters of a question or an answer are smaller, as long as they fit
/**
 * As letters.ts, for the app: the question, its answers and the verdict each take the largest letters that fit in their places. The phone is asked only how large the places are: how wide each letter is stands in a table
 * (app/measure.ts), so the lines are counted before anything is drawn, and nothing jumps.
 */
export function useLetters(scene: RefObject<HTMLElement | null>, again: unknown[]) {
  useLayoutEffect(() => {
    const box = scene.current as unknown as Handle | null;
    if (!box) return;
    const around = (one: Handle, a: string, b: string) => { const its = one.node!.look.box; return (Number(its[a]) || 0) + (Number(its[b]) || 0); };
    const size = (one: Handle) => Number(one.node!.look.text.fontSize), said = (one: Handle): string => one.does.words?.() ?? "";
    const high = (one: Handle) => Number(one.node!.look.text.lineHeight) / size(one);
    const wide = (place: Handle) => place.offsetWidth - around(place, "paddingLeft", "paddingRight"), room = (place: Handle) => place.offsetHeight - around(place, "paddingTop", "paddingBottom");
    /** The largest letters, from the usual ones down, with which so many words are no higher than the room. */
    const fits = (text: Handle, usual: number, across: number, down: number, least = LEAST) => {
      const words = said(text), line = high(text);
      let px = usual;
      largest((part) => (px = usual * part), () => linesOf(words, px, across) * px * line <= down + 1, Math.min(1, least / usual));
      return px;
    };
    const put = (text: Handle, px: number) => { text.style.fontSize = `${Math.round(px * 10) / 10}px`; };

    const usually = new Map<Handle, number>();
    const fit = () => {
      const place = box.querySelector(".tiles"), tiles = box.querySelectorAll(".tile"), texts = tiles.map((tile) => tile.querySelector(".tile-text")!);
      if (place && tiles.length) {
        const usual = size(tiles[0]!), across = wide(tiles[0]!);
        if (place.matches(".stacked")) {
          // Long ones share the height: the same letters for all, and each row as high as its own lines ask for.
          const one = tiles[0]!.offsetTop, beside = tiles.filter((tile) => Math.abs(tile.offsetTop - one) < 2).length, down = Math.ceil(tiles.length / beside), edges = around(tiles[0]!, "paddingTop", "paddingBottom");
          const all = place.offsetHeight - (down - 1) * (Number(place.node!.look.box.rowGap) || 0), line = high(texts[0]!), words = texts.map(said);
          let px = usual;
          const heights = () => Array.from({ length: down }, (_, n) => edges + Math.max(...words.slice(n * beside, (n + 1) * beside).map((each) => Math.min(20, linesOf(each, px, across)) * px * line)));
          largest((part) => (px = usual * part), () => heights().reduce((left, height) => left - height, all) >= 0, Math.min(1, LEAST / usual));
          const each = shares(heights(), all);
          tiles.forEach((tile, n) => { tile.style.height = `${each[Math.floor(n / beside)]}px`; put(texts[n]!, px); });
        } else {
          const sizes = texts.map((text, n) => fits(text, usual, across, room(tiles[n]!))), longest = Math.min(...sizes);
          texts.forEach((text, n) => put(text, Math.min(sizes[n]!, longest * 1.4))); // a short one is not much larger than the longest beside it
        }
      }
      const note = box.querySelector(".turn-note"), line = note?.querySelector("p:not(.reported)");
      if (note && line) put(line, fits(line, size(note), wide(note), room(note), 11));
      // First of all in the middle, as the question over it has the room that this leaves. Never under 16: a longer one is read by scrolling.
      const why = box.querySelector(".why-sheet");
      if (why) put(why, fits(why, usually.get(why) ?? (usually.set(why, size(why)), size(why)), wide(why), room(why)));
      const sheet = box.querySelector(".sheet"), asks = sheet?.querySelector("h1");
      if (sheet && asks) { const its = asks.up!; put(asks, fits(asks, size(sheet), wide(its), room(its))); }
      // The verdict, its points and the place under them are made smaller together.
      const says = box.querySelector(".says");
      if (says) {
        const all = says.children.map((one) => one.getBoundingClientRect()), takes = Math.max(...all.map(({ bottom }) => bottom)) - Math.min(...all.map(({ top }) => top)), now = Number(says.style["--fit"]) || 1;
        says.style.setProperty("--fit", `${Math.max(0.5, Math.min(1, Math.floor(((says.clientHeight * now) / Math.max(1, takes)) * 100) / 100))}`);
      }
    };
    // What is in the scene says how high its places are (":has(.graphed)"), and that is known only once it is drawn: so they are looked at again.
    const heights = () => [".tiles", ".turn-note", ".why-sheet", ".sheet", ".says"].map((name) => box.querySelector(name)?.offsetHeight ?? 0).join();
    let was = "";
    const look = () => { if (heights() !== was) (fit(), (was = heights())); };
    look();
    const frame = requestAnimationFrame(look), soon = setTimeout(look, 150);
    return () => (cancelAnimationFrame(frame), clearTimeout(soon));
  }, again);
}
