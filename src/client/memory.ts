import { type Memory, NEW, type Taste, dayOf, dueIn, isOurs, kept, levelAfter, seenIn, together, withAnswer } from "../shared/memory";
import type { View } from "../shared/protocol";
import { call, me } from "./api";

/** What this browser's player got right and wrong, for their own next questions. With an account it goes along to their other devices. Nobody else is told: not the others in a game, nor its host. */
const KEPT = "bq:memory";
/** `of`: the account that it belongs to, or null while nobody was signed in. `game`: what was answered in the one that is on. */
interface Here extends Memory { of: string | null; game?: { key: string; last: number; right: number; asked: number; missed: number }; sent?: number }
const here = (): Here => ({ of: null, ...NEW, ...JSON.parse(localStorage.getItem(KEPT) ?? "{}") });
const keep = (what: Here) => localStorage.setItem(KEPT, JSON.stringify(what));

/** For whoever opens a game. With others only what they had lately is told, and the questions are not harder or easier than usual: they are everybody's. */
export function tasteFor(alone: boolean, now = Date.now()): Taste {
  const { level, known } = here(), day = dayOf(now);
  return alone ? { level, seen: seenIn(known, day), missed: dueIn(known, day).slice(0, 12) } : { level: NEW.level, seen: Object.keys(known).slice(0, 1000), missed: [] };
}

/** For whoever opens a lobby online, where often nobody else comes: as hard as they like it, but none that they missed before, as others would then play against somebody who was told the answer. */
export const tasteOnline = (): Taste => ({ ...tasteFor(true), missed: [] });

/** For each new view of a game: the answer, once it is told, and at the end how hard the next ones should be. */
export function rememberView({ code, phase, index, slide, me: player }: View, now = Date.now()) {
  if (!player) return;
  const all = here();
  if (phase === "lobby" && all.game?.key === code) return keep({ ...all, game: undefined }); // the next game counts its questions from the start
  if (phase === "reveal" && slide?.id && player.result && !player.result.watched && !slide.typed && isOurs(slide.id)) { // not one that a battle asked of others, or for its number alone
    const game = all.game?.key === code ? all.game : { key: code, last: -1, right: 0, asked: 0, missed: 0 }, { right, answered, close } = player.result;
    if (game.last >= index || (!answered && player.solo !== true)) return; // told already; or, among others, they may just have been away
    const known = close ? all.known : kept(withAnswer(all.known, slide.id, right, dayOf(now))); // near a number is neither
    keep({ ...all, at: now, known, game: { key: code, last: index, right: game.right + Number(right), asked: game.asked + 1, missed: game.missed + Number(!right && !close) } });
  }
}
/** Once a game is over: its last word on the level, once. How the next one will be, or null where there is nothing to say. */
export function endOf(code: string): { harder: number; missed: number } | null {
  const all = here(), { game } = all;
  if (!game || game.key !== code || !game.asked) return null;
  const level = levelAfter(all.level, game.right, game.asked);
  keep({ ...all, level, game: undefined });
  void share();
  return { harder: Math.sign(level - all.level), missed: game.missed };
}

/** Puts this browser's and the account's together. What belongs to another account is left behind: it is with that one already. */
export async function share() {
  const who = me.value?.id;
  if (!who) return;
  const all = here(), mine = all.of === null || all.of === who ? all : { ...here(), ...NEW, of: who, game: undefined };
  if (mine.of === who && mine.sent === mine.at && mine.at) return; // nothing new since
  const told = await call<Memory>("POST", `/api/me/memory?of=${who}`, { level: mine.level, at: mine.at, known: mine.known }).catch(() => null); // the next time, then
  if (!told || me.value?.id !== who) return;
  const now = here(), both = now.of === mine.of || now.of === null ? together(now, told) : told;
  keep({ ...both, of: who, game: now.game, sent: both.at });
}
/** Signed out: what they know is theirs, and with their account. */
export const forget = () => here().of !== null && localStorage.removeItem(KEPT);
