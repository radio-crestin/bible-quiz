import type { RefObject } from "preact";
import { useLayoutEffect } from "preact/hooks";
import { largest, shares } from "./fit";

/** The letters of a question and its answers are never smaller, in pixels: a phone held sideways is so low that a line more is worth a little. */
const least = () => (matchMedia("(max-height: 400px)").matches ? 14 : 16);

/** The scene's places have the heights that the screen gives them, whatever stands there, so nothing moves. The question, its answers and the verdict each take the largest letters that fit. A question or an answer that has no room even with the smallest ones scrolls in its own place. */
export function useLetters(scene: RefObject<HTMLElement | null>, again: unknown[]) {
  useLayoutEffect(() => {
    const box = scene.current!;
    const inside = (e: Element) => { const { paddingTop, paddingBottom } = getComputedStyle(e); return e.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom); };
    /** As it is before it is measured: its place may be as high as it is. */
    const free = (text: HTMLElement) => { text.classList.remove("scrolls"); Object.assign(text.style, { fontSize: "", maxHeight: "", overflowWrap: "" }); };
    const within = (text: HTMLElement, room: number) => { if (text.offsetHeight > room + 1) { text.style.maxHeight = `${room}px`; text.classList.add("scrolls"); } };
    const words = (text: HTMLElement, place: HTMLElement, smallest?: number) => {
      free(text);
      const usual = parseFloat(getComputedStyle(place).fontSize), room = inside(place), whole = () => text.scrollWidth <= text.clientWidth;
      const large = largest((part) => (text.style.fontSize = `${usual * part}px`), () => text.offsetHeight <= room && whole(), smallest && Math.min(1, smallest / usual)) * usual;
      if (!whole()) text.style.overflowWrap = "anywhere"; // a word longer than its place is the only one that is cut
      if (smallest) within(text, room);
      return large;
    };
    /** Long ones share the height: the same letters for all, the largest with which they fit together, and each row as high as its own lines ask for. Where there is not enough even so, the short ones have what they need, and the long ones the same height each. */
    const rows = (place: HTMLElement, tiles: HTMLElement[]) => {
      const texts = tiles.map((tile) => tile.querySelector<HTMLElement>(".tile-text")!), usual = parseFloat(getComputedStyle(tiles[0]!).fontSize);
      const across = tiles.filter((tile) => tile.offsetTop === tiles[0]!.offsetTop).length, down = Math.ceil(tiles.length / across);
      const around = tiles[0]!.clientHeight - inside(tiles[0]!), room = place.clientHeight - (down - 1) * parseFloat(getComputedStyle(place).rowGap);
      const heights = () => Array.from({ length: down }, (_, n) => around + Math.max(...texts.slice(n * across, (n + 1) * across).map((text) => text.offsetHeight)));
      const spare = () => heights().reduce((left, height) => left - height, room), whole = () => texts.every((text) => text.scrollWidth <= text.clientWidth);
      texts.forEach(free);
      largest((part) => texts.forEach((text) => (text.style.fontSize = `${usual * part}px`)), () => spare() >= 0 && whole(), Math.min(1, least() / usual));
      if (!whole()) for (const text of texts) text.style.overflowWrap = "anywhere";
      const high = shares(heights(), room);
      place.style.gridTemplateRows = high.map((height) => `${height}px`).join(" ");
      texts.forEach((text, n) => within(text, high[Math.floor(n / across)]! - around));
    };
    const fit = () => {
      const read = [...box.querySelectorAll<HTMLElement>(".scrolls")].map((text) => [text, text.scrollTop] as const); // how far each was read
      const place = box.querySelector<HTMLElement>(".tiles"), tiles = [...box.querySelectorAll<HTMLElement>(".tile")];
      if (place) place.style.gridTemplateRows = "";
      if (tiles.length && place!.matches(".stacked")) rows(place!, tiles);
      else {
        const answers = tiles.map((tile) => { const text = tile.querySelector<HTMLElement>(".tile-text")!; return { text, large: words(text, tile, least()) }; });
        const longest = Math.min(...answers.map(({ large }) => large));
        for (const { text, large } of answers) text.style.fontSize = `${Math.min(large, longest * 1.4)}px`; // a short one is not much larger than the longest beside it
      }
      const note = box.querySelector<HTMLElement>(".turn-note"), line = note?.querySelector<HTMLElement>("p:not(.reported)");
      if (line) words(line, note!);
      // First of all in the middle: the question over it has the room that this leaves.
      const why = box.querySelector<HTMLElement>(".why-sheet");
      if (why) {
        why.style.fontSize = "";
        const usual = parseFloat(getComputedStyle(why).fontSize); // never under 16 px: a longer one is read by scrolling
        largest((part) => (why.style.fontSize = `${Math.max(16, usual * part)}px`), () => why.scrollHeight <= why.clientHeight);
      }
      const sheet = box.querySelector<HTMLElement>(".sheet"), says = box.querySelector<HTMLElement>(".says");
      if (sheet) { const asks = sheet.querySelector("h1")!; words(asks, asks.parentElement!, least()); }
      if (says) largest((part) => says.style.setProperty("--fit", `${part}`), () => { const all = [...says.children] as HTMLElement[]; return Math.max(...all.map((e) => e.offsetTop + e.offsetHeight)) - Math.min(...all.map((e) => e.offsetTop)) <= says.clientHeight; });
      for (const [text, at] of read) text.scrollTop = at;
    };
    fit();
    void document.fonts?.ready.then(fit);
    const turned = new ResizeObserver(fit);
    turned.observe(box);
    return () => turned.disconnect();
  }, again);
}
