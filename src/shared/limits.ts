/** Apart from quiz.ts, so that the pages can read them without the schema's code. */
export const FORMAT = "bible-quiz/1";
/** Answers with more letters than this, all together, get more of a phone's height. */
export const WORDY = 160;
export const LIMITS = { slides: 100, options: 4, title: 80, question: 240, option: 120, body: 600, explanation: 400, report: 200, opinion: 300, why: 300, note: 2000, bytes: 250_000, points: 5000, keywords: 12, keyword: 40, tags: 12, warmUp: 20, warmUpSet: 100 };
/** What a ready quiz is about, for the buttons above the public list. "general": nothing in particular, and other questions each time (random.ts). The last one: what people made here of our questions, whatever it is about. */
export const MADE = "made";
export const THEMES = ["general", "books", "people", "events", "topics", MADE] as const;
/** Played to the end this many times, a quiz can be told to be hard: one bad game says little. */
export const TELLING = 5;
/** The most questions that are chosen for a quiz described in words: src/worker/choose.ts. */
export const MOST_CHOSEN = 40;
/** The most quizzes a day that an owner may let somebody describe. */
export const MOST_SEARCHES = 500;
/** What kind of thing a question asks for. */
export const CATEGORIES = ["people", "places", "events", "things", "numbers", "words", "teaching", "prophecy", "worship", "books"] as const;
/** Where the ready questions come from, and the licence they are under. */
export const RESURSE_CRESTINE = {
  name: "Resurse Creștine",
  url: "https://biblia.resursecrestine.ro/intrebari-concurs-biblic",
  license: { name: "CC BY-NC-SA 3.0", url: "https://creativecommons.org/licenses/by-nc-sa/3.0/" },
};
/** The second place they come from. It names no licence. */
export const EBIBLIA = { name: "ebiblia.pro", url: "https://ebiblia.pro/#quiz" };
/** Whether this address (a host, with or without its port) is eBiblia's own site: concurs.ebiblia.pro, or ebiblia.localhost on this machine. They want no footer there, so the account page has its links; nor where the questions are from, which the terms say for all of them, as their licence asks (papers.ts). */
export const isEbibliaSite = (host: string) => /(^|\.)ebiblia\.(pro|localhost)$/.test(host.replace(/:\d+$/, ""));
/** The most a right answer earns, where the quiz does not say. */
export const USUAL_POINTS = 1000;
/** How files from before said it. */
export const POINTS_ONCE = { normal: USUAL_POINTS, double: 2 * USUAL_POINTS, none: 0 };

/** 1000, also written 1.000, 1,000 or 1 000. */
export const whole = (cell: string) => {
  const digits = /^\d{1,3}([.,\s]\d{3})+$/.test(cell) ? cell.replace(/\D/g, "") : cell;
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
};
