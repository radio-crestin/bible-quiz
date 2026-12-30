import { drawOf } from "../shared/random";

/** Subjects with the same picture as another one: the book of Daniel is about Daniel. */
const SAME: Record<string, string> = {
  "books-daniel": "people-daniel", "books-esther": "people-esther", "books-ezekiel": "people-ezekiel", "books-ezra": "people-ezra", "books-hosea": "people-hosea", "books-isaiah": "people-isaiah",
  "books-jeremiah": "people-jeremiah", "books-job": "people-job", "books-joshua": "people-joshua", "books-nehemiah": "people-nehemiah", "books-titus": "people-titus",
  "events-absalom-revolt": "people-absalom", "events-flood": "people-noah", "events-walls-rebuilt": "people-nehemiah",
  // The first quizzes, written by hand.
  beginnings: "events-creation", patriarchs: "people-abraham", exodus: "events-exodus", "judges-ruth": "books-ruth", "david-solomon": "people-david", prophets: "topics-prophets",
  christmas: "events-nativity", "miracles-parables": "topics-miracles-of-jesus", easter: "events-resurrection", "acts-paul": "events-pauls-journeys",
};
const about = (quizId: string) => {
  const own = drawOf(quizId); // put together on the home page: about one subject, or many
  return !own ? quizId.replace(/^rc-/, "").replace(/-\d+$/, "") : own.about?.includes("-") ? own.about : "general-mixed";
};
/** The name of a quiz's picture, from its id: rc-people-moses-3 is about people-moses. A quiz that somebody made has none by that name. */
export const subjectOf = (quizId: string) => SAME[about(quizId)] ?? about(quizId);
