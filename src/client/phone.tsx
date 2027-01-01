import type { ComponentChildren } from "preact";
import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { USUAL_POINTS, WORDY } from "../shared/limits";
import { type Result, type Some, type View, isRobot, isSolo } from "../shared/protocol";
import { BOARD_AFTER_MS } from "../shared/score";
import { type Text, pick as inLang } from "../shared/text";
import { Verse, Why } from "./bible";
import { largest, shares } from "./fit";
import { type Shell, sky } from "./fireworks";
import { Graph } from "./graph";
import { isNext } from "./keys";
import { Look } from "./film";
import { type Live, serverNow, useHeld, useLeft } from "./live";
import { isShown } from "./pace";
import { OptionIcon, TILES } from "./art";
import { LOOKS, Sent, Told, Write, kindsOf } from "./typed";
import { AwayNow, Dialog, Icon, Loading, Medal, Tile, TimeBar, Words, useCount, useGlide, useWait } from "./ui";
import { behind, counted, lang, num, place, t, unit, worth } from "./words";
import { fill } from "./words-look";

type Me = NonNullable<View["me"]>;

/** Whether this question's answer may be told on this phone now: with a big screen only after it took its breath. */
export const useTold = (view: View) => !useHeld(view) && (view.phase === "reveal" || view.phase === "board") && Boolean(view.me?.result || view.me?.watches);

/** Who only watches has answered nothing, and is told neither right nor wrong. */
const WATCHED: Result = { right: false, answered: false, points: 0, streak: 0, behind: null };

const HURRY_MS = 700; // two presses closer than this are one
const ROOM_MS = 350; // the answers make room for the graph, before its first column rises
export const PAID_MS = 1300; // alone, the right answer is looked at first, then its points come

/** Who plays here, and how far the game is: along the lower edge, from the first question to the last. `action`: what the thumb presses there; null keeps its place. */
export function Mine({ view, me, children, action }: { view: View; me: Me; children?: ComponentChildren; action?: ComponentChildren }) {
  return <footer class={`mine-foot ${action === undefined ? "" : "acts"}`}>{me.watches ? <strong class="plays-next">{t.playsNext}</strong> : me.name && <strong>{me.name}</strong>}{!view.battle?.alone && children}<AwayNow view={view} most={1} />{view.index >= 0 && <span class="nth"><span aria-hidden="true">{view.index + 1}/{view.total}</span><span class="spoken">{fill(t.placeOf, { n: view.index + 1, all: view.total })}</span></span>}{action}</footer>;
}

/** Alone, or for whoever leads and takes each step, the way on: low, where the thumb is. It fills up until the game goes on by itself, and takes one press only: a second one, in a hurry, finds nothing there. Nor does it take the second press of what stood in its place just before: sending an answer, or going on from another slide. */
export function GoOn({ view, say, label }: { view: View; say: Live["say"]; label?: string }) {
  const [pressed, setPressed] = useState(0); // the moment it was pressed for
  const came = useRef([0, 0]); // for which moment it is there, and since when
  const { movesAt = 0, since } = view, bar = useRef<HTMLElement>(null);
  useGlide(bar, since, movesAt, { on: movesAt > 0 });
  if (came.current[0] !== since) came.current = [since, Date.now()];
  const on = () => {
    if (pressed === since || Date.now() - came.current[1]! < HURRY_MS) return;
    setPressed(since);
    say({ t: "next", phase: view.phase, index: view.index });
  };
  useEffect(() => {
    const press = (e: KeyboardEvent) => isNext(e) && !document.querySelector("dialog[open]") && (e.preventDefault(), on());
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  });
  return <button type="button" class="btn go" onClick={on}>{movesAt > 0 && <em ref={bar} />}<span>{label ?? (view.battle && view.phase === "reveal" ? t.nextMap : view.index + 1 < view.total ? t.readOn : t.seeResult)}</span><Icon name="next" /></button>;
}

