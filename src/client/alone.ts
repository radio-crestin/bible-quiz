/** The sound of a game that somebody plays alone: there is no big screen, so their own page makes it. In every other game a player's page stays silent. */
import type { View } from "../shared/protocol";
import { cues } from "./cues";
import { lone, playsAlone } from "./music";
import { sound } from "./sound";

/** In the press that starts the game, or goes back to it: browsers allow sound only after one, and the first question comes right behind it. */
export function wakeAlone() {
  void sound.wake();
  if (!lone.value.off) cues.prepare(true);
}

/** Of one player's page. `clock`: the server's time. */
export function aloneSound(clock: () => number) {
  let view: View | null = null, told = "", on = false;
  let leave: (() => void)[] = [];
  const now = () => {
    // Nothing from a tab behind another one, or from a pocket.
    const may = Boolean(view) && sound.awake && !lone.value.off && document.visibilityState !== "hidden", anew = may && !on;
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
    /** For each new view of the game; null once they are out of it. */
    show(next: View | null) {
      view = next?.way === "alone" ? next : null;
      if (view && !leave.length) {
        playsAlone(true);
        document.addEventListener("visibilitychange", now);
        leave = [sound.watch(now), sound.wakeOnTouch(() => {}), () => playsAlone(false), () => document.removeEventListener("visibilitychange", now)];
      } else if (!view) leave = (leave.forEach((l) => l()), []);
      now();
    },
  };
}
