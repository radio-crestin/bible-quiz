import type { ComponentChildren } from "preact";
import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { USUAL_POINTS } from "../shared/limits";
import type { View } from "../shared/protocol";
import { type Text, pick as inLang } from "../shared/text";
import { type Shell, sky } from "./fireworks";
import { serverNow, useHeld, useLeft } from "./live";
import { isShown } from "./pace";
import { Icon, Medal, Tile, Words, useCount } from "./ui";
import { behind, lang, num, place, t, unit, worth } from "./words";
import { fill } from "./words-look";

type Me = NonNullable<View["me"]>;

/** Whether this question's answer may be told on this phone now: with a big screen only after it took its breath. */
export const useTold = (view: View) => !useHeld(view) && (view.phase === "reveal" || view.phase === "board") && Boolean(view.me?.result);

/** Who plays here, and with how many points: along the lower edge, from the first question to the last. New points are counted in once the answer is told. */
export function Mine({ view, me, children }: { view: View; me: Me; children?: ComponentChildren }) {
  const told = useTold(view), closed = view.phase === "reveal" || view.phase === "board";
  const before = me.score - (closed && me.result ? me.result.points : 0);
  const score = useCount(closed && !told ? before : me.score, before, 750, 250);
  return <footer class="mine-foot"><strong>{me.name || t.you}</strong>{children}<b>{num(score)}</b></footer>;
}

/** The scene's places have the heights that the screen gives them, whatever stands there, so nothing moves. The question, its answers and the verdict each take the largest letters that fit. */
function useLetters(scene: RefObject<HTMLElement | null>, again: unknown[]) {
  useLayoutEffect(() => {
    const box = scene.current!;
    const inside = (e: Element) => { const { paddingTop, paddingBottom } = getComputedStyle(e); return e.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom); };
    /** From the usual size down to half of it, the first that fits. */
    const size = (set: (part: number) => void, fits: () => boolean) => { let part = 1; for (set(part); part > 0.5 && !fits(); set((part -= 0.03))); return part; };
    const words = (text: HTMLElement, place: HTMLElement) => {
      const usual = parseFloat(getComputedStyle(place).fontSize), room = inside(place);
      return size((part) => (text.style.fontSize = `${usual * part}px`), () => text.offsetHeight <= room && text.scrollWidth <= text.clientWidth) * usual;
    };
    const fit = () => {
      const answers = [...box.querySelectorAll<HTMLElement>(".tile")].map((tile) => { const text = tile.querySelector<HTMLElement>(".tile-text")!; return { text, large: words(text, tile) }; });
      const least = Math.min(...answers.map(({ large }) => large));
      for (const { text, large } of answers) text.style.fontSize = `${Math.min(large, least * 1.4)}px`; // a short one is not much larger than the longest beside it
      const note = box.querySelector<HTMLElement>(".turn-note"), line = note?.querySelector<HTMLElement>("p:not(.reported)");
      if (line) words(line, note!);
      const sheet = box.querySelector<HTMLElement>(".sheet"), says = box.querySelector<HTMLElement>(".says");
      if (sheet) words(sheet.querySelector("h1")!, sheet);
      if (says) size((part) => says.style.setProperty("--fit", `${part}`), () => { const all = [...says.children] as HTMLElement[]; return Math.max(...all.map((e) => e.offsetTop + e.offsetHeight)) - Math.min(...all.map((e) => e.offsetTop)) <= says.clientHeight; });
    };
    fit();
    void document.fonts?.ready.then(fit);
    const turned = new ResizeObserver(fit);
    turned.observe(box);
    return () => turned.disconnect();
  }, again);
}

/**
 * One scene from the question to its answer. The four answers stay where the thumb is, the verdict takes the question's place, and nothing jumps.
 * `report`: how to say that the question is wrong, once its answer is told. `standing`: what is said under the points instead of the own place, such as the team's. `after`: what the phone shows in the answers' place once they were seen, such as the leaderboard. `goOn`: alone, the way to the next question, which waits for them.
 */
