import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { View } from "../shared/protocol";
import type { Live } from "./live";
import { PAID_MS, useTold } from "./phone";
import { useMyPlace } from "./place";
import { useCount, useFits } from "./ui";
import { num, streak, t, unit } from "./words";
import { fill } from "./words-look";

type Me = NonNullable<View["me"]>;

const ROW_MS = 2100; // how many right ones there are in a row, before the points
const DRAWN_MS = 50; // until what took its place is there: the points, to which the new ones fly
const GAINED_MS = 800; // the new points are counted under the verdict first
const FLY_MS = 650, COINS = 8, COIN_MS = 40; // each coin starts so much after the one before
const COUNT_MS = 550; // all of it is over before the leaderboard comes, BOARD_AFTER_MS before the next question

/**
 * The player's points, at the left of the top bar for the whole game, and with others (`game`) their place beside them. Once the answer is told: how many right ones there are in a row, then the points as they were, and the new ones fly up into them.
 * All that belongs to one question, whatever else changes meanwhile: a pause, or the clock after somebody was away. Whoever opens the page after the answer finds the new points there.
 */
export function Score({ view, me, game }: { view: View; me: Me; game?: Pick<Live, "say" | "places"> }) {
  const told = useTold(view), closed = view.phase === "reveal" || view.phase === "board";
  const { points, streak: row } = (closed && me.result) || { points: 0, streak: 0 };
  const [stage, setStage] = useState<"row" | "before" | "in">(told ? "in" : "before");
  const late = useRef(told ? view.index : -1), at = useRef(late.current), card = useRef<HTMLDivElement>(null), pill = useRef<HTMLElement>(null), sky = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!told) return void setStage("before");
    if (at.current === view.index) return setStage("in"); // told once already
    at.current = view.index;
    const rows = row > 1, starts = Math.max(rows ? ROW_MS + DRAWN_MS : 0, points ? (view.way === "alone" ? PAID_MS : 250) + GAINED_MS : 0);
    setStage(rows ? "row" : "before");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers = [setTimeout(() => setStage("before"), rows ? ROW_MS : 0)];
    if (points) timers.push(setTimeout(() => !calm && sky.current && pill.current && fly(sky.current, pill.current, `+${num(points)}`), starts));
    timers.push(setTimeout(() => setStage("in"), starts + (points && !calm ? FLY_MS : 0)));
    return () => (timers.forEach(clearTimeout), sky.current?.replaceChildren());
  }, [told, view.index]);
  const before = me.score - (late.current === view.index ? 0 : points);
  const score = useCount(closed && stage !== "in" ? before : me.score, before, COUNT_MS);
  const landed = stage === "in" && points > 0 && late.current !== view.index;
  useEffect(() => {
    if (landed && !matchMedia("(prefers-reduced-motion: reduce)").matches) card.current?.animate([{ scale: "1" }, { scale: "1.1", offset: 0.25 }, { scale: ".98", offset: 0.6 }, { scale: "1" }], { duration: 480, easing: "ease-out" });
  }, [landed]);
  const rows = told && stage === "row", said = rows ? fill(t.inARow, { n: row }) : num(score), words = useFits(said);
  const waits = closed && Boolean(me.result) && stage !== "in", place = useMyPlace(view, game, waits);
  return (
    <>
      <div ref={card} class={`my-score ${waits ? "waits" : ""} ${rows ? "rows-now" : landed ? "landed" : ""}`}>
        <span ref={words} class="fits its-points">
          {rows ? <span key="row" class="in-a-row" role="status" title={streak(row)}>{said}</span>
            : <b key="points" ref={pill}>{said}<span class="spoken"> {unit(score, "point")}</span></b>}
        </span>
        {place?.chip}
      </div>
      <span ref={sky} class="flight" aria-hidden="true" />
      {place?.board}
    </>
  );
}

/** From the game up into the score: the new points from where they were told, and coins from the right answer. */
function fly(sky: HTMLElement, score: HTMLElement, points: string) {
  const middle = (e: Element) => { const { x, y, width, height } = e.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; };
  const to = middle(score), told = document.querySelector(".turn :is(.gained, .verdict)"), tile = document.querySelector(".turn .tile.right");
  const send = (from: Element, what: string, class_: string, side: number, delay: number, end: number) => {
    const { x, y } = middle(from), thing = sky.appendChild(document.createElement("span"));
    thing.className = class_;
    thing.textContent = what;
    // Up and to the side first, then into the score: a thrown thing, not one on a string.
    const step = (part: number, scale: number, more = {}) => ({ translate: `calc(-50% + ${x + (to.x - x) * part + side * Math.sin(Math.PI * part)}px) calc(-50% + ${y + (to.y - y) * part}px)`, scale: `${scale}`, ...more });
    const steps = [step(0, 0.6, { opacity: 0 }), step(0.03, 1.15, { opacity: 1, offset: 0.2 }), ...[0.2, 0.45, 0.72].map((part) => step(part, 1.1 - part * 0.4)), step(1, end, { opacity: 1 })];
    thing.animate(steps, { duration: FLY_MS, delay, easing: "cubic-bezier(.45, .05, .7, .6)", fill: "both" }).onfinish = () => thing.remove();
  };
  if (tile) for (let n = 0; n < COINS; n++) send(tile, "", "coin", (n % 2 ? 1 : -1) * (18 + n * 7), n * COIN_MS, 0.6);
  if (told) send(told, points, "flying", 0, 0, 0.5);
}
