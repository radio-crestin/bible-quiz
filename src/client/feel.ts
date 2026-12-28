import type { View } from "../shared/protocol";

/**
 * What a player's phone lets them feel: one short tremble when a question appears, and one when they answer it.
 * Nothing on an iPhone, where a site has no way to do it: there the movement on the screen is all.
 */
const tremble = (what: "question" | "answer", which: string, ms: number) => {
  const key = `bq:felt:${what}`;
  if (localStorage.getItem(key) === which) return; // felt already, before a reload or a lost connection
  localStorage.setItem(key, which);
  // A page just opened again may not do it until it is touched, and says so in its log.
  if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
};

/** For each new view of the game. */
export function feelView(code: string, { phase, index, slide, me }: View) {
  if (!me) return;
  if (phase === "lobby") for (const what of ["question", "answer"]) localStorage.removeItem(`bq:felt:${what}`); // the next game counts its questions from the start
  if ((phase === "ready" || phase === "open") && slide?.type === "question") tremble("question", `${code} ${index}`, 45);
}
export const feelAnswer = (code: string, index: number) => tremble("answer", `${code} ${index}`, 25);