export function Turn({ view, me, live, onAnswer, report, standing, after, goOn }: { view: View; me: Me; live: boolean; onAnswer: (choice: number[]) => void; report?: ComponentChildren; standing?: ComponentChildren; after?: ComponentChildren; goOn?: ComponentChildren }) {
  const slide = view.slide!, { phase } = view, timed = view.movesAt! > 0 && !goOn;
  const soon = useLeft(view.opensAt, 40), open = isShown(view, serverNow()), goes = open && phase === "open";
  const told = useTold(view), result = me.result;
  const all = view.closesAt - view.opensAt;
  const seconds = Math.min(Math.ceil(all / 1000), Math.ceil(useLeft(phase === "open" ? view.closesAt : 0, 100) / 1000));
  const next = useLeft(told && timed ? view.movesAt! : 0, 200);

  const [chosen, setChosen] = useState<number[]>([]);
  const [said, setSaid] = useState<number[] | null>(null);
  // Sent, but the line fell before the server had it: the player may answer again.
  useEffect(() => void (!live && setSaid(null)), [live]);
  const mine = me.choice ?? said;
  const give = (choice: number[]) => {
    if (!live || mine || !choice.length) return;
    setSaid(choice);
    onAnswer(choice);
  };
  const pick = (n: number) => (!slide.many ? give([n]) : !mine && setChosen(chosen.includes(n) ? chosen.filter((c) => c !== n) : [...chosen, n]));
  const letters = (text?: Text | null) => (text ? inLang(text, lang.value).length : 0);
  const roomy = letters(slide.text) <= 110 && slide.options?.some((o) => letters(o) > 45); // long answers under a short question
  const right = (n: number) => Boolean(slide.correct?.includes(n));

  const canvas = useRef<HTMLCanvasElement>(null), tiles = useRef<HTMLDivElement>(null);
  const before = useRef(told);
  const [from, setFrom] = useState<[number, number]>([50, 70]); // where the colour of the verdict spreads from
  useEffect(() => {
    if (!told || before.current) return; // opened again later: it is all there already
    const lit = [...tiles.current!.querySelectorAll(".right")], over = sky(canvas.current!);
    if (!lit[0]) return;
    const box = lit[0].getBoundingClientRect();
    setFrom([((box.x + box.width / 2) / innerWidth) * 100, ((box.y + box.height / 2) / innerHeight) * 100]);
    if (result!.right) lit.forEach((tile) => over.burst(tile, 2.1));
    return over.stop;
  }, [told]);
  const [seen, setSeen] = useState(false); // the answer: then what comes `after`
  useEffect(() => {
    if (!told || !after) return setSeen(false);
    const timer = setTimeout(() => setSeen(true), phase === "board" ? 0 : 3400); // with the big screen's leaderboard at once
    return () => clearTimeout(timer);
  }, [told, phase, Boolean(after)]);
  const gained = useCount(told ? result!.points : 0, 0, 750, 250);

  const state = (n: number) => (goes ? (mine ? (mine.includes(n) ? "mine" : "dim") : chosen.includes(n) ? "mine" : undefined) : told && right(n) ? "right" : "dim");
  const time = goes ? Math.max(0, seconds - 1) / (all / 1000) : told ? 1 - next / Math.max(1, view.movesAt! - view.since) : phase === "open" ? 1 : 1 - soon / Math.max(1, view.opensAt - view.since);
  const verse = slide.reference && (slide.reference.ro || slide.reference.en) && <Words of={slide.reference} />;
  const note = told ? verse
    : !open ? (slide.points === USUAL_POINTS ? t.getReady : worth(slide.points!))
    : goes && (mine ? <>{t.sent} {!goOn && fill(t.answeredOf, { n: num(view.answered), all: num(view.players) })}</> : slide.many ? t.pickAll : slide.points !== USUAL_POINTS && worth(slide.points!));
  const scene = useRef<HTMLElement>(null);
  useLetters(scene, [open, told, seen, Boolean(mine), lang.value, slide.options]);
  return (
    <main ref={scene} class={`turn ${told ? "told" : ""} ${goOn ? "alone" : ""} ${slide.many ? "many" : ""}`}>
      <div class={`wash ${told ? (result!.right ? "good" : "bad") : ""}`} style={{ "--x": `${from[0]}%`, "--y": `${from[1]}%` }} aria-hidden="true" />
      <div class="turn-top">
        {told ? (
          <div key="says" class="says" role="status">
            <h1 class="pop">{result!.right ? t.right : result!.answered ? t.wrong : t.late}</h1>
            {result!.right && result!.points > 0 && <p class="gained pop">+{num(gained)}</p>}
            {goOn ? verse && <p class="standing pop">{verse}</p> : standing ?? (slide.points !== 0 && (me.score > 0 || result!.behind) && <p class="standing pop">{me.score > 0 && <b>{me.rank === 1 ? t.leading : place(me.rank)}</b>}{result!.behind && <span>{behind(result!.behind.name, result!.behind.gap)}</span>}</p>)}
          </div>
        ) : (
          <div key="sheet" class="sheet"><h1>{slide.text ? <Words of={slide.text} /> : <><Icon name="ear" />{t.listen}</>}</h1></div>
        )}
      </div>
      <div class={`time ${goes ? "goes" : told ? (timed ? "fills" : "off") : !open && view.opensAt > 0 ? "fills" : "off"}`} role="timer" aria-label={told && timed ? `${view.boardNext ? t.boardIn : view.index + 1 < view.total ? t.nextIn : t.podiumIn} ${Math.ceil(next / 1000)}` : undefined} style={{ "--part": time }}>
        <i>{goes && <b key={seconds <= 5 ? seconds : ""} class={seconds <= 5 ? "beat" : ""}>{seconds}</b>}</i>
      </div>
      {seen ? <div class="turn-after">{after}</div> : (
        <div ref={tiles} class={`tiles of-${slide.options?.length ?? 0} ${roomy ? "roomy" : ""}`}>
          {open && slide.options!.map((o, n) => (
            <Tile key={n} n={n} text={o} state={state(n)} idle={!goes || Boolean(mine)} own={told && Boolean(mine?.includes(n)) && !right(n)} pressed={slide.many && goes ? chosen.includes(n) : undefined} onPick={() => pick(n)}>
              {told && right(n) && <><i class="shock" /><span class="tick pop"><Icon name="check" /></span></>}
            </Tile>
          ))}
        </div>
      )}
      <div class="turn-note">
        {goes && slide.many && !mine ? <button type="button" class="btn" disabled={!chosen.length} onClick={() => give(chosen)}>{t.send}</button> : told && goOn ? goOn : <p key={`${told}${Boolean(mine)}`} class="pop" aria-live="polite">{note}</p>}
        {told && report}
      </div>
      <canvas ref={canvas} class="sky over" />
    </main>
  );
}

