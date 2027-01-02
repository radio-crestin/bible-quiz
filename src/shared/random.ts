/**
 * Quizzes whose questions are drawn anew for each game: the general ones among the ready quizzes, and those that anyone puts together on the home page.
 * The second kind is in no list and nothing keeps it: all there is to it is its name, "random-20", "random-20-of-jk" (the parts of the Bible that people chose), "random-20-at-13" or "random-20-of-jk-at-13" (only easy and hard ones), "random-20-people" or "random-20-people-david".
 */
import { THEMES } from "./limits";
import { EVERY, type Part, partsIn } from "./parts";
import { LEVELS, type Level, levelsIn } from "./ranks";
import type { Text } from "./text";

const GENERAL = "rc-general-";
/** The fewest and the most questions that a name may ask for. */
const [FEWEST, MOST] = [5, 50];

/** What to draw from: all the ready questions, those of some parts of the Bible or as hard as people chose, of a theme, or of one book, person, event or topic. */
export interface Draw { count: number; about: string | null; parts?: readonly Part[]; levels?: readonly Level[] }
export const drawOf = (quizId: string): Draw | null => {
  const [, digits, about = null] = /^random-(\d{1,2})(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(quizId) ?? [];
  const count = Number(digits), chosen = /^(?:of-([a-z]+))?(?:(?:^|-)at-([0-9]+))?$/.exec(about ?? "");
  if (about && chosen) {
    const [, letters, hard] = chosen, parts = letters ? partsIn(letters) : undefined, levels = hard ? levelsIn(hard) : undefined;
    const fits = (!parts || (parts.length < EVERY.length && parts.join("") === letters)) && (!levels || (levels.length < LEVELS.length && levels.join("") === hard)); // one name for each choice
    return parts !== null && levels !== null && fits && count >= FEWEST && count <= MOST ? { count, about: null, ...(parts && { parts }), ...(levels && { levels }) } : null;
  }
  return digits && quizId.length <= 100 && count >= FEWEST && count <= MOST && (!about || THEMES.some((theme) => theme !== "general" && (about === theme || about.startsWith(`${theme}-`)))) ? { count, about } : null;
};
export const drawName = ({ count, about, parts, levels }: Draw) => {
  const of = !about && parts && parts.length < EVERY.length ? `-of-${EVERY.filter((part) => parts.includes(part)).join("")}` : "", at = !about && levels && levels.length < LEVELS.length ? `-at-${LEVELS.filter((level) => levels.includes(level)).join("")}` : "";
  return `random-${count}${about ? `-${about}` : of + at}`;
};

export const isGeneral = (quizId: string) => quizId.startsWith(GENERAL);
/** Whether each game of it has other questions: then its results can't be compared, and it has no leaderboard. */
/** Whether it has a name that says what it is about. Of the other ones nothing is said: what they are from, and how many, is in the settings. */
export const isNamed = (quizId = "") => !isRandom(quizId) || Boolean(drawOf(quizId)?.about);
export const isRandom = (quizId: string) => isGeneral(quizId) || quizId.startsWith("random-");

/** What a ready quiz is about, as its id says it: "people-david" for rc-people-david-3. */
export const subjectIn = (quizId: string) => /^rc-(.+?)(?:-\d+)?$/.exec(quizId)?.[1] ?? null;

const HARD: Record<Level, Text> = { 1: { ro: "ușoare", en: "easy" }, 2: { ro: "medii", en: "medium" }, 3: { ro: "grele", en: "hard" } };
/** "20 de întrebări la întâmplare", or "15 întrebări ușoare și medii la întâmplare": as a quiz's name. `count`: null where there is no number of them, as in a battle for a map. */
export const drawTitle = (count: number | null, about: Text | null, levels: readonly Level[] = LEVELS): Text => {
  const only = levels.length < LEVELS.length, ro = only ? ` ${levels.map((one) => HARD[one].ro).join(" și ")}` : "", en = only ? `${levels.map((one) => HARD[one].en).join(" and ")} ` : "";
  if (count === null) return about ? { ro: only ? `${about.ro}: întrebări${ro}` : about.ro, en: only ? `${about.en}: ${en}questions` : about.en } : { ro: `Întrebări${ro} din toată Biblia`, en: only ? `${en[0]!.toUpperCase()}${en.slice(1)}questions from the whole Bible` : "Questions from the whole Bible" };
  return { ro: `${about ? `${about.ro}: ` : ""}${count} ${count >= 20 ? "de " : ""}întrebări${ro} la întâmplare`, en: `${about ? `${about.en}: ` : ""}${count} random ${en}questions` };
};
