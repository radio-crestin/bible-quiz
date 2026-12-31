import { z } from "zod";
import { LIMITS, type Question, warmUpQuestion } from "./quiz";

/** A domain's own set of warm-up questions, for the lobby of every quiz that has none of its own: only its owner writes them and turns them on. `version`: how often they were changed. */
export interface WarmUp { on: boolean; questions: Question[]; version: number }

/** As the owner sends them. */
export const warmUpSchema = z.object({ on: z.boolean(), questions: z.array(warmUpQuestion).max(LIMITS.warmUpSet), version: z.number().int().min(0) });
