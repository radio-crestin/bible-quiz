import type { Slide } from "./quiz";
import type { Text } from "./text";

export const KEPT_DAYS = 30;
/** What a browser makes to prove later that a result is its own: 18 random bytes. */
export const RESULT_KEY = /^[\w-]{24}$/;

/** A row of a quiz's public leaderboard: a nickname the site made, the points, and how many right answers brought them. */
export interface Place { name: string; score: number; hits: number }

/** A result as its own player sees it. */
export interface OwnResult extends Place { quizId: string; title: Text; place: number; until: number }

/** A quiz where people wait for others now. */
export interface OpenLobby { quizId: string; title: Text; waiting: number; startsAt: number }

/** All that decides how many points a quiz can bring. Results are only compared where it is the same. */
export const rulesOf = (slides: Slide[]) =>
  JSON.stringify(slides.flatMap((s) => (s.type === "question" ? [[s.points, s.seconds, s.options.map((o) => Boolean(o.correct))]] : [])));
