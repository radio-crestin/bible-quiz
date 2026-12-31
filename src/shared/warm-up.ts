import { z } from "zod";
import { slideProblems } from "./check";
import { LIMITS, type Question, question } from "./quiz";
import type { Text } from "./text";

/** The questions that every game on a domain begins with, before the quiz's own: only its owner writes them and turns them on. `version`: how often they were changed. */
export interface WarmUp { on: boolean; questions: Question[]; version: number }

/** As the owner sends them. A question is complete, or it would stop a game, and has only words. */
export const warmUpSchema = z.object({
  on: z.boolean(),
  questions: z.array(question.refine((q) => !slideProblems(q).length, "is not complete").refine((q) => !q.media, "has a file")).max(LIMITS.warmUp),
  version: z.number().int().min(0),
});

/** What is shown once they are over. */
export const WARMED_UP: { text: Text; body: Text } = {
  text: { ro: "Gata încălzirea!", en: "The warm-up is over!" },
  body: { ro: "Acum începe concursul. De aici înainte, răspunsurile corecte aduc puncte.", en: "Now the quiz begins. From here on, right answers earn points." },
};
