/**
 * Quizzes whose questions are drawn anew for each game: the general ones among the ready quizzes, and those that anyone puts together on the home page.
 * The second kind is in no list and nothing keeps it: all there is to it is its name, "random-20", "random-20-of-jk" (the parts of the Bible that people chose), "random-20-people" or "random-20-people-david".
 */
import { THEMES } from "./limits";
import { EVERY, type Part, partsIn } from "./parts";
import type { Text } from "./text";

const GENERAL = "rc-general-";
/** The fewest and the most questions that a name may ask for. */
const [FEWEST, MOST] = [5, 50];

/** What to draw from: all the ready questions, those of some parts of the Bible, of a theme, or of one book, person, event or topic. */
export interface Draw { count: number; about: string | null; parts?: readonly Part[] }
export const drawOf = (quizId: string): Draw | null => {
  const [, digits, about = null] = /^random-(\d{1,2})(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(quizId) ?? [];
  const count = Number(digits), [, letters] = /^of-([a-z]+)$/.exec(about ?? "") ?? [];
  if (letters) {
    const parts = partsIn(letters);
    return parts && parts.length < EVERY.length && parts.join("") === letters && count >= FEWEST && count <= MOST ? { count, about: null, parts } : null; // one name for each choice
  }
  return digits && quizId.length <= 100 && count >= FEWEST && count <= MOST && (!about || THEMES.some((theme) => theme !== "general" && (about === theme || about.startsWith(`${theme}-`)))) ? { count, about } : null;
};
export const drawName = ({ count, about, parts }: Draw) => `random-${count}${about ? `-${about}` : parts && parts.length < EVERY.length ? `-of-${EVERY.filter((part) => parts.includes(part)).join("")}` : ""}`;

export const isGeneral = (quizId: string) => quizId.startsWith(GENERAL);
/** Whether each game of it has other questions: then its results can't be compared, and it has no leaderboard. */
/** Whether it has a name that says what it is about. Of the other ones nothing is said: what they are from, and how many, is in the settings. */
export const isNamed = (quizId = "") => !isRandom(quizId) || Boolean(drawOf(quizId)?.about);
export const isRandom = (quizId: string) => isGeneral(quizId) || quizId.startsWith("random-");

/** What a ready quiz is about, as its id says it: "people-david" for rc-people-david-3. */
export const subjectIn = (quizId: string) => /^rc-(.+?)(?:-\d+)?$/.exec(quizId)?.[1] ?? null;

/** "20 de întrebări la întâmplare": as a quiz's name. `count`: null where there is no number of them, as in a battle for a map. */
export const drawTitle = (count: number | null, about: Text | null): Text => ({
  ro: count === null ? about?.ro ?? "Întrebări din toată Biblia" : `${about ? `${about.ro}: ` : ""}${count} ${count >= 20 ? "de " : ""}întrebări la întâmplare`,
  en: count === null ? about?.en ?? "Questions from the whole Bible" : `${about ? `${about.en}: ` : ""}${count} random questions`,
});
