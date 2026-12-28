import type { OwnResult } from "../shared/results";
import { call } from "./api";

/**
 * What makes a leaderboard result this browser's own: a random key for each quiz, made when its player agrees to be on the board.
 * The server keeps only its hash, so nobody else can tell whose a result is, or that two of them are the same person's.
 */
const KEYS = "bq:results";
const keys = (): Record<string, string> => JSON.parse(localStorage.getItem(KEYS) ?? "{}");

export function keyFor(quizId: string): string {
  const all = keys();
  if (!all[quizId]) {
    all[quizId] = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, "-").replace(/\//g, "_");
    localStorage.setItem(KEYS, JSON.stringify(all));
  }
  return all[quizId];
}

export async function myResults(quizId?: string): Promise<OwnResult[]> {
  const mine = Object.entries(keys()).filter(([id]) => !quizId || id === quizId);
  return mine.length ? call<OwnResult[]>("POST", "/api/results", { mine }) : [];
}

export async function removeResults(quizId?: string) {
  await call("DELETE", "/api/results", { mine: Object.entries(keys()).filter(([id]) => !quizId || id === quizId) });
}
