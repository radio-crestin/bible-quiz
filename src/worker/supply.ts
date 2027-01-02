/** What a battle for a map asks. It has no number of questions: it asks for as long as it lasts, and more are brought before they run out. */
import { eq, sql } from "drizzle-orm";
import { questionRank, questionSearch, quiz as quizzes } from "../db/schema";
import { type Database, list } from "../host/db";
import { NEW } from "../shared/memory";
import { OWN, asNumber } from "../shared/numbers";
import { type Part, partOf } from "../shared/parts";
import { type Question, question } from "../shared/quiz";
import { type Draw, drawOf, isGeneral, isRandom, subjectIn } from "../shared/random";
import { Refused } from "./quizzes";
import { drawFor } from "./random";

/** `choice`: for everybody at once and for an attack. `number`: where the closest one wins. */
export interface Supply { choice: Question[]; number: Question[] }

/** content/numbers.tsv: the ready questions that can be asked for their number, by their ids, and the site's own ones. Read when the first battle wants them. */
let numbers: Promise<{ ids: string[]; own: { q: Question & { id: string }; part: Part | null }[] }> | null = null;
export const readNumbers = async () => {
  const lines = (await Bun.file(`${import.meta.dir}/../../content/numbers.tsv`).text()).trimEnd().split("\n").filter((line) => !line.startsWith("#")).map((line) => line.split("\t"));
  const own = lines.filter((line) => line.length > 1).map(([name, n, ro, en, verse, inEnglish]) => {
    const q = question.parse({ type: "question", id: `${OWN}${name}`, text: { ro, en }, typed: "number", options: [{ text: { ro: n, en: n }, correct: true }], reference: { ro: verse, en: inEnglish }, category: "numbers" }) as Question & { id: string };
    return { q, part: partOf(q.reference) };
  });
  return { ids: lines.filter((line) => line.length === 1).map(([id]) => id!), own };
};

const shuffled = <T>(some: readonly T[]): T[] => some.map((one) => [Math.random(), one] as const).sort(([a], [b]) => a - b).map(([, one]) => one);

/** So many whose answer is a number, from these parts of the Bible while there are any, none of them `seen`. The ready ones as they are in the database now. */
export async function numbersFor(db: Database, count: number, seen: ReadonlySet<string>, parts?: readonly Part[]): Promise<Question[]> {
  const { ids, own } = await (numbers ??= readNumbers().catch((error) => { numbers = null; throw error; })), left = ids.filter((id) => !seen.has(id));
  const rows = await db.read.select({ id: questionSearch.id, part: questionRank.part, slide: sql<string>`(${quizzes.data}::json -> 'slides' -> ${questionSearch.nth})::text` }).from(questionSearch)
    .innerJoin(quizzes, eq(quizzes.id, questionSearch.quizId)).leftJoin(questionRank, eq(questionRank.question, questionSearch.id))
    .where(sql`${questionSearch.id} = ANY(${list(left)}::text[])`).orderBy(...(parts ? [sql`${questionRank.part} = ANY(${list(parts)}::text[]) DESC NULLS LAST`] : []), sql`random()`).limit(count);
  const ready = rows.flatMap(({ id, part, slide }) => { const q = asNumber(JSON.parse(slide) as Question); return q ? [{ q: question.parse({ ...q, id, seconds: undefined }), part: part as Part | null }] : []; });
  const all = shuffled([...ready, ...shuffled(own.filter(({ q }) => !seen.has(q.id)))]), wanted = (part: Part | null) => !parts || (part !== null && parts.includes(part));
  return [...all.filter(({ part }) => wanted(part)), ...all.filter(({ part }) => !wanted(part))].slice(0, count).map(({ q }) => q);
}

/** What the questions of this quiz are about, where more of them are wanted than it has: the same as those drawn at random, or the subject of a ready quiz. Of a quiz that somebody made nothing is known. */
const about = (quizId: string): Omit<Draw, "count"> => {
  const { about, parts } = drawOf(quizId) ?? { about: isGeneral(quizId) || isRandom(quizId) ? null : subjectIn(quizId) };
  return { about, ...(parts && { parts }) };
};

/** More questions for a battle that began with this quiz: so many of each kind, and none of those `seen`. */
export async function supplyFor(db: Database, quizId: string, { choice, number }: { choice: number; number: number }, had: readonly string[], level = NEW.level): Promise<Supply & { ease: Record<string, number> }> {
  const seen = new Set(had), its = about(quizId), fresh = async (draw: Draw) => {
    const { slides, ease } = await drawFor(db, draw, { seen: had, level }).catch((error) => { if (error instanceof Refused) return { slides: [], ease: {} }; throw error; });
    return { slides: slides.filter((q) => !q.typed && !seen.has(q.id!)), ease };
  };
  const [numbers, same] = await Promise.all([number ? numbersFor(db, number, seen, its.parts) : [], choice ? fresh({ count: choice, ...its }) : { slides: [], ease: {} }]);
  // A subject may have no more of them than the quiz had: then from the whole Bible.
  const more = same.slides.length < choice && (its.about || its.parts) ? await fresh({ count: choice - same.slides.length, about: null }) : { slides: [], ease: {} };
  return { number: numbers, choice: [...new Map([...same.slides, ...more.slides].map((q) => [q.id, q])).values()], ease: { ...same.ease, ...more.ease } };
}
