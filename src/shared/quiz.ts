import { z } from "zod";
import { FORMAT, LIMITS, POINTS_ONCE, USUAL_POINTS } from "./limits";

/** The quiz format: what the panel edits, what is downloaded and imported, and what MCP reads and writes. */

const line = (max: number) => z.string().trim().max(max);

/** Words in both languages. A plain string is taken as Romanian; an empty language falls back to the other one. */
const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? { ro: v } : v),
    z.strictObject({ ro: line(max).default(""), en: line(max).default("") }),
  );
const none = { ro: "", en: "" };

const question = z.strictObject({
  type: z.literal("question"),
  id: z
    .string()
    .regex(/^[\w-]{1,64}$/)
    .optional()
    .describe("The question's own id, the same in every quiz that has it. Send it back as it was; leave it out of a new question"),
  text: text(LIMITS.question).describe("The question, in Romanian (ro) and English (en)"),
  showText: z
    .boolean()
    .default(true)
    .describe("false: the projector and the phones show only the options, and the host reads the question aloud"),
  options: z
    .array(z.strictObject({ text: text(LIMITS.option), correct: z.boolean().default(false) }))
    .min(2)
    .max(LIMITS.options)
    .describe("2 to 4 options, at least one of them correct"),
  seconds: z.number().int().min(5).max(240).default(20).describe("Time to answer, in seconds"),
  points: z
    .union([z.number().int().min(0).max(LIMITS.points), z.enum(["normal", "double", "none"]).transform((word) => POINTS_ONCE[word])], { error: `must be a whole number from 0 to ${LIMITS.points}` })
    .default(USUAL_POINTS)
    .describe(`The most a right answer can earn, from 0 (none) to ${LIMITS.points}; faster answers earn more of it. ${USUAL_POINTS} is the usual, 2000 or 3000 suit a hard question. The words are from older files: normal is ${USUAL_POINTS}, double 2000, none 0`),
  reference: text(LIMITS.title).default(none).describe("The Bible verse of the answer, shown after the question closes"),
});

export const questionSchema = question;

const info = z.strictObject({
  type: z.literal("info"),
  text: text(LIMITS.question).describe("The slide's title"),
  body: text(LIMITS.body).default(none),
});

export const quizSchema = z.strictObject({
  format: z.literal(FORMAT).default(FORMAT),
  title: text(LIMITS.title),
  description: text(LIMITS.question).default(none),
  source: z
    .strictObject({ name: line(120), url: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]).default("") })
    .optional()
    .describe("Where the questions come from"),
  autoAdvance: z
    .boolean()
    .default(true)
    .describe("true: after Start the game moves on by itself, from each question to its answer, the scores and the next slide. false: the host presses for each step"),
  slides: z.array(z.discriminatedUnion("type", [question, info])).max(LIMITS.slides),
});

export type Quiz = z.output<typeof quizSchema>;
export type Slide = Quiz["slides"][number];
export type Question = Extract<Slide, { type: "question" }>;
export type { Lang, Text } from "./text";
export { FORMAT, LIMITS };
