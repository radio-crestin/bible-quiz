import type { News } from "../shared/battle";
import type { View } from "../shared/protocol";

/**
 * What a player's phone lets them feel: one short tremble when a question appears, one when they answer it, and one when the host puts them in another team; in a battle, what happens to them on the map.
 * Nothing on an iPhone, where a site has no way to do it: there the movement on the screen is all, except in the app, which has strokes of its own for it (app/strokes.ts).
 */
const tremble = (what: "question" | "answer" | "moved" | "map", which: string, ms: number | number[]) => {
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
export function feelView(code: string, { phase, index, slide, me, battle, since }: View) {
  if (!me) return;
  if (phase === "lobby") for (const what of ["question", "answer"]) localStorage.removeItem(`bq:felt:${what}`); // the next game counts its questions from the start
  if ((phase === "ready" || phase === "open") && slide?.type === "question") tremble("question", `${code} ${index}`, 45);
  const hit = phase === "map" && me.team !== undefined ? hitOf(battle?.news ?? [], me.team) : undefined;
  if (hit) tremble("map", `${code} ${since}`, hit);
}
export const feelAnswer = (code: string, index: number) => tremble("answer", `${code} ${index}`, 25);
/** Whether it is news: true only once for each time they were moved. */
export const feelMoved = (code: string, at: number) => tremble("moved", `${code} ${at}`, 60);
/**
 * In a battle, what has just happened to this player's own side on the map, each felt differently: two light strokes for a region won, one long dull one for a region lost, and a tower comes down stone by stone, harder for whoever it belongs to.
 * So many ms on, off, on and so forth. Of what is between the others nothing is felt.
 */
const HITS: Partial<Record<News["what"], { ours?: number[]; theirs?: number[] }>> = {
  attack: { theirs: [60] },
  base: { ours: [25, 95, 25, 95, 45] },
  won: { ours: [30, 50, 60] },
  took: { ours: [30, 50, 60], theirs: [220] },
  rebuilt: { ours: [25, 70, 45] },
  held: { ours: [30] },
  tower: { ours: [35, 45, 25, 45, 90], theirs: [80, 40, 50, 40, 35, 40, 170] },
  fell: { ours: [50, 60, 50, 60, 50, 60, 260], theirs: [120, 50, 90, 50, 60, 50, 400] },
};
export const hitOf = (news: readonly News[], mine: number): number[] | undefined => news.map(({ what, side, of }) => (side === mine ? HITS[what]?.ours : of === mine ? HITS[what]?.theirs : undefined)).find(Boolean);
