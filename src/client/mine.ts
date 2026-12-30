import type { OwnResult } from "../shared/results";
import { useState } from "preact/hooks";
import { Failed, type QuizCard, call, me, quizzes } from "./api";
import { store, useStore } from "./store";

/** This browser's results on the leaderboards. What says they are its own is a cookie that only the site reads: see src/worker/index.ts. */
const of = (quizId?: string) => `/api/results${quizId ? `?quiz=${encodeURIComponent(quizId)}` : ""}`;

/** Asked for when a player says yes to the leaderboard, and never before. */
export const keyFor = async (quizId: string) => (await call<{ key: string }>("POST", "/api/results/key", { quizId })).key;
export const myResults = (quizId?: string) => call<OwnResult[]>("GET", of(quizId));
export const removeResults = (quizId?: string) => call("DELETE", of(quizId));

const NAME = "bq:name", TOP = "bq:top";
/** The name last played with in this browser: the next game begins with it, and so nobody types theirs each time. */
export const keepName = (name: string) => localStorage.setItem(NAME, name);
/** What stands in a name's box: what was typed, else the last name, else the account's. */
export function useName(first = "") {
  const who = useStore(me);
  const [typed, setTyped] = useState<string | null>(null);
  return [typed ?? (first || localStorage.getItem(NAME) || who?.name || ""), setTyped] as const;
}

const kept = localStorage.getItem(TOP);
const here = store<boolean | null>(kept === null ? null : kept === "yes");
/** Whether this person wants to be on the online leaderboards: the account's answer, or without one this browser's. null: never asked; undefined: not known yet. */
export function useOnTop(): boolean | null | undefined {
  const who = useStore(me), own = useStore(here);
  return who === undefined ? undefined : (who?.onTop ?? own);
}
/** Asked once: kept with the account, if there is one, and in this browser. The account comes first, or it would go on saying the old answer. */
export async function setOnTop(onTop: boolean) {
  const who = me.value;
  if (who) {
    await call("POST", `/api/me/top?of=${who.id}`, { onTop }).catch((e) => { throw e instanceof Failed && e.fault === "changed" ? new Failed("account") : e; });
    me.set({ ...who, onTop });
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