const SHOW: [at: number, x: number, y: number, look: Shell][] = [
  [0, 30, 20, { size: 1.5 }], [420, 74, 15, { kind: "ring", color: "#5aa2ff", size: 1.4 }], [1000, 50, 13, { kind: "willow", color: "#ffd45a", size: 1.8 }],
  [1900, 24, 14, { color: "#ff6b7d", late: "#ffe3a0", size: 1.4 }], [2300, 78, 20, { color: "#b9a2ff", size: 1.4 }], [3300, 50, 18, { kind: "ring", color: "#5fd08a", size: 1.5 }],
];

/** The end, on a phone: the place as a medal, the points, and fireworks for whoever won. `won`: what their team is told instead. `alone`: there was nobody to compare with. */
export function Finish({ view, me, won, alone, children }: { view: View; me: Me; won?: string | null; alone?: boolean; children?: ComponentChildren }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const first = Boolean(won) || (!view.teams && !alone && me.rank === 1 && me.score > 0);
  useEffect(() => {
    if (!first) return;
    const night = sky(canvas.current!);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) night.still(SHOW.slice(0, 3).map(([, x, y, look]) => [x, y, look]));
    const timers = SHOW.map(([at, x, y, look]) => setTimeout(() => night.shell(x, y, look), at));
    return () => (timers.forEach(clearTimeout), night.stop());
  }, []);
  const points = useCount(me.score, 0, 700, 350);
  return (
    <main class="finish">
      <canvas ref={canvas} class="sky" />
      {!view.teams && !alone && me.score > 0 && <span class="medal-big pop"><span class="spoken">{t.finalPlace}: </span><Medal place={me.rank} /></span>}
      <h1 class="pop">{won ?? (first ? t.youWon : me.score > 0 && !view.teams && !alone && me.rank < 4 ? `${place(me.rank)}!` : t.wellPlayed)}</h1>
      <dl class="facts"><div class="pop"><dd>{num(points)}</dd><dt>{unit(me.score, "point")}</dt></div><div class="pop"><dd>{fill(t.placeOf, { n: me.hits, all: view.questions })}</dd><dt>{t.hitsRight}</dt></div></dl>
      {children}
    </main>
  );
}
