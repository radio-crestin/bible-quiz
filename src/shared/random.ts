/**
 * Quizzes whose questions are drawn anew for each game: the general ones among the ready quizzes, and those that anyone puts together on the home page.
 * The second kind is in no list and nothing keeps it: all there is to it is its name, "random-20", "random-20-people" or "random-20-people-david".
 */
import { THEMES } from "./limits";
import type { Text } from "./text";

const GENERAL = "rc-general-";
/** How many questions people choose from, and the most and fewest that a name may ask for. */
export const COUNTS = [10, 15, 20, 30, 40] as const;
const [FEWEST, MOST] = [5, 50];

/** What to draw from: all the ready questions, those of a theme, or of one book, person, event or topic. */
export interface Draw { count: number; about: string | null }
export const drawOf = (quizId: string): Draw | null => {
  const [, digits, about = null] = /^random-(\d{1,2})(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(quizId) ?? [];
  const count = Number(digits);
  return digits && quizId.length <= 100 && count >= FEWEST && count <= MOST && (!about || THEMES.some((theme) => theme !== "general" && (about === theme || about.startsWith(`${theme}-`)))) ? { count, about } : null;
};
export const drawName = ({ count, about }: Draw) => `random-${count}${about ? `-${about}` : ""}`;

export const isGeneral = (quizId: string) => quizId.startsWith(GENERAL);
/** Whether each game of it has other questions: then its results can't be compared, and it has no leaderboard. */
export const isRandom = (quizId: string) => isGeneral(quizId) || quizId.startsWith("random-");

/** What a ready quiz is about, as its id says it: "people-david" for rc-people-david-3. */
export const subjectIn = (quizId: string) => /^rc-(.+?)(?:-\d+)?$/.exec(quizId)?.[1] ?? null;

/** "20 de întrebări la întâmplare": as a quiz's name. */
export const drawTitle = (count: number, about: Text | null): Text => ({
  ro: `${about ? `${about.ro}: ` : ""}${count} ${count >= 20 ? "de " : ""}întrebări la întâmplare`,
  en: `${about ? `${about.en}: ` : ""}${count} random questions`,
});
