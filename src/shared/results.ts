import type { Country } from "./battle";
import type { Slide } from "./quiz";
import type { Text } from "./text";

export const KEPT_DAYS = 30;

/**
 * What a game played alone brings on the leaderboard, of the points that the same game brings with others: whoever plays alone can stop the clock, and has all the time to think or to look an answer up.
 * The pages say "half": their words change with it (words-online.ts, papers.ts).
 */
export const ALONE_COUNTS = 0.5;
export const countedAlone = (score: number) => Math.floor(score * ALONE_COUNTS);

/** A row of a quiz's public leaderboard: the name its player chose, the points, and how many right answers brought them. `alone`: in a game played alone, so the points are what it counts for. */
export interface Place { name: string; score: number; hits: number; alone: boolean }

/** One place among all who are on the leaderboards: the points of an account's rows there, added up, and the name it is shown under. `me`: of whoever asks, who sees it with the one just above and the one just below. */
export interface Rung { place: number; name: string; points: number; me: boolean }

/** A result as its own player sees it. */
export interface OwnResult extends Place { quizId: string; title: Text; place: number; until: number }

/** A finished game that its player played alone, as they alone see it. `quizId`: only while the quiz is public. */
export interface SoloGame { id: string; quizId: string | null; title: Text; score: number; hits: number; questions: number; at: number }

/** A quiz where people wait for others now. */
export interface OpenLobby { quizId: string; title: Text; waiting: number; startsAt: number; /** It is a game for this country's map. */ battle?: Country }

/** A quiz's questions, word for word, and what they bring. Results are only compared where all of it is the same. */
export const rulesOf = (slides: Slide[]) =>
  JSON.stringify(slides.flatMap((s) => (s.type === "question" ? [[s.points, s.seconds, s.text.ro, s.text.en, s.options.map((o) => [Boolean(o.correct), o.text.ro, o.text.en]), ...(s.typed ? [s.typed] : [])]] : [])));
