/** What the site's owner decided about a question, put into a quiz: the same way where it stands now and in each new version of the ready quizzes. */
import { inArray } from "drizzle-orm";
import { doubt } from "../db/schema";
import type { Database } from "../host/db";
import type { Question, Quiz } from "../shared/quiz";

/** By the question's id: how it is now, or null for one that was taken out. */
export type Decided = Map<string, Question | null>;

export async function decided(db: Database): Promise<Decided> {
  const results = await db.read.select({ question: doubt.question, became: doubt.became }).from(doubt).where(inArray(doubt.decision, ["taken", "written", "out"])).orderBy(doubt.question);
  return new Map(results.map((r) => [r.question, r.became ? (JSON.parse(r.became) as Question) : null]));
}

/** Its words and what is right. Its time, points and place are each quiz's own. */
export const worded = (slide: Question, { text, options, typed, reference, explanation }: Question): Question => ({ ...slide, text, options, typed, reference, explanation });

/** The descriptions of the ready quizzes begin with how many questions they have. */
const recounted = (said: string, was: number, now: number) => said.replace(new RegExp(`^${was}(?: de)? (întrebări|questions)\\b`, "u"), (_, what: string) => `${now}${what === "questions" || now < 20 ? "" : " de"} ${what}`);
const count = (quiz: Quiz) => quiz.slides.filter((s) => s.type === "question").length;

export function without(quiz: Quiz, id: string): Quiz {
  return resized(quiz, quiz.slides.filter((s) => s.type !== "question" || s.id !== id));
}
export function resized(quiz: Quiz, slides: Quiz["slides"]): Quiz {
  const next = { ...quiz, slides }, [was, now] = [count(quiz), count(next)], { ro, en } = quiz.description;
  return was === now ? next : { ...next, description: { ro: recounted(ro, was, now), en: recounted(en, was, now) } };
}

/** `sample`: a general quiz. How many questions it is kept with is how many a game of it has, and a game draws none that was taken out (random.ts): there it stays. */
export function withDecided(quiz: Quiz, all: Decided, sample = false): Quiz {
  if (!quiz.slides.some((s) => s.type === "question" && all.has(s.id!))) return quiz;
  const kept = { ...quiz, slides: quiz.slides.map((s) => { const now = s.type === "question" && all.get(s.id!); return now ? worded(s as Question, now) : s; }) };
  return sample ? kept : resized(kept, kept.slides.filter((s) => s.type !== "question" || all.get(s.id!) !== null));
}
