/** The sound of a game on a player's own page: alone, online, and among friends who are in different places. In one room their pages stay silent. */
import type { View } from "../shared/protocol";
import { cues } from "./cues";
import { lone, playsAlone } from "./music";
import { sound } from "./sound";

/** In the press that starts the game, or goes back to it: browsers allow sound only after one, and the first question comes right behind it. */
export function wakeAlone() {
  void sound.wake();
  if (!lone.value.off) cues.prepare(true);
}

/** Of one player's page: `sounds` in what the server tells it. `clock`: the server's time, and whether it `stands` still until the game goes on. */
export function aloneSound(clock: () => number, stands = () => false) {
  let view: View | null = null, told = "", on = false;
  let leave: (() => void)[] = [];
  const now = () => {
    // Nothing from a tab behind another one, or from a pocket.
    const may = Boolean(view) && sound.awake && !lone.value.off && document.visibilityState !== "hidden" && !stands(), anew = may && !on;
    if (on && !may) cues.silence();
    on = may;
    if (anew) cues.prepare(true);
    if (!view) return;
    const { phase, index, me } = view, before = told, next = (told = `${phase} ${index}`) !== before;
    if (!on || !(next || anew)) return;
    if (next && (before || phase === "ready")) { // a page opened again tells nothing that was told already
      if (phase === "ready" || phase === "info") cues.asks();
      if (phase === "open") cues.answers(Math.max(0, view.opensAt - clock()) / 1000);
      if (phase === "reveal" && me?.result) cues.told(me.result);
      if (phase === "podium") cues.over((me?.score ?? 0) > 0);
    }
    if (phase === "open") cues.think((view.closesAt - clock()) / 1000);
    cues.lobby(phase === "podium"); // the game's own tune, until the next one starts
  };
  return {
    /** For each new view of the game; null once they are out of it. `held`: a big screen holds its breath before the answer, which nothing may tell sooner. */
    show(next: View | null, held = false) {
      if (held && view && next) return;
      view = next?.sounds ? next : null;
      if (view && !leave.length) {
        playsAlone(true);
        document.addEventListener("visibilitychange", now);
        leave = [sound.watch(now), sound.wakeOnTouch(() => {}), () => playsAlone(false), () => document.removeEventListener("visibilitychange", now)];
      } else if (!view) leave = (leave.forEach((l) => l()), []);
      now();
    },
  };
}
