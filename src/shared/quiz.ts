import { z } from "zod";
import { slideProblems } from "./check";
import { filled } from "./text";
import { KINDS, MEDIA_ID } from "./media";
import { TYPED } from "./typed";
import { CATEGORIES, FORMAT, LIMITS, POINTS_ONCE, THEMES, USUAL_POINTS } from "./limits";

/** The quiz format: what the panel edits, what is downloaded and imported, and what MCP reads and writes. */

const line = (max: number) => z.string().trim().max(max);

/** Words in both languages. A plain string is taken as Romanian; an empty language falls back to the other one. */
const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? { ro: v } : v),
    z.strictObject({ ro: line(max).default(""), en: line(max).default("") }),
  );
const none = { ro: "", en: "" };
const link = z.union([z.url({ protocol: /^https?$/ }), z.literal("")]);
const media = z.strictObject({ id: z.string().regex(MEDIA_ID), kind: z.enum(KINDS) });
const source = z.strictObject({ name: line(120), url: link.default(""), license: z.strictObject({ name: line(60), url: link.default("") }).optional() });

export const question = z.strictObject({
  type: z.literal("question"),
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional().describe("The same question in every quiz that has it. Keep it as it is; leave it out of a new question"),
  text: text(LIMITS.question).describe("The question, in Romanian (ro) and English (en)"),
  showText: z
    .boolean()
    .default(true)
    .describe("false: the projector and the phones show only the options, and the host reads the question aloud"),
  options: z
    .array(z.strictObject({ text: text(LIMITS.option), correct: z.boolean().default(false) }))
    .min(1)
    .max(LIMITS.options)
    .describe("2 to 4 options, at least one of them correct. With typed: only the right answers, 1 for a number, 1 to 4 for a text"),
  typed: z.enum(TYPED).optional().describe("Players write the answer themselves, in place of picking an option. number: options has the right number alone, and the closer an answer is, the more points it earns, however fast it came. text: options has each accepted way to say the answer; capitals, accents and punctuation don't matter, but every letter does, so only for short answers with one spelling. Left out: players pick"),
  seconds: z.number().int().min(5).max(240).optional().describe("Time to answer, in seconds, only where the quiz's maker wants one of their own. Leave it out: the time then follows the number of words of the question and its options"),
  points: z
    .union([z.number().int().min(0).max(LIMITS.points), z.enum(["normal", "double", "none"]).transform((word) => POINTS_ONCE[word])], { error: `must be a whole number from 0 to ${LIMITS.points}` })
    .default(USUAL_POINTS)
    .describe(`The most a right answer can earn, from 0 (none) to ${LIMITS.points}; faster answers earn more of it. ${USUAL_POINTS} is the usual, 2000 or 3000 suit a hard question. The words are from older files: normal is ${USUAL_POINTS}, double 2000, none 0`),
  reference: text(LIMITS.title).default(none).describe("The Bible verse of the answer, shown after the question closes"),
  explanation: text(LIMITS.explanation).transform((words) => (filled(words) ? words : undefined)).optional().describe("Why the right answer is right, in a sentence or two. Everyone reads it once the question closes, never before; the game then waits longer, by its number of words. Leave it out where there is nothing to explain"),
  category: z.enum(CATEGORIES).optional().describe("What it asks for"),
  tags: z.array(text(LIMITS.keyword)).max(LIMITS.tags).optional().describe("The people, events and topics it is about, such as David or Healings"),
  media: media.optional().describe("A picture or a video of this question. People add them on the site's own page, never here: keep it as it is, or leave it out to take it away"),
  source: source.optional().describe("Where this question comes from, when that is not where the whole quiz does. Keep it: its licence asks for it"),
}).overwrite((q) => (q.typed ? { ...q, options: q.options.map((o) => ({ ...o, correct: filled(o.text) })) } : q))
  .refine((q): boolean => Boolean(q.typed) || q.options.length > 1, { path: ["options"], error: "must be at least 2, or typed says that players write the answer" });

export const info = z.strictObject({
  type: z.literal("info"),
  text: text(LIMITS.question).describe("The slide's title"),
  body: text(LIMITS.body).default(none),
});

export const video = z.strictObject({
  type: z.literal("video"),
  text: text(LIMITS.question).default(none).describe("A few words above the video. It may stay empty"),
  media: media.optional().describe("The video. People add it on the site's own page, never here: keep it as it is"),
});

/** A question for the warm-up, in the lobby: complete, or it would stop there, and with only words. */
export const warmUpQuestion = question.refine((q): boolean => !slideProblems(q).length, "is not complete").refine((q): boolean => !q.media, "has a picture or a video");

export const quizSchema = z.strictObject({
  format: z.literal(FORMAT).default(FORMAT),
  title: text(LIMITS.title),
  description: text(LIMITS.question).default(none),
  theme: z.enum(THEMES).optional().describe("What the quiz is about: a book of the Bible, a person, an event, or a topic; general: the whole Bible; made: put together here from the site's questions"),
  about: text(LIMITS.keyword).optional().describe("Which one of its theme: the book, the person, the event or the topic, such as Genesis or David"),
  keywords: z.array(text(LIMITS.keyword)).max(LIMITS.keywords).optional().describe("A few words people would search for to find this quiz"),
  source: source.optional().describe("Where the questions come from"),
  autoAdvance: z
    .boolean()
    .default(true)
    .describe("true: after Start the game moves on by itself, from each question to its answer and the next slide. false: after each answer whoever leads the game presses to go on. Each question keeps its own time either way. Online every game moves on by itself"),
  leaderboardEvery: z.number().int().min(0).max(LIMITS.slides).optional()
    .describe("After how many questions the leaderboard is shown: 1 after each, 5 after every fifth, 0 only at the end. Left out: about every 10 questions, and once in the middle of a shorter quiz"),
  icons: z.boolean().optional().describe("true: each option also carries a small icon (a flame, a fish, a star, a leaf), for people who can't tell its colour. Left out: none"),
  warmUp: z.strictObject({ on: z.boolean().default(true), questions: z.array(warmUpQuestion).max(LIMITS.warmUp).default([]) }).optional()
    .describe("Questions that people may play on their own phones while they wait in the lobby, for no points; they stop when the game starts. With none written here, some of the site's own are drawn at random. on: false, and this quiz has no warm-up. Leave it out unless they ask; write its questions in full, with no media, and never ones that are in the quiz"),
  slides: z.array(z.discriminatedUnion("type", [question, info, video])).max(LIMITS.slides),
});

export type Quiz = z.output<typeof quizSchema>;
export type Slide = Quiz["slides"][number];
export type Question = Extract<Slide, { type: "question" }>;
export type { Lang, Text } from "./text";
export { FORMAT, LIMITS };
