import { drawOf } from "./random";

/** Subjects with the same picture as another one: the book of Daniel is about Daniel. */
const SAME: Record<string, string> = {
  "books-daniel": "people-daniel", "books-esther": "people-esther", "books-ezekiel": "people-ezekiel", "books-ezra": "people-ezra", "books-hosea": "people-hosea", "books-isaiah": "people-isaiah",
  "books-jeremiah": "people-jeremiah", "books-job": "people-job", "books-joshua": "people-joshua", "books-nehemiah": "people-nehemiah", "books-titus": "people-titus",
  "events-absalom-revolt": "people-absalom", "events-flood": "people-noah", "events-walls-rebuilt": "people-nehemiah", "people-queen-of-sheba": "books-1-kings",
};
/** Quizzes that somebody made and the site shows off: each has a picture of its own. */
export const MADE: Record<string, string> = { "2676db85-65b3-405b-b671-0a9077bb9b10": "made-new-year" };
const about = (quizId: string) => {
  const own = drawOf(quizId); // put together on the home page: about one subject, or many
  return !own ? quizId.replace(/^rc-/, "").replace(/-\d+$/, "") : own.about?.includes("-") ? own.about : "general-mixed";
};
/** The name of a quiz's picture, from its id: rc-people-moses-3 is about people-moses. Each of those from ebiblia.pro (eb-…) has one of its own. A quiz that somebody made has none by that name, but for those in MADE. */
export const subjectOf = (quizId: string) => MADE[quizId] ?? SAME[about(quizId)] ?? about(quizId);
