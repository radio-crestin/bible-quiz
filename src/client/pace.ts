import { type View, isSolo } from "../shared/protocol";

/** The pace of a game that a big screen shows, in ms: the phones wait for it, and its sounds fall on it. */
export const HOLD_MS = 1330; // the breath between the last answer and the right one
/** When the places appear at the end: the first, the second, the third and, in teams, the fourth. */
export const PLACES_MS = [6000, 2750, 950, 300] as const;
/** How long before the first place its drums begin, and in a game with teams, how long after it the big screen shows all of them, with who is in each. */
export const DRUMS_MS = 2600, TEAMS_AFTER_MS = 8000;
/** How long the end of a game is a player's alone, from the moment the winner is told, before the page asks or offers anything by itself: the fireworks are over by then. */
export const ENJOY_MS = 8000;
/** At the end of a battle nobody's place is told before: its map waits for the drums alone. */
export const MAP_END_MS = 3600;
/** The end is on, and somebody won something against somebody else: until when nobody is told who. A big screen's winner rises for a moment, and the phones wait for it. */
export const suspenseUntil = (view: View) =>
  view.phase === "podium" && view.battle?.land ? view.since + MAP_END_MS + (view.screens ? 400 : 0) : view.phase === "podium" && !isSolo(view) && (view.teams ?? view.top)?.some((one) => one.score) ? view.since + PLACES_MS[0] + (view.screens ? 400 : 0) : 0;

/** Until when the right answer is held back: with a big screen, which takes a breath before it, the phones do too. */
export const heldUntil = ({ phase, since, screens }: Pick<View, "phase" | "since" | "screens">) => (phase === "reveal" && screens ? since + HOLD_MS : 0);

/** Whether the answers are on show. Word that a question opens comes a little before it does, so that every screen shows them in the same moment. */
export const isShown = ({ phase, opensAt }: Pick<View, "phase" | "opensAt">, now: number) => phase === "reveal" || phase === "board" || (phase === "open" && now >= opensAt);

/** How something goes evenly over so many pixels in so many ms: a pixel at a time, at most 24 times a second, as in a film. Where such a step would be seen, over 4 pixels, it glides: that is fast, and soon over. */
export function paceOf(px: number, ms: number): string {
  const steps = Math.ceil(Math.min(px, (ms / 1000) * 24));
  return steps > 0 && px / steps <= 4 ? `steps(${steps})` : "linear";
}
