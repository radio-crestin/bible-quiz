import { z } from "zod";
import { LIMITS, type Question, type Slide, warmUpQuestion } from "./quiz";

/** A domain's own set of warm-up questions, for the lobby of every quiz that has none of its own: only its owner writes them and turns them on. `version`: how often they were changed. */
export interface WarmUp { on: boolean; questions: Question[]; version: number }

/** As the owner sends them. */
export const warmUpSchema = z.object({ on: z.boolean(), questions: z.array(warmUpQuestion).max(LIMITS.warmUpSet), version: z.number().int().min(0) });

/** A question's words in each language, whatever its capitals, accents and punctuation. */
const words = (q: Question) => Object.entries(q.text).map(([lang, text]) => `${lang} ${text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`).filter((s) => !s.endsWith(" "));

/** Those that the game itself doesn't ask: the warm-up tells the right answer, which would give points away. The same words in one language are enough. */
export function notAsked(warmUp: Question[], slides: Slide[]): Question[] {
  const asked = new Set(slides.flatMap((s) => (s.type === "question" ? words(s) : [])));
  return warmUp.filter((q) => !words(q).some((w) => asked.has(w)));
}