/** Stops the game to read, and lets it go on. For whoever plays alone or opened the game for their friends. `words`: there is room for them, as no other button stands beside it. */
export function Pause({ view, say, words }: { view: View; say: Live["say"]; words?: boolean }) {
  const { held = false } = view;
  return <button type="button" class={`btn hold-on ${words ? "wordy" : ""}`} aria-label={held ? t.readOn : t.pause} title={held ? t.readOn : t.pause} onClick={() => say({ t: "auto", on: held })}><Icon name={held ? "play" : "pause"} />{words && <span>{held ? t.readOn : t.pause}</span>}</button>;
}

const NAMES_UP_TO = 40;
/** Who chose what: a list for each answer, in the order of the answers themselves. It closes by itself when the next question comes. */
function WhoChose({ view, me, chosen, say, left, onClose }: { view: View; me: Me; left: number; onClose: () => void } & Others) {
  const slide = view.slide!;
  // Of this question, and not of the one with its number in the game before, which a phone that was away meanwhile may still have.
  const kinds = slide.typed && kindsOf(slide.typed), title = kinds ? t.whoKnew : t.whoChose;
  const told = chosen?.index === view.index && chosen.options.length === (kinds ?? slide.options!).length ? chosen : null;
  useEffect(() => say({ t: "whoChose" }), [view.phase, view.players, !told]); // somebody was taken out meanwhile
  const people = ({ names, more, unnamed }: Some) => (names.length + more + unnamed ? (
    <ul>
      {names.map((p) => <li key={p.id} class={p.id === me.id ? "me" : ""}>{isRobot(p) && <Icon name="robot" />}{p.name}</li>)}
      {more > 0 && <li>+{num(more)}</li>}
      {unnamed > 0 && <li>+{counted(unnamed, "unnamed")}</li>}
    </ul>
  ) : <p class="fine">{t.nobody}</p>);
  const many = ({ names, more, unnamed }: Some) => <b>{num(names.length + more + unnamed)}</b>;
  return (
    <Dialog onClose={onClose} label={title}>
      <div class="who-chose">
        <h2>{title}</h2>
        {left > 0 && <p class="fine">{view.battle ? t.mapIn : view.boardNext ? t.boardIn : view.index + 1 < view.total ? t.nextIn : isSolo(view) ? t.resultIn : t.podiumIn} {Math.ceil(left / 1000)}</p>}
        {!told ? <Loading /> : told.options.map((some, n) => {
          if (kinds) return <section key={n} class={`${LOOKS[kinds[n]!.look]} ${n ? "" : "right"}`}><h3>{kinds[n]!.name}{many(some)}</h3>{people(some)}</section>;
          const right = slide.correct?.includes(n);
          return (
            <section key={n} class={`${TILES[n]!.name} ${right ? "right" : ""}`}>
              <h3><OptionIcon n={n} /><Words of={slide.options![n]!} />{right && <span class="tick"><Icon name="check" /><span class="spoken">({t.rightAnswer})</span></span>}{many(some)}</h3>
              {people(some)}
            </section>
          );
        })}
        {told && told.none.names.length + told.none.more + told.none.unnamed > 0 && <section><h3>{t.noAnswer}{many(told.none)}</h3>{people(told.none)}</section>}
      </div>
    </Dialog>
  );
}
/** What a player needs to see what the others answered. Alone there are none. */
export type Others = Pick<Live, "chosen" | "places" | "say">;

/** On an upright screen the answers stand in rows where there are three, or where one of them is long or has a long word; else two by two. On a wide one they are side by side. */
export const inRows = (options: Text[]) => options.length === 3 || options.some((o) => { const said = inLang(o, lang.value); return said.length > 26 || said.split(/\s+/).some((word) => word.length > 12); });

/** The letters of a question and its answers are never smaller, in pixels: a phone held sideways is so low that a line more is worth a little. */
const least = () => (matchMedia("(max-height: 400px)").matches ? 14 : 16);

