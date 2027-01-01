import type { Ladder, Rung } from "../shared/rating";
import type { OwnResult, SoloGame } from "../shared/results";
import { useState } from "preact/hooks";
import { Failed, GIVEN, GUEST, LAST_NAME, type Me, SEEN_AS, type QuizCard, call, me, quizzes } from "./api";
import { funnyName } from "../shared/names";
import { store, useStore } from "./store";
import { lang } from "./words";

/** The account's results on the leaderboards, and those that this browser still has from before they belonged to accounts: src/worker/index.ts. */
const of = (quizId?: string) => `/api/results${quizId ? `?quiz=${encodeURIComponent(quizId)}` : ""}`;

/** For the account's result of an online game, under a name that stood beside the words that it is shown on the leaderboard. */
export const keyFor = async (quizId: string, name: string) => (await call<{ key: string }>("POST", "/api/results/key", { quizId, name })).key;
export const myResults = (quizId?: string) => call<OwnResult[]>("GET", of(quizId));
/** Where the account stands among all who play online. `from`: its rating before the last game, to tell who was passed since. */
export const myRank = (from?: number) => call<Ladder>("GET", `/api/me/rank${from === undefined ? "" : `?from=${from}`}`);
/** For an online game to move the account's rating at its end. */
export const ratedFor = async (code: string) => (await call<{ key: string }>("POST", "/api/me/rated", { code })).key;
/** For an online game to move the points of whoever has no account: the same key at each, so that they add up. */
export function guestKey(): string {
  const key = localStorage.getItem(GUEST) ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(GUEST, key);
  return key;
}
let claiming: Promise<void> | null = null;
/** Once there is an account, what was won and lost in this browser without one is its own. */
export const claimGuest = () => (claiming ??= (async () => {
  const guest = localStorage.getItem(GUEST);
  if (!guest || !me.value) return;
  await call("POST", `/api/me/rank?of=${me.value.id}`, { guest });
  if (localStorage.getItem(GUEST) === guest) localStorage.removeItem(GUEST);
})().finally(() => (claiming = null)));
me.watch(() => void (me.value && claimGuest().catch(() => {}))); // else the next page does it
/** The best of all, and this person among them. */
export const ranking = async () => (await claimGuest().catch(() => {}), call<Rung[]>("POST", "/api/ranking", { guest: (!me.value && localStorage.getItem(GUEST)) || undefined }));
/** What a page drawn for this account asks: another one may have signed in since, and then nothing is done. */
const asIts = (e: unknown) => { throw e instanceof Failed && e.fault === "changed" ? new Failed("account") : e; };
/** `by`: the account that the page was drawn for, if any. */
export const removeResults = (by: string | undefined, quizId?: string) => call("DELETE", `/api/results?${new URLSearchParams({ ...(by && { of: by }), ...(quizId && { quiz: quizId }) })}`).catch(asIts);

/** What the account played alone. */
export const soloGames = () => call<SoloGame[]>("GET", "/api/me/alone");
export const removeSolo = (of: string, game?: string) => call("DELETE", `/api/me/alone?of=${of}${game ? `&game=${encodeURIComponent(game)}` : ""}`).catch(asIts);

const TOP = "bq:top";
/** The name last played with in this browser: the next game begins with it, and so nobody types theirs each time. */
export const keepName = (name: string) => localStorage.setItem(LAST_NAME, name);
/** What stands in a name's box: what was typed, else the last name, else the account's. */
export function useName(first = "") {
  const who = useStore(me);
  const [typed, setTyped] = useState<string | null>(null);
  return [typed ?? (first || localStorage.getItem(LAST_NAME) || who?.name || ""), setTyped] as const;
}

/** What strangers see this browser's player as: the name that was written for them, or that an account has on the leaderboards, else one that the site gives. Never one that was typed for friends. Not for a leaderboard: what was written here stood beside other words. */
export function publicName(who: Me | null): string {
  const given = localStorage.getItem(GIVEN) ?? funnyName(lang.value);
  localStorage.setItem(GIVEN, given);
  return localStorage.getItem(SEEN_AS) ?? who?.topName ?? given;
}
export const keepPublicName = (name: string) => localStorage.setItem(SEEN_AS, name);

const answered = () => ({ yes: true, no: false })[localStorage.getItem(TOP) ?? ""] ?? null;
const here = store<boolean | null>(answered());
/** Whether the first account after a no in this browser was told of it. */
const TOLD = "bq:top-told";
/** Before accounts were on the leaderboards by themselves, somebody said no in this browser: the first account that comes after it, and never had a name there, is theirs, and stays off. The next one may be somebody else's. */
const saidNo = ({ onTop, topName }: Me) => onTop === null && topName === null && answered() === false && !localStorage.getItem(TOLD);
let telling = false;
me.watch(() => {
  if (telling || !me.value || !saidNo(me.value)) return;
  telling = true;
  void setOnTop(false).then(() => localStorage.setItem(TOLD, "1"), () => {}).finally(() => (telling = false)); // else the next page tells it
});
const isOn = (who: Me | null) => (who ? (who.onTop ?? !saidNo(who)) : answered() !== false);
/**
 * Whether this person is shown. With an account: on the online leaderboards, unless they took themselves off. Without one there is no place there for them,
 * and it says only whether the others in an online game see their name. undefined: not known yet who they are.
 */
export function useOnTop(): boolean | undefined {
  const who = useStore(me);
  useStore(here);
  return who === undefined ? undefined : isOn(who);
}
/** The same as it is at this moment: it may have been changed in another window, or on another device, since the page was drawn. */
export async function onTopNow(): Promise<boolean> {
  const who = await call<Me | null>("GET", "/api/me");
  me.set(who);
  here.set(answered());
  return isOn(who);
}
/** Kept with the account, or without one in this browser. Off, an account's results leave the leaderboards at once. */
export async function setOnTop(onTop: boolean) {
  const who = me.value;
  if (who) {
    await call("POST", `/api/me/top?of=${who.id}`, { onTop }).catch(asIts);
    return me.set({ ...who, onTop });
  }
  localStorage.setItem(TOP, onTop ? "yes" : "no");
  here.set(onTop);
}

/** The quizzes played to their end in this browser. Only it knows them: the server is asked for the whole list, and never told what is left out. */
const PLAYED = "bq:quizzes";
const done = (): string[] => JSON.parse(localStorage.getItem(PLAYED) ?? "[]");
export const keepPlayed = (id: string) => done().includes(id) || localStorage.setItem(PLAYED, JSON.stringify([...done(), id]));

export const FEW = 5;
/** Some public quizzes that were not played here yet, at random: FEW of them, or as many as are left. */
export async function notPlayed(from: Pick<typeof quizzes, "order" | "some"> = quizzes): Promise<QuizCard[]> {
  const { ids, some } = await from.order({ sort: "mixed", count: 24 }), played = new Set(done());
  const left = ids.filter((id) => !played.has(id)).slice(0, FEW);
  const here = left.flatMap((id) => some.find((q) => q.id === id) ?? []);
  return here.length === left.length ? here : from.some(left); // whoever has played nearly all of them finds the rest further down the list
}
