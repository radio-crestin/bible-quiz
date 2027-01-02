/** What a battle for a map asks. It has no number of questions: it asks for as long as it lasts, and more are brought before they run out. */
import { eq, sql } from "drizzle-orm";
import { questionPlay, questionRank, questionSearch, quiz as quizzes } from "../db/schema";
import { type Database, list } from "../host/db";
import { NEW } from "../shared/memory";
import { OWN, asNumber } from "../shared/numbers";
import { type Part, partOf } from "../shared/parts";
import { type Question, question } from "../shared/quiz";
import { type Draw, drawOf, isGeneral, isRandom, subjectIn } from "../shared/random";
import { Refused } from "./quizzes";
import type { Level } from "../shared/ranks";
import { drawFor } from "./random";
import { levelIn } from "./ranks";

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

/** How hard the site's own ones are: nobody said, as with any question that has no level. */
const OWN_LEVEL: Level = 2;
/** So many whose answer is a number, from these parts of the Bible while there are any, and among those first the ones of these `levels`; none of them `seen`. The ready ones as they are in the database now. */
export async function numbersFor(db: Database, count: number, seen: ReadonlySet<string>, { parts, levels }: Pick<Draw, "parts" | "levels"> = {}): Promise<Question[]> {
  const { ids, own } = await (numbers ??= readNumbers().catch((error) => { numbers = null; throw error; })), left = ids.filter((id) => !seen.has(id));
  const rows = await db.read.select({ id: questionSearch.id, part: questionRank.part, level: levelIn.mapWith(Number), slide: sql<string>`(${quizzes.data}::json -> 'slides' -> ${questionSearch.nth})::text` }).from(questionSearch)
    .innerJoin(quizzes, eq(quizzes.id, questionSearch.quizId)).leftJoin(questionRank, eq(questionRank.question, questionSearch.id)).leftJoin(questionPlay, eq(questionPlay.question, questionSearch.id))
    .where(sql`${questionSearch.id} = ANY(${list(left)}::text[])`).orderBy(...(parts ? [sql`${questionRank.part} = ANY(${list(parts)}::text[]) DESC NULLS LAST`] : []), ...(levels ? [sql`${levelIn} = ANY(${list(levels.map(String))}::int[]) DESC`] : []), sql`random()`).limit(count);
  const ready = rows.flatMap(({ id, part, level, slide }) => { const q = asNumber(JSON.parse(slide) as Question); return q ? [{ q: question.parse({ ...q, id, seconds: undefined }), part: part as Part | null, level: level as Level }] : []; });
  const all = shuffled([...ready, ...own.filter(({ q }) => !seen.has(q.id)).map((one) => ({ ...one, level: OWN_LEVEL }))]);
  const far = ({ part, level }: (typeof all)[number]) => (parts && !(part !== null && parts.includes(part)) ? 2 : 0) + (levels && !levels.includes(level) ? 1 : 0);
  return all.toSorted((a, b) => far(a) - far(b)).slice(0, count).map(({ q }) => q);
}

/** What the questions of this quiz are about, where more of them are wanted than it has: the same as those drawn at random, or the subject of a ready quiz. Of a quiz that somebody made nothing is known. */
const about = (quizId: string): Omit<Draw, "count"> => {
  const { about, parts, levels }: Omit<Draw, "count"> = drawOf(quizId) ?? { about: isGeneral(quizId) || isRandom(quizId) ? null : subjectIn(quizId) };
  return { about, ...(parts && { parts }), ...(levels && { levels }) };
};

/** More questions for a battle that began with this quiz: so many of each kind, and none of those `seen`. */
export async function supplyFor(db: Database, quizId: string, { choice, number }: { choice: number; number: number }, had: readonly string[], level = NEW.level): Promise<Supply & { ease: Record<string, number> }> {
  const seen = new Set(had), its = about(quizId), fresh = async (draw: Draw): Promise<{ slides: Question[]; ease: Record<string, number> }> => {
    const { slides, ease } = await drawFor(db, draw, { seen: had, level }).catch((error) => { if (error instanceof Refused) return { slides: [], ease: {} }; throw error; });
    return { slides: slides.filter((q) => !q.typed && !seen.has(q.id!)), ease };
  };
  const choices = async () => {
    // What was chosen may have no more of them than the battle had: then from the same parts of the Bible, however hard, and last from all of it.
    const ways: Omit<Draw, "count">[] = [its, ...(its.parts && its.levels ? [{ about: null, parts: its.parts }] : []), { about: null }], found = new Map<string, Question>(), eases: Record<string, number> = {};
    for (const way of ways) {
      if (found.size >= choice) break;
      const { slides, ease } = await fresh({ count: choice, ...way });
      for (const q of slides) if (found.size < choice && !found.has(q.id!)) (found.set(q.id!, q), (eases[q.id!] = ease[q.id!]!));
    }
    return { choice: [...found.values()], ease: eases };
  };
  const [numbers, some] = await Promise.all([number ? numbersFor(db, number, seen, its) : [], choice ? choices() : { choice: [], ease: {} }]);
  return { number: numbers, ...some };
}
