/** The sound of a game on a player's own page: alone, online, and among friends who are in different places; and on that of whoever opened the game. Whom it silences is the server's to say (`sounds`). */
import type { View } from "../shared/protocol";
import { cues } from "./cues";
import { lone, playsAlone } from "./music";
import { DRUMS_MS, PLACES_MS, suspenseUntil } from "./pace";
import { sound } from "./sound";
import { store } from "./store";

/** In the press that starts the game, or goes back to it: browsers allow sound only after one, and the first question comes right behind it. */
export function wakeAlone() {
  void sound.wake();
  cues.calm(true);
  if (!lone.value.off) cues.prepare(true);
}

/** This page would be heard now, but the browser waits for a touch. */
export const soundWaits = store(false);
const HAND = 1.4; // the tunes are made for a hall: from the small speaker of a phone it would be lost
const LATE_MS = 3000; // whoever comes to a moment that began longer ago than this, as from another app, is not told of it any more

const OTHERS = 0.45; // what happens between the others is heard from farther away
const AFTER_MS = 2700; // a base that fell, and the wave over its land
/** What is heard as something happens on a battle's map: to a player (`mine`, their side) another sound for what they won than for what they lost; a big screen hears all of it alike. */
export function onMap({ battle, teams }: View, mine?: number) {
  const { news = [], pick } = battle!, all = mine === undefined, one = news.find(({ side, of }) => !all && (side === mine || of === mine)) ?? news[0];
  if (!one) return pick ? (pick.side === mine ? cues.turn() : undefined) : cues.map();
  const { what, side, of } = one, ours = side === mine, theirs = of === mine && !ours, as = { as: all || ours || theirs ? 1 : OTHERS };
  switch (what) {
    case "attack": return side === of ? cues.map() : cues.onMap("charge", as); // a tower is to be put up again
    case "war": case "last": return cues.onMap("charge");
    case "tower": return cues.onMap("tower", as);
    case "fell": return cues.onMap("base", as), theirs ? cues.onMap("land-lost", { at: AFTER_MS / 1000 }) : undefined;
    case "took": return cues.onMap(theirs ? "land-lost" : "land", as);
    case "won": case "decided": return cues.onMap("land", as);
    case "base": case "rebuilt": return cues.onMap("built", as);
    case "held": return teams!.some((team) => team.n === side && team.gained) ? cues.onMap("holds", as) : cues.map();
    case "marked": return cues.marks();
    case "none": return cues.map();
  }
}

/** Of one page: `sounds` in what the server tells it. `clock`: the server's time, and whether it `stands` still until the game goes on. */
export function aloneSound(clock: () => number, stands = () => false) {
  let view: View | null = null, told = "", on = false;
  let leave: (() => void)[] = [], ending: ReturnType<typeof setTimeout>[] = [];
  const hidden = () => document.visibilityState === "hidden";
  /** The third and the second place, the drums, and who won: as long as the page tells it (reveal.tsx), whether it is heard is seen each time. */
  const ends = (of: View, points: boolean) => {
    const until = suspenseUntil(of), [first, second, third] = PLACES_MS, last = (of.teams ?? of.top)!, waits = (i: number) => last[i]?.score && last[i].rank > 1; // two in the first place are told together
    const at = (moment: number, what: () => void) => { const wait = moment - clock(); if (wait > 0) ending.push(setTimeout(() => on && what(), wait)); };
    if (waits(2)) at(of.since + third, () => cues.place(3));
    if (waits(1)) at(of.since + second, () => cues.place(2));
    at(of.since + first - DRUMS_MS, () => cues.roll(DRUMS_MS / 1000));
    at(until, () => (cues.over(points), now()));
  };
  const now = () => {
    // Nothing from a tab behind another one, or from a pocket.
    const wanted = Boolean(view) && !lone.value.off && !hidden() && !stands(), may = wanted && sound.awake, anew = may && !on;
    soundWaits.set(wanted && sound.waits);
    if (on && !may) cues.silence();
    on = may;
    if (anew) cues.prepare(true);
    if (on) cues.arm(Boolean(view?.battle));
    if (!view) return;
    const { phase, index, me } = view, hosts = view.role === "host", before = told, next = (told = `${phase} ${index}${phase === "map" ? ` ${view.battle!.news?.[0] ? view.since : view.battle!.pick?.since}` : ""}`) !== before;
    if (next) ending = (ending.forEach(clearTimeout), []);
    if (next && suspenseUntil(view)) ends(view, hosts || (me?.score ?? 0) > 0);
    if (!on) return;
    const waits = (phase === "podium" && clock() >= suspenseUntil(view)) || phase === "lobby", tune = phase === "lobby" && !hosts && !me ? null : waits ? "lobby" : "rest"; // whoever is still at the door hears nothing
    if (!next && !anew) return cues.music(tune, HAND);
    if (next && (before || phase === "ready") && !(clock() - view.since > LATE_MS)) { // a page opened again tells nothing that was told already
      if (phase === "ready" || phase === "info") cues.asks();
      if (phase === "open") cues.answers(Math.max(0, view.opensAt - clock()) / 1000);
      if (phase === "map") onMap(view, hosts ? undefined : me?.team);
      if (phase === "reveal" && (hosts || me?.result || me?.watches)) cues.told(me?.result ? { ...me.result, right: me.result.right || Boolean(me.result.close) } : { right: true, answered: true });
      if (phase === "podium" && !suspenseUntil(view)) cues.over(hosts || (me?.score ?? 0) > 0);
    } else if (next) cues.quiet();
    if (phase === "open") cues.think((view.closesAt - clock()) / 1000);
    cues.music(tune, HAND);
  };
  const turned = () => {
    now();
    if (hidden()) sound.rest();
    else sound.back();
  };
  return {
    /** For each new view of the game; null once they are out of it. `held`: a big screen holds its breath before the answer, which nothing may tell sooner. */
    show(next: View | null, held = false) {
      if (held && view && next) return;
      view = next?.sounds ? next : null;
      cues.calm(view?.way === "alone");
      if (view && !leave.length) {
        playsAlone(true);
        document.addEventListener("visibilitychange", turned);
        leave = [sound.watch(now), lone.watch(now), sound.wakeOnTouch(() => {}), () => playsAlone(false), () => document.removeEventListener("visibilitychange", turned)];
        if (!hidden()) void sound.wake(); // whoever pressed something on their way here, as "in different places", need not press again
      } else if (!view) {
        ending = (ending.forEach(clearTimeout), []);
        leave = (leave.forEach((l) => l()), []);
      }
      now();
    },
  };
}
