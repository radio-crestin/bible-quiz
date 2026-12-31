import { useEffect, useRef } from "preact/hooks";
import { useStore } from "./store";
import { follow, music, setMusic } from "./music";
import { sound } from "./sound";
import type { Live } from "./live";
import type { Tune, View } from "../shared/protocol";

const KEY = "bq:here";
/** A name for this browser, which says nothing about whose it is: its own windows share what is chosen by themselves, and sooner. */
export function browser(): string {
  let name = localStorage.getItem(KEY);
  if (!name) localStorage.setItem(KEY, (name = crypto.randomUUID()));
  return name;
}

const muted = { get value() { return sound.muted; }, watch: sound.watch };
type Said = Required<Omit<Tune, "by">>;
const PARTS = ["choice", "loud", "effects", "off", "stopped"] as const;
/** As this browser has it now. */
export const here = (): Said => ({ choice: music.value.elsewhere ? "own" : music.value.choice, loud: music.value.loud, effects: music.value.effects, off: sound.muted, stopped: music.value.stopped === true });
/** What to tell the room: only what was changed here since the two agreed, over what the room has. A song of the host's own, on their other computer, is not here and stays all the same. */
export function changed(now: Said, agreed: Said, room: Tune | undefined): Tune | null {
  if (!room) return now;
  const news = PARTS.filter((part) => now[part] !== agreed[part]);
  return news.length ? { ...room, ...Object.fromEntries(news.map((part) => [part, now[part]])) } : null;
}
/** What the room says, without the parts that were just changed here and not told yet. */
export const heard = (said: Tune, now: Said, agreed: Said): Tune => ({ ...said, ...Object.fromEntries(PARTS.filter((part) => now[part] !== agreed[part]).map((part) => [part, now[part]])) });

/** The music that the host chose, the same on each of their devices and on the big screens: a change on one is told to all. */
export function useTune(view: View | null, say: Live["say"], live: boolean) {
  const chosen = useStore(music), off = useStore(muted), room = useRef<Tune | undefined>(undefined), agreed = useRef(here());
  const came = view?.music, words = JSON.stringify(came);
  useEffect(() => {
    if (!came) return;
    const now = here(), kept = PARTS.filter((part) => now[part] !== agreed.current[part]);
    follow(heard(came, now, agreed.current), room.current && { ...room.current, ...Object.fromEntries(kept.map((part) => [part, now[part]])) });
    room.current = came;
    const then = here();
    agreed.current = { ...then, ...Object.fromEntries(kept.map((part) => [part, agreed.current[part]])) } as Said;
  }, [words]);
  useEffect(() => {
    if (!live || !view) return;
    const settled = setTimeout(() => {
      const now = here(), news = changed(now, agreed.current, room.current);
      if (!news) return;
      if (!room.current && now.stopped) return setMusic({ stopped: false }); // stopped in the game before this one: here it plays
      say({ t: "music", ...news, by: browser() });
      [room.current, agreed.current] = [news, now];
    }, 250); // not each step of the slider
    return () => clearTimeout(settled);
  }, [live, Boolean(view), chosen.choice, chosen.elsewhere, chosen.loud, chosen.effects, chosen.stopped, off]);
}