/** The scene's places have the heights that the screen gives them, whatever stands there, so nothing moves. The question, its answers and the verdict each take the largest letters that fit. A question or an answer that has no room even with the smallest ones scrolls in its own place. */
function useLetters(scene: RefObject<HTMLElement | null>, again: unknown[]) {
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

/** When the answer is told, what stands under the graph and the verse glides from its old place to its new one. The letters already have their last size. */
function useRoom(scene: RefObject<HTMLElement | null>, told: boolean) {
  const were = useRef(new Map<Element, DOMRect>());
  const parts = () => [...scene.current!.querySelectorAll<HTMLElement>(".turn-mid, .tile")];
  useLayoutEffect(() => {
    if (!told) were.current = new Map(parts().map((part) => [part, part.getBoundingClientRect()]));
  });
  useLayoutEffect(() => {
    if (!told || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const moves = parts().map((part) => ({ part, was: were.current.get(part), is: part.getBoundingClientRect() })); // all are measured before the first one moves
    const how = { duration: ROOM_MS, easing: "cubic-bezier(.2, .8, .3, 1)" };
    for (const { part, was, is } of moves) {
      if (!was || !is.width || !is.height || Math.abs(was.top - is.top) + Math.abs(was.height - is.height) < 2) continue;
      // Only drawn elsewhere, not laid out there: the letters are measured meanwhile.
      const x = was.left + was.width / 2 - is.left - is.width / 2, y = was.top + was.height / 2 - is.top - is.height / 2, text = part.querySelector(".tile-text");
      const [wide, high] = text ? [was.width / is.width, was.height / is.height] : [1, 1];
      part.animate([{ translate: `${x}px ${y}px`, scale: `${wide} ${high}` }, { translate: "0px 0px", scale: "1 1" }], how);
      text?.animate([{ scale: `${1 / wide} ${1 / high}` }, { scale: "1 1" }], how); // its letters keep their shape
    }
  }, [told]);
}

/**
 * One scene from the question to its answer. The four answers stay where the thumb is, and the verdict takes the question's place. Where the graph and the verse need more room than the question had, the answers glide out of their way: nothing jumps.
 * Alone the question stays: the right answer is marked, then the points come, then the next question.
 * Why it is right, and the verse, come in the middle, between the verdict and the answers; the leaderboard waits until an explanation was read.
 * With others a graph of what everybody chose comes there too, under the verdict. Only then do the answers, which nobody presses any more, make room for it: while they are read they are as large as they can be.
 * `standing`: what is said under the points instead of the own place, such as the team's. The leaderboard, once it is there, says the own place itself. `after`: what the phone shows in the answers' place once they were seen, such as the leaderboard. `goOn`: alone, the way to the next question. `pause`: for whoever may stop the game to read, or takes each step. `team`: beside their name. `others`: once the answer is told, the graph says how many chose each option, and both it and the options open who they are.
 */
export function Turn({ view, me, live, onAnswer, standing, after, goOn, pause, team, others }: { view: View; me: Me; live: boolean; onAnswer: (choice: number[] | string) => void; standing?: ComponentChildren; after?: ComponentChildren; goOn?: ComponentChildren; pause?: ComponentChildren; team?: ComponentChildren; others?: Others }) {
  const slide = view.slide!, { phase } = view, timed = view.movesAt! > 0 && !goOn;
  useLeft(view.opensAt);
  const open = isShown(view, serverNow()), goes = open && phase === "open";
  const told = useTold(view), result = me.result ?? (me.watches ? WATCHED : null);
  const all = view.closesAt - view.opensAt;
  const seconds = Math.min(Math.ceil(all / 1000), Math.ceil(useLeft(phase === "open" ? view.closesAt : 0) / 1000));
  const next = useLeft(told && timed ? view.movesAt! : 0), toBoard = useLeft(told && timed ? view.movesAt! - BOARD_AFTER_MS : 0);

  const [chosen, setChosen] = useState<number[]>([]);
  const [said, setSaid] = useState<number[] | string | null>(null);
  // Sent, but the line fell before the server had it: the player may answer again.
  useEffect(() => void (!live && setSaid(null)), [live]);
  const mine = me.choice ?? (typeof said === "string" ? [] : said), wrote = me.said ?? (typeof said === "string" ? said : undefined); // what they wrote themselves
  const give = (choice: number[] | string) => {
    if (!live || mine || me.watches || !choice.length) return;
    setSaid(choice);
    onAnswer(choice);
  };
  const pick = (n: number) => (!slide.many ? give([n]) : !mine && setChosen(chosen.includes(n) ? chosen.filter((c) => c !== n) : [...chosen, n]));
  const letters = (text?: Text | null) => (text ? inLang(text, lang.value).length : 0);
  const { media } = slide;
  const wordy = Math.max(0, (slide.wordy ?? 0) - WORDY) / 3200; // very long answers get up to a tenth more of the height
  const ask = Math.max(0.3, (slide.explains || media ? 0.52 : Math.min(0.52, 0.3 + letters(slide.text) / 900)) - wordy); // how much of the height is the question's: known before its answers come
  const right = (n: number) => Boolean(slide.correct?.includes(n));

  const canvas = useRef<HTMLCanvasElement>(null), tiles = useRef<HTMLDivElement>(null);
  const before = useRef(told);
  const [from, setFrom] = useState<[number, number]>([50, 70]); // where the colour of the verdict spreads from
  const [seen, setSeen] = useState(false); // the answer: then what comes `after`
  const itsTime = phase === "board" || (timed && toBoard <= 0); // with the big screen's leaderboard at once
  useEffect(() => {
    if (!told || !after) setSeen(false);
    else if (itsTime) setSeen(true); // and it stays, also while somebody holds the game
  }, [told, itsTime, Boolean(after)]);
  const [paid, setPaid] = useState(told);
  useEffect(() => {
    if (!told) return setPaid(false);
    const timer = setTimeout(() => setPaid(true), PAID_MS);
    return () => clearTimeout(timer);
  }, [told]);
  const [asks, setAsks] = useState(false), since = useRef(0); // who chose what
  useEffect(() => void (since.current = told ? Date.now() : 0), [told]);
  const votes = others && told && slide.counts, graphed = seen ? undefined : votes;
  // Who chose what stands under the columns by itself, but where so many play that each of them asking at once would be a storm: there a tap on the graph asks.
  const under = votes && others!.chosen?.index === view.index && others!.chosen.options.length === votes.length ? others!.chosen.options : undefined, names = Boolean(votes) && view.players <= NAMES_UP_TO;
  useEffect(() => void (names && !under && others!.say({ t: "whoChose" })), [names, view.phase, view.players, !under]);
  const look = () => Date.now() - since.current > HURRY_MS && setAsks(true); // not by the press that was still meant for an answer
  const pays = told && result!.points > 0;
  const gained = useCount(told && (paid || !goOn) ? result!.points : 0, 0, 750, goOn ? 0 : 250);
  const verdict = told && (me.watches ? t.answerIs : result!.right ? t.right : result!.close ? t.isClose : result!.answered ? t.wrong : t.late);

  const state = (n: number) => (goes ? (mine ? (mine.includes(n) ? "mine" : "dim") : chosen.includes(n) ? "mine" : undefined) : told && right(n) ? "right" : "dim");
  // The clock of the question, the wait for its answers before it, and for what comes next after it.
  const wait = useWait(view);
  const bar = goes ? { way: "goes" as const, since: view.opensAt, until: view.closesAt } : told ? { way: timed ? "fills" as const : "off" as const, since: view.since, until: view.movesAt! } : open ? { ...wait, way: "off" as const } : wait;
  const note = told ? <Verse slide={slide} />
    : !open ? !me.watches && (slide.points === USUAL_POINTS ? t.getReady : worth(slide.points!))
    : goes && (me.watches ? fill(t.answeredOf, { n: num(view.answered), all: num(view.players) }) : mine ? <>{t.sent} {!goOn && fill(t.answeredOf, { n: num(view.answered), all: num(view.players) })}</> : slide.many ? t.pickAll : slide.points !== USUAL_POINTS && worth(slide.points!));
  const why = told && !seen && slide.explanation && (
    <div class="why-sheet" tabIndex={0} role="region" aria-label={t.explanation}><Why slide={slide} /></div>
  );
  const line = <div class="turn-note"><p key={`${told}${Boolean(mine)}`} class="pop" aria-live="polite">{note}</p></div>;
  const scene = useRef<HTMLElement>(null);
  useLetters(scene, [open, told, seen, Boolean(mine), lang.value, slide.options]);
  useLayoutEffect(() => { // where the answers will stand, before they glide there
    if (!told || before.current) return; // opened again later: it is all there already
    const lit = [...tiles.current!.querySelectorAll(".right")], over = sky(canvas.current!);
    if (!lit[0]) return;
    const box = lit[0].getBoundingClientRect();
    setFrom([((box.x + box.width / 2) / innerWidth) * 100, ((box.y + box.height / 2) / innerHeight) * 100]);
    if (result!.right) lit.forEach((tile) => over.burst(tile, 2.1));
    return over.stop;
  }, [told]);
  useRoom(scene, told);
  const send = slide.many && !me.watches && (goes && !mine ? <button type="button" class="btn go" disabled={!chosen.length} onClick={() => give(chosen)}>{t.send}</button> : null);
  return (
    <>
    <main ref={scene} class={`turn ${told ? "told" : ""} ${why ? "reasoned" : ""}`} style={{ "--part-top": ask }}>
      <div class={`wash ${told && !me.watches ? (result!.right ? "good" : result!.close ? "almost" : "bad") : ""}`} style={{ "--x": `${from[0]}%`, "--y": `${from[1]}%` }} aria-hidden="true" />
      <div class={`turn-top ${graphed ? "graphed" : ""}`}>
        {told && !goOn ? (<>
          <div key="says" class="says" role="status">
            <h1 class="pop">{verdict}</h1>
            {pays && <p class="gained pop">+{num(gained)}</p>}
            {standing ?? (!seen && slide.points !== 0 && !isSolo(view) && (me.score > 0 || result!.behind) && <p class="standing pop">{me.score > 0 && <b>{me.rank === 1 ? t.leading : place(me.rank)}</b>}{result!.behind && <span>{behind(result!.behind.name, result!.behind.gap)}</span>}</p>)}
          </div>
          {graphed && <button type="button" class="graph-sheet" aria-label={slide.typed ? t.whoKnew : t.whoChose} onClick={look}><Graph counts={graphed} typed={slide.typed} correct={slide.correct!} mine={mine ?? undefined} people={under} me={me.id} /></button>}
        </>) : (
          <div key="sheet" class={`sheet ${media && !why ? "pictured" : ""}`}>{media && !why && <Look of={media} />}<div class="sheet-words"><h1>{slide.text ? <Words of={slide.text} /> : <><Icon name="ear" />{t.listen}</>}</h1></div></div>
        )}
      </div>
      <div class="turn-mid" role={goOn ? "status" : undefined}>
        {told && view.held !== undefined && !timed && !goOn ? <p class="on-hold" role="status">{view.held ? t.isPaused : view.next ? t.youGoOn : t.hostGoesOn}</p> : told && goOn ? <p key={`${paid && pays}`} class="verdict pop">{paid && pays ? <>+{num(gained)} <small>{unit(result!.points, "point")}</small></> : verdict}</p> : <TimeBar {...bar} label={told && timed ? `${view.battle ? t.mapIn : view.boardNext ? t.boardIn : view.index + 1 < view.total ? t.nextIn : isSolo(view) ? t.resultIn : t.podiumIn} ${Math.ceil(next / 1000)}` : undefined}>
          <b key={seconds <= 5 ? seconds : ""} class={seconds <= 5 ? "beat" : ""}>{seconds}</b>
        </TimeBar>}
      </div>
      {told && <div key="reason" class="turn-why">{why}{line}</div>}
      {seen ? <div key="after" class="turn-after">{after}</div> : (
        slide.typed ? <div key="tiles" ref={tiles} class={`tiles ${told ? `voted of-${wrote === undefined || result!.right ? 1 : 2} ${inRows([slide.options![0]!, { ro: wrote ?? "", en: "" }]) ? "stacked" : ""}` : "writes"}`}>
          {told ? <Told typed={slide.typed} right={slide.options!} said={wrote} result={result!} /> : wrote !== undefined ? <Sent typed={slide.typed} said={wrote} /> : goes && (me.watches ? <p class="they-write"><Icon name="pencil" />{t.theyWrite}</p> : <Write typed={slide.typed} until={view.frozen ? 0 : view.closesAt} live={live} onSend={give} />)}
        </div> :
        <div key="tiles" ref={tiles} class={`tiles ${others ? "voted" : ""} of-${slide.options?.length ?? 0} ${slide.options && inRows(slide.options) ? "stacked" : ""}`}>
          {open && slide.options!.map((o, n) => (
            <Tile key={n} n={n} text={o} state={state(n)} idle={votes ? false : !goes || Boolean(mine) || me.watches === true} own={told && Boolean(mine?.includes(n)) && !right(n)} pressed={slide.many && goes ? chosen.includes(n) : undefined} onPick={() => (votes ? look() : pick(n))}>
              {told && right(n) && <><i class="shock" /><span class="tick pop"><Icon name="check" /></span></>}
              {told && Boolean(mine?.includes(n)) && !right(n) && <span class="oops pop"><Icon name="close" /><span class="spoken">{t.notRight}</span></span>}
              {votes && <span class="spoken">{counted(votes[n]!, "chose")}</span>}
            </Tile>
          ))}
        </div>
      )}
      {!told && line}
      <canvas ref={canvas} class="sky over" />
    </main>
    <Mine view={view} me={me} action={told && (goOn || pause) ? <>{pause}{goOn}</> : send || (goOn || pause || (slide.many && !me.watches) ? null : undefined)}>{team}</Mine>
    {asks && votes && <WhoChose view={view} me={me} {...others} left={next} onClose={() => setAsks(false)} />}
    </>
  );
}

const SHOW: [at: number, x: number, y: number, look: Shell][] = [
  [0, 30, 20, { size: 1.5 }], [420, 74, 15, { kind: "ring", color: "#5aa2ff", size: 1.4 }], [1000, 50, 13, { kind: "willow", color: "#ffd45a", size: 1.8 }],
  [1900, 24, 14, { color: "#ff6b7d", late: "#ffe3a0", size: 1.4 }], [2300, 78, 20, { color: "#8fb2fe", size: 1.4 }], [3300, 50, 18, { kind: "ring", color: "#5fd08a", size: 1.5 }],
];

/** The end, on a phone: the place as a medal, the points, and fireworks for whoever won. `won`: what their team is told instead. `alone`: there was nobody to compare with. */
export function Finish({ view, me, won, says, alone, picture, children, next }: { view: View; me: Me; won?: string | null; /** in place of the usual words, where they did not win */ says?: string; alone?: boolean; picture?: ComponentChildren; children?: ComponentChildren; /** what to do now, under the result */ next: ComponentChildren }) {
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
      <div class="its-end">
        {!view.teams && !alone && me.score > 0 && <span class="medal-big pop"><span class="spoken">{t.finalPlace}: </span><Medal place={me.rank} /></span>}
        <h1 class="pop">{won ?? says ?? (first ? t.youWon : me.score > 0 && !view.teams && !alone && me.rank < 4 ? `${place(me.rank)}!` : t.wellPlayed)}</h1>
        {picture}
        {!me.watches && <dl class="facts"><div class="pop"><dd>{num(points)}</dd><dt>{unit(me.score, "point")}</dt></div><div class="pop"><dd>{fill(t.placeOf, { n: me.hits, all: view.questions })}</dd><dt>{t.hitsRight}</dt></div></dl>}
        {children}
      </div>
      {next}
    </main>
  );
}
