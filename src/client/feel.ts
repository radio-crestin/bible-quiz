import type { View } from "../shared/protocol";

/**
 * What a player's phone lets them feel: one short tremble when a question appears, one when they answer it, and one when the host puts them in another team.
 * Nothing on an iPhone, where a site has no way to do it: there the movement on the screen is all, except in the app, which gives the page one (app/ios).
 */
const tremble = (what: "question" | "answer" | "moved", which: string, ms: number) => {
  const key = `bq:felt:${what}`;
  if (localStorage.getItem(key) === which) return false; // felt already, before a reload or a lost connection
  localStorage.setItem(key, which);
  // A page just opened again may not do it until it is touched, and says so in its log.
  if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
  return true;
};

/** The drums before the winner is told, felt faster and faster, for so long; then one long stroke. */
export function drum(ms: number) {
  const beats: number[] = [];
  for (let at = 0, wait = 260; at < ms - 200; at += 40 + wait, wait = Math.max(40, wait * 0.84)) beats.push(40, Math.round(wait));
  if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.([...beats, 400]);
}

/** For each new view of the game. */
export function feelView(code: string, { phase, index, slide, me }: View) {
  if (!me) return;
  if (phase === "lobby") for (const what of ["question", "answer"]) localStorage.removeItem(`bq:felt:${what}`); // the next game counts its questions from the start
  if ((phase === "ready" || phase === "open") && slide?.type === "question") tremble("question", `${code} ${index}`, 45);
}
export const feelAnswer = (code: string, index: number) => tremble("answer", `${code} ${index}`, 25);
/** Whether it is news: true only once for each time they were moved. */
export const feelMoved = (code: string, at: number) => tremble("moved", `${code} ${at}`, 60);
/** In a battle: somebody attacks this player, or has just taken something of theirs. */
export const feelHit = (lost: boolean) => void (navigator.userActivation?.hasBeenActive !== false && navigator.vibrate?.(lost ? [40, 50, 40] : 60));
