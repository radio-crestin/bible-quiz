import type { Slide } from "./quiz";
import type { Text } from "./text";

export const KEPT_DAYS = 30;
/** What the site gives a browser for one quiz, for a result there to be its own: see `keyFor` in src/worker/index.ts. */
export const RESULT_KEY = /^[0-9a-f]{64}$/;

/** A row of a quiz's public leaderboard: the name its player chose, the points, and how many right answers brought them. */
export interface Place { name: string; score: number; hits: number }

/** A result as its own player sees it. */
export interface OwnResult extends Place { quizId: string; title: Text; place: number; until: number }

/** A quiz where people wait for others now. */
export interface OpenLobby { quizId: string; title: Text; waiting: number; startsAt: number }

/** A quiz's questions, word for word, and what they bring. Results are only compared where all of it is the same. */
export const rulesOf = (slides: Slide[]) =>
  JSON.stringify(slides.flatMap((s) => (s.type === "question" ? [[s.points, s.seconds, s.text.ro, s.text.en, s.options.map((o) => [Boolean(o.correct), o.text.ro, o.text.en])]] : [])));
