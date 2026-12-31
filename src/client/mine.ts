import type { OwnResult, SoloGame } from "../shared/results";
import { useState } from "preact/hooks";
import { Failed, LAST_NAME, type Me, type QuizCard, call, me, quizzes } from "./api";
import { store, useStore } from "./store";

/** This browser's results on the leaderboards. What says they are its own is a cookie that only the site reads: see src/worker/index.ts. */
const of = (quizId?: string) => `/api/results${quizId ? `?quiz=${encodeURIComponent(quizId)}` : ""}`;

/** Asked for when a player says yes to the leaderboard, and never before. */
export const keyFor = async (quizId: string) => (await call<{ key: string }>("POST", "/api/results/key", { quizId })).key;
export const myResults = (quizId?: string) => call<OwnResult[]>("GET", of(quizId));
export const removeResults = (quizId?: string) => call("DELETE", of(quizId));

/** What the account played alone. */
export const soloGames = () => call<SoloGame[]>("GET", "/api/me/alone");
export const removeSolo = (of: string, game?: string) => call("DELETE", `/api/me/alone?of=${of}${game ? `&game=${encodeURIComponent(game)}` : ""}`);

const TOP_NAME = "bq:top-name";
/** The name this person last chose for the leaderboard, in this browser and with this account or none. Only that one is ever put there without asking: the last name played with may have been meant for friends. */
export const topName = (): string | null => {
  const { of, name } = JSON.parse(localStorage.getItem(TOP_NAME) ?? "{}") as { of?: string; name?: string };
  return of === (me.value?.id ?? "") ? (name ?? null) : null;
};
export const keepTopName = (name: string) => localStorage.setItem(TOP_NAME, JSON.stringify({ of: me.value?.id ?? "", name }));

const TOP = "bq:top";
/** The name last played with in this browser: the next game begins with it, and so nobody types theirs each time. */
export const keepName = (name: string) => localStorage.setItem(LAST_NAME, name);
/** What stands in a name's box: what was typed, else the last name, else the account's. */
export function useName(first = "") {
  const who = useStore(me);
  const [typed, setTyped] = useState<string | null>(null);
  return [typed ?? (first || localStorage.getItem(LAST_NAME) || who?.name || ""), setTyped] as const;
}

const answered = () => ({ yes: true, no: false })[localStorage.getItem(TOP) ?? ""] ?? null;
const here = store<boolean | null>(answered());
/**
 * Whether this person wants to be on the online leaderboards. With an account only its own answer counts, and only this browser's without one:
 * on a computer that several people use, nobody is shown by somebody else's yes. null: never asked; undefined: not known yet.
 */
export function useOnTop(): boolean | null | undefined {
  const who = useStore(me), own = useStore(here);
  return who === undefined ? undefined : who ? who.onTop : own;
}
/** The same as it is at this moment: it may have been changed in another window, or on another device, since the page was drawn. */
export async function onTopNow(): Promise<boolean | null> {
  const who = await call<Me | null>("GET", "/api/me");
  me.set(who);
  here.set(answered());
  return who ? who.onTop : answered();
}
/** The answer, asked for once: kept with the account, or without one in this browser. */
export async function setOnTop(onTop: boolean) {
  const who = me.value;
  if (who) {
    await call("POST", `/api/me/top?of=${who.id}`, { onTop }).catch((e) => { throw e instanceof Failed && e.fault === "changed" ? new Failed("account") : e; });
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
