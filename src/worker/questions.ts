import { type SQLWrapper, and, desc, eq, inArray, sql } from "drizzle-orm";
import { questionSearch, quiz as quizzes } from "../db/schema";
import { type Database, list } from "../host/db";
import type { Question, Quiz } from "../shared/quiz";
import { type Lang, type Text, filled } from "../shared/text";
import { type Passage, covers, inBoth, passage } from "../shared/bible";
import { all, any, matching, phrase, wordsOf } from "./find";
import { Refused } from "./quizzes";

/**
 * The questions of the public quizzes one by one, each only once: `question_search` (migrations/0007_search.sql) has them,
 * and the database itself takes them out when their last public quiz is gone. They come with their right answers, so only for whoever makes quizzes.
 */
export interface Asked { words?: string; tags?: string[]; bible?: string; category?: Question["category"]; language?: Lang; from?: number; count?: number; /** Any of them, in no order; with words, still the closest first. */ mixed?: boolean }
export type Known = Question & { id: string };

/** Beyond this they are not counted, nor put in order. */
const MANY = 1000;
const upTo = (n: number) => (n > MANY ? `more than ${MANY}` : n);

/** The parts of what is asked for, each in the search's own language: A is the question in Romanian, B in English, C its verses, D its tags. */
function filters({ words: typed = "", tags = [], bible, category, language }: Asked, loose = false) {
  const parts: { name: string; match: string }[] = [];
  const some = matching(typed.replace(/\bxq/gi, "xq-none-"), language === "ro" ? "ACD" : language === "en" ? "BCD" : "ABCD", loose); // the index's own marks are not words
  if (some) parts.push({ name: `words "${typed.trim()}"`, match: some });
  for (const tag of tags) {
    if (wordsOf(tag).length) parts.push({ name: `tag "${tag}"`, match: phrase(`xqx ${tag} xqx`, "D") });
  }
  let at: Passage | null = null;
  if (bible?.trim()) {
    at = passage(bible);
    if (!at) throw new Refused("invalid", `bible: "${bible}" is not one book of the Bible. Write it like "John", "Ioan 3", "1 Samuel 16-18" or "John 3:16-18"`);
    const [first, last] = at.chapters ?? [];
    const chapters = first === undefined ? [""] : Array.from({ length: last! - first + 1 }, (_, i) => ` ${first + i}`);
    parts.push({ name: `bible "${bible}"`, match: any(at.books.flatMap(inBoth).flatMap((book) => chapters.map((c) => phrase(`xqx ${book}${c}`, "C")))) });
  }
  if (category) parts.push({ name: `category "${category}"`, match: `'xq${category}':D` });
  if (language) parts.push({ name: `language "${language}"`, match: `'xq${language}':D` });
  return { parts, at };
}

export async function findQuestions(db: Database, asked: Asked): Promise<Found> {
  const [from, count] = [asked.from ?? 0, asked.count ?? 20];
  const many = async (match: string) =>
    (await db.read.select({ n: sql<number>`count(*)` }).from(db.read.select({ id: questionSearch.id }).from(questionSearch).where(says(match)).limit(MANY + 1).as("found")))[0]!.n;
  const whole = (parts: { match: string }[]) => all(parts.map((p) => p.match)) || "'xqx':D";

  let { parts, at } = filters(asked);
  let match = whole(parts);
  let total = await many(match);
  if (!total && asked.words) {
    const loose = whole(filters(asked, true).parts); // other endings of the same words
    if (loose !== match && (total = await many(loose))) match = loose;
  }
  // Verses: the search knows where a reference begins, not how far it goes, so the chapter's own are read through.
  let only: number[] | null = null;
  if (at?.verses && total) {
    const some = await db.read.select({ n: questionSearch.n, refs: questionSearch.refs }).from(questionSearch).where(says(match)).limit(MANY);
    only = some.filter(({ refs }) => covers(refs, at!)).map(({ n }) => n);
    total = only.length;
  }
  if (!total) {
    const alone = await Promise.all(parts.map(async ({ name, match }) => `${name}: ${upTo(await many(match))}`));
    return {
      total: 0, questions: [], sources: [],
      try: `${parts.length > 1 ? `Nothing has all of these together. Each alone finds: ${alone.join("; ")}. Leave one out.` : "Nothing was found."} Try one word, or a tag from list_question_tags. What is still missing, write yourself.`,
    };
  }
  const near = wordsOf(asked.words ?? "").length > 0 && total <= MANY;
  const rank = near ? sql<number>`ts_rank('{0.67, 0.33, 1, 1}', ${questionSearch.words}, ${match}::tsquery, 1)`.as("near") : sql<number>`0`.as("near");
  const these = db.read.select({ n: questionSearch.n, id: questionSearch.id, quizId: questionSearch.quizId, nth: questionSearch.nth, rank }).from(questionSearch)
    .where(and(says(match), only ? sql`${questionSearch.n} = ANY(${list(only)}::bigint[])` : undefined)).orderBy(...(near ? [desc(rank), questionSearch.n] : [asked.mixed ? sql`random()` : questionSearch.n])).limit(count).offset(from).as("found");
  const rows = await db.read.select({ id: these.id, ...asKept(these.nth) }).from(these).innerJoin(quizzes, and(eq(quizzes.id, these.quizId), eq(quizzes.public, 1))).orderBy(desc(these.rank), these.n);
  const found = rows.map(withSource);
  return {
    total: upTo(total),
    ...(found.length === count && (total > MANY || from + count < total) && { next: from + count }),
    questions: found.map((q) => told(q, asked.language)),
    sources: distinct(found.map((q) => q.source)),
  };
}

