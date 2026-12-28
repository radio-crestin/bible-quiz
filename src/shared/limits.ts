/** Apart from quiz.ts, so that the pages can read them without the schema's code. */
export const FORMAT = "bible-quiz/1";
export const LIMITS = { slides: 100, options: 4, title: 80, question: 240, option: 90, body: 600, bytes: 250_000, keywords: 12, keyword: 40 };
/** What a ready quiz is about, for the buttons above the public list. */
export const THEMES = ["books", "people", "events", "topics"] as const;
