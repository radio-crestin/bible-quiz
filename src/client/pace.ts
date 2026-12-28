import type { View } from "../shared/protocol";

/** The pace of a game that a big screen shows, in ms: the phones wait for it, and its sounds fall on it. */
export const HOLD_MS = 1330; // the breath between the last answer and the right one
/** When the places appear at the end: the first, the second, the third and, in teams, the fourth. */
export const PLACES_MS = [6000, 2750, 950, 300] as const;

/** Until when the right answer is held back: with a big screen, which takes a breath before it, the phones do too. */
export const heldUntil = ({ phase, since, screens }: Pick<View, "phase" | "since" | "screens">) => (phase === "reveal" && screens ? since + HOLD_MS : 0);

/** Whether the answers are on show. Word that a question opens comes a little before it does, so that every screen shows them in the same moment. */
export const isShown = ({ phase, opensAt }: Pick<View, "phase" | "opensAt">, now: number) => phase === "reveal" || phase === "board" || (phase === "open" && now >= opensAt);
