import type { Quiz, Slide } from "./quiz";
import { filled, pick } from "./text";
import { bare, numberOf } from "./typed";

export type Problem = "title" | "empty" | "text" | "options" | "correct" | "answer" | "video" | "file"; // `file`: one that could not be made ready, which only the site knows

/** What keeps one slide from being played. Options left empty are allowed: they are not shown. */
export function slideProblems(slide: Slide): Problem[] {
  const found: Problem[] = [];
  if (slide.type === "video") return slide.media ? [] : ["video"];
  if (!filled(slide.text)) found.push("text");
  if (slide.type === "question") {
    const shown = slide.options.filter((o) => filled(o.text));
    if (slide.typed) {
      if (slide.typed === "number" ? numberOf(slide) === null : !shown.some((o) => bare(pick(o.text, "ro")) || bare(pick(o.text, "en")))) found.push("answer");
    } else if (shown.length < 2) found.push("options");
    else if (!shown.some((o) => o.correct) || slide.options.some((o) => o.correct && !filled(o.text))) found.push("correct");
  }
  return found;
}

/** What keeps a quiz from being played: `slide` is its number from 0, or null for the quiz itself. */
export function quizProblems(quiz: Quiz): { slide: number | null; problem: Problem }[] {
  const found: { slide: number | null; problem: Problem }[] = [];
  if (!filled(quiz.title)) found.push({ slide: null, problem: "title" });
  if (!quiz.slides.some((s) => s.type === "question")) found.push({ slide: null, problem: "empty" });
  quiz.slides.forEach((s, slide) => found.push(...slideProblems(s).map((problem) => ({ slide, problem }))));
  return found;
}

/** The slides as they are played: without the options left empty. */
export const playable = (quiz: Pick<Quiz, "slides">): Slide[] =>
  quiz.slides.map((s) => (s.type === "question" ? { ...s, options: s.options.filter((o) => filled(o.text)) } : s));

/** A question as it is added: only its time or points may have been set. */
export const isBlank = (s: Slide) => s.type === "question" && !filled(s.text) && !filled(s.reference) && !s.explanation && !s.media && !s.options.some((o) => filled(o.text) || o.correct);
/** Nothing is written in the quiz yet: a file that comes in replaces nothing. */
export const isEmpty = (q: Quiz) => !filled(q.title) && !filled(q.description) && !q.source && !q.warmUp && q.slides.every(isBlank);
