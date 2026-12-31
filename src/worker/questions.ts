import type { Database } from "../host/db";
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
type Known = Question & { id: string };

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
    (await db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM question_search WHERE words @@ ?1::tsquery LIMIT ${MANY + 1}) AS found`).bind(match).first<{ n: number }>())!.n;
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
    const { results } = await db.prepare(`SELECT n, refs FROM question_search WHERE words @@ ?1::tsquery LIMIT ${MANY}`).bind(match).all<{ n: number; refs: string }>();
    only = results.filter(({ refs }) => covers(refs, at!)).map(({ n }) => n);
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
  const { results } = await db.prepare(
    `SELECT found.id, (quiz.data::json -> 'slides' -> found.nth)::text AS slide, (quiz.data::json -> 'source')::text AS source
     FROM (SELECT n, id, quiz_id, nth${near ? ", ts_rank('{0.67, 0.33, 1, 1}', words, ?1::tsquery, 1) AS near" : ""} FROM question_search
       WHERE words @@ ?1::tsquery${only ? " AND n = ANY(?4::bigint[])" : ""} ORDER BY ${near ? "near DESC, n" : asked.mixed ? "random()" : "n"} LIMIT ?2 OFFSET ?3) AS found
     JOIN quiz ON quiz.id = found.quiz_id AND quiz.public = 1 ORDER BY ${near ? "near DESC, found.n" : "found.n"}`,
  ).bind(match, count, from, ...(only ? [only] : [])).all<Row>();
  const found = results.map(withSource);
  return {
    total: upTo(total),
    ...(found.length === count && (total > MANY || from + count < total) && { next: from + count }),
    questions: found.map((q) => told(q, asked.language)),
    sources: distinct(found.map((q) => q.source)),
  };
}

interface Row { id: string; slide: string; source: string | null }
/** With its own source, or else that of the quiz it is in. */
const withSource = ({ id, slide, source }: Row): Known => {
  const q = JSON.parse(slide) as Question;
  const from = q.source ?? (source ? (JSON.parse(source) as Quiz["source"]) : undefined);
  return { ...q, id, ...(from?.name && { source: from }) };
};
const same = (a: Quiz["source"], b: Quiz["source"]) => a?.name === b?.name && a?.url === b?.url && a?.license?.url === b?.license?.url;
const distinct = (some: Quiz["source"][]) => [...new Map(some.flatMap((s) => (s ? [[s.name, s] as const] : []))).values()];

function told({ id, text, options, reference, explanation, category, tags, points, source }: Known, language?: Lang) {
  const say = (t: Text) => (language ? t[language] : t);
  return {
    id, text: say(text), options: options.filter((o) => filled(o.text)).map((o) => ({ text: say(o.text), ...(o.correct && { correct: true }) })),
    ...(filled(reference) && { reference: say(reference) }), ...(explanation && filled(explanation) && { explanation: say(explanation) }), ...(category && { category }), ...(tags?.length && { tags: tags.map(say) }), points, ...(source && { source: source.name }),
  };
}

type Given = ReturnType<typeof told>;
export interface Found { total: number | string; next?: number; questions: Given[]; sources: NonNullable<Quiz["source"]>[]; try?: string }

/** A question that is taken as it is: its id is enough. */
export interface Taken { type: "public"; id: string; points?: number; seconds?: number }

/** Puts the public questions in where only their id stands, and gives every public question its source back. */
export async function withPublic<S extends { type: string }>(db: Database, quiz: { source?: Quiz["source"]; slides: (S | Taken)[] }) {
  const isTaken = (s: S | Taken): s is Taken => s.type === "public";
  const idOf = (s: S | Taken) => ("id" in s && typeof s.id === "string" ? s.id : undefined);
  const ids = new Set(quiz.slides.flatMap((s) => (isTaken(s) || (s.type === "question" && !("source" in s && s.source)) ? (idOf(s) ?? []) : [])));
  if (!ids.size) return quiz;
  const { results } = await db.prepare(
    `SELECT found.id, (quiz.data::json -> 'slides' -> nth)::text AS slide, (quiz.data::json -> 'source')::text AS source
     FROM question_search AS found JOIN quiz ON quiz.id = found.quiz_id AND quiz.public = 1 WHERE found.id = ANY(?1::text[])`,
  ).bind([...ids]).all<Row>();
  const theirs = new Map(results.map((r) => [r.id, withSource(r)]));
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
