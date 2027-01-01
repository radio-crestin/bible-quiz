import type { Question } from "./quiz";
import { type Lang, type Text, pick } from "./text";

/** How long people need for the words on their screens. */

const WORD_MS = 450; // 133 words a minute: calm reading, also for children, and from the back of a hall
const THINK_S = 11; // and to think, once they have read
const HARD_S = 9; // and so much more where nobody knows it: a question that half of them get right has half of that
const TYPE_S = 10; // and to write an answer of their own on a phone
/** A question is open for no less and no more than this, in seconds, unless its maker gave it a time of their own. */
export const [SHORTEST, LONGEST] = [15, 75];
/** How many get a question right, of those that nothing is known about. */
export const USUAL_EASE = 0.65;
export const LANGS: readonly Lang[] = ["ro", "en"];

/** "s-a" is one word, "1:3" two, and a mark that stands alone is none. */
export const wordsIn = (texts: Text[], lang: Lang): number => texts.reduce((n, text) => n + (pick(text, lang).match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0), 0);

/** Time to read these words, in the longer one of `langs`, those on the screens. Nothing is added, and there is no limit: that is for who asks. */
export const readingMs = (texts: Text[], langs = LANGS): number => WORD_MS * Math.max(...langs.map((lang) => wordsIn(texts, lang)));

/** How long a question is open, in seconds: the time its maker chose or, by itself, what the words of it and of its options take; what they write themselves takes longer than a press, and a hard one longer than an easy one. `ease`: how many get it right, from 0 to 1. */
export const secondsFor = ({ seconds, text, options, typed }: Pick<Question, "seconds" | "text" | "options" | "typed">, langs = LANGS, ease = USUAL_EASE): number =>
  seconds ?? Math.min(LONGEST, Math.max(SHORTEST, Math.round(THINK_S + HARD_S * (1 - ease) + (typed ? TYPE_S : 0) + readingMs([text, ...(typed ? [] : options.map((o) => o.text))], langs) / 1000)));
