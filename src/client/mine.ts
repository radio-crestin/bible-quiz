import type { OwnResult } from "../shared/results";
import { call } from "./api";

/** This browser's results on the leaderboards. What says they are its own is a cookie that only the site reads: see src/worker/index.ts. */
const of = (quizId?: string) => `/api/results${quizId ? `?quiz=${encodeURIComponent(quizId)}` : ""}`;

/** Asked for when a player says yes to the leaderboard, and never before. */
export const keyFor = async (quizId: string) => (await call<{ key: string }>("POST", "/api/results/key", { quizId })).key;
export const myResults = (quizId?: string) => call<OwnResult[]>("GET", of(quizId));
export const removeResults = (quizId?: string) => call("DELETE", of(quizId));
