import type { Part } from "./parts";
import type { Text } from "./text";

/** How hard we think a question is: 1 easy, 2 medium, 3 hard. */
export type Level = 1 | 2 | 3;
/** How many people get such a question right, from 0 to 1, when nobody was asked it yet. */
export const EASE: Record<Level, number> = { 1: 0.85, 2: 0.65, 3: 0.42 };
/** So many answers our own word counts for: after as many real ones, both say half of it. */
export const SURE = 8;
export const easeOf = (level: Level, asked: number, hits: number) => (hits + SURE * EASE[level]) / (asked + SURE);
/** As the owner reads it: from 1, which everybody knows, to 100, which nobody does. */
export const hardness = (ease: number) => Math.max(1, Math.min(100, Math.round(100 * (1 - ease))));
/** What people's answers say, in our three words. */
export const levelOf = (ease: number): Level => (ease >= 0.75 ? 1 : ease >= 0.53 ? 2 : 3);

/** `hard` and `easy`: by both words together; `asked`: the most answered; `off`: where people and we differ the most. */
export const ORDERS = ["hard", "easy", "asked", "off"] as const;
export type QuestionOrder = (typeof ORDERS)[number];
/** One of the site's own questions, as its owner sees it in Admin. `ease`: how many get it right, by both words together. */
export interface QuestionFacts { id: string; text: Text; quiz: { id: string; title: Text }; part: Part | null; level: Level; asked: number; hits: number; ease: number }