export interface Row { id: string; slide: string; source: string | null }
const says = (match: string) => sql`${questionSearch.words} @@ ${match}::tsquery`;
/** A question out of its quiz, by its place there, and where the quiz is from. */
const asKept = (nth: SQLWrapper) => ({ slide: sql<string>`(${quizzes.data}::json -> 'slides' -> ${nth})::text`, source: sql<string | null>`(${quizzes.data}::json -> 'source')::text` });
/** With its own source, or else that of the quiz it is in. */
export const withSource = ({ id, slide, source }: Row): Known => {
  const q = JSON.parse(slide) as Question;
  const from = q.source ?? (source ? (JSON.parse(source) as Quiz["source"]) : undefined);
  return { ...q, id, ...(from?.name && { source: from }) };
};
const same = (a: Quiz["source"], b: Quiz["source"]) => a?.name === b?.name && a?.url === b?.url && a?.license?.url === b?.license?.url;
export const distinct = (some: Quiz["source"][]) => [...new Map(some.flatMap((s) => (s ? [[s.name, s] as const] : []))).values()];

export function told({ id, text, options, typed, reference, explanation, category, tags, points, source }: Known, language?: Lang) {
  const say = (t: Text) => (language ? t[language] : t);
  return {
    id, text: say(text), options: options.filter((o) => filled(o.text)).map((o) => ({ text: say(o.text), ...(o.correct && { correct: true }) })), ...(typed && { typed }),
    ...(filled(reference) && { reference: say(reference) }), ...(explanation && filled(explanation) && { explanation: say(explanation) }), ...(category && { category }), ...(tags?.length && { tags: tags.map(say) }), points, ...(source && { source: source.name }),
  };
}

/** What whoever has no account sees of a question. */
export const withoutAnswer = <T extends { id: string; text: unknown; reference?: unknown }>({ id, text, reference }: T): Pick<T, "id" | "text" | "reference"> & { options: never[] } => ({ id, text, reference, options: [] });

type Given = Pick<ReturnType<typeof told>, "id" | "text" | "options" | "reference"> & Partial<ReturnType<typeof told>>;
export interface Found { total: number | string; next?: number; questions: Given[]; sources: NonNullable<Quiz["source"]>[]; try?: string }

/** A question that is taken as it is: its id is enough. */
export interface Taken { type: "public"; id: string; points?: number; seconds?: number }

/** Puts the public questions in where only their id stands, and gives every public question its source back. */
export async function withPublic<S extends { type: string }>(db: Database, quiz: { source?: Quiz["source"]; slides: (S | Taken)[] }) {
  const isTaken = (s: S | Taken): s is Taken => s.type === "public";
  const idOf = (s: S | Taken) => ("id" in s && typeof s.id === "string" ? s.id : undefined);
  const ids = new Set(quiz.slides.flatMap((s) => (isTaken(s) || (s.type === "question" && !("source" in s && s.source)) ? (idOf(s) ?? []) : [])));
  if (!ids.size) return quiz;
  const rows = await db.read.select({ id: questionSearch.id, ...asKept(questionSearch.nth) }).from(questionSearch)
    .innerJoin(quizzes, and(eq(quizzes.id, questionSearch.quizId), eq(quizzes.public, 1))).where(inArray(questionSearch.id, [...ids]));
  const theirs = new Map(rows.map((r) => [r.id, withSource(r)]));
  const slides = quiz.slides.map((s, i) => {
    const id = idOf(s);
    const from = id === undefined ? undefined : theirs.get(id);
    if (!isTaken(s)) return from?.source && !("source" in s && s.source) && !same(from.source, quiz.source) ? { ...s, source: from.source } : s;
    if (!from) throw new Refused("invalid", `slides.${i}: there is no public question with the id "${id}". search_questions gives the ids`);
    if (quiz.slides.some((other, j) => j !== i && idOf(other) === id)) throw new Refused("invalid", `slides.${i}: the question "${id}" is in the quiz twice`);
    const { source, seconds: _, ...question } = from; // its time there is how that quiz asks it
    return { ...question, ...(source && !same(source, quiz.source) && { source }), ...(s.points !== undefined && { points: s.points }), ...(s.seconds !== undefined && { seconds: s.seconds }) };
  });
  return { ...quiz, slides };
}
