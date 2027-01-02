/** Draws the questions of a game that has others each time: from the ready quizzes as they are in the database now, so whatever is corrected or removed there is so here too. */
import { and, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { questionPlay, questionRank, questionSearch, quiz as quizzes, quizSearch } from "../db/schema";
import { type Database, list } from "../host/db";
import { slideProblems } from "../shared/check";
import { THEMES } from "../shared/limits";
import { NEW, type Taste } from "../shared/memory";
import { type Question, question } from "../shared/quiz";
import { type Draw, drawOf, drawTitle } from "../shared/random";
import { partsTitle } from "../shared/parts";
import type { Text } from "../shared/text";
import { BOOKS } from "../shared/bible";
import { plain } from "./find";
import type { Played } from "./game";
import { line } from "./line";
import { easeIn, levelIn } from "./ranks";
import { arrange } from "./order";
import { Refused } from "./quizzes";

/** The parts of the Bible, by where each ends in the list of its books, and how much of a mix comes from each: the stories more than the short books. */
const PARTS = [[5, 3], [17, 3], [22, 1.5], [39, 2], [43, 4], [44, 1.5], [65, 2], [66, 0.7]] as const;
const ELSEWHERE = 0.5;
const THEME_NAMES: Record<string, Text> = { books: { ro: "Cărți ale Bibliei", en: "Books of the Bible" }, people: { ro: "Oameni", en: "People" }, events: { ro: "Întâmplări", en: "Events" }, topics: { ro: "Teme", en: "Topics" } };

type Drawn = Question & { id: string };
const place = (q: Drawn) => {
  const [, book = "", chapter = ""] = /^(.*?)(?: (\d+)(?:[-–:].*)?)?$/.exec(q.reference.ro.split(";")[0]!.trim()) ?? [];
  const at = BOOKS.findIndex(([ro]) => ro === book);
  return { part: at < 0 ? PARTS.length : PARTS.findIndex(([end]) => at < end), book, chapter: `${book} ${chapter}` };
};
const said = (of: Text) => plain(of.ro || of.en).trim();

/**
 * `count` of these, as different from each other as they allow: from many parts of the Bible, about many things, with different answers.
 * One at a time, each time the one that repeats the least of what was taken before. Those in `seen` only when there is nothing else.
 */
export function mix(some: Drawn[], count: number, seen: ReadonlySet<string> = new Set()): Drawn[] {
  const used = new Map<string, number>();
  const left = some.map((q) => {
    const { part, book, chapter } = place(q);
    const marks: [string, number][] = [
      [`part ${part}`, 6 / (PARTS[part]?.[1] ?? ELSEWHERE)], [`text ${said(q.text)}`, 20], [`right ${q.options.filter((o) => o.correct).map((o) => said(o.text)).sort().join("|")}`, 6], [`kind ${q.category}`, 0.4],
      ...(book ? [[`book ${book}`, 2], [`chapter ${chapter}`, 4], [`verse ${said(q.reference)}`, 30]] as [string, number][] : []), ...(q.tags ?? []).map((tag): [string, number] => [`tag ${tag.ro}`, 1.2]),
    ];
    return { q, marks, chance: Math.random() * 3 + (seen.has(q.id) ? 1e6 : 0) };
  });
  const taken: Drawn[] = [];
  while (taken.length < count && left.length) {
    const cost = left.map(({ marks, chance }) => marks.reduce((sum, [mark, dear]) => sum + dear * (used.get(mark) ?? 0), chance));
    const [{ q, marks }] = left.splice(cost.indexOf(Math.min(...cost)), 1) as [(typeof left)[number]];
    for (const [mark] of marks) used.set(mark, (used.get(mark) ?? 0) + 1);
    taken.push(q);
  }
  return taken;
}

const drawing = line(4, 200);
/** Which of the ready quizzes it draws from: never the general ones, whose sample may hold a question that was removed everywhere else. `about` has only small letters, digits and dashes: see drawOf. */
const within = (about: string | null) => (!about ? "^(rc-(?!general-)|eb-)" : (THEMES as readonly string[]).includes(about) ? `^rc-${about}-` : `^rc-${about}(-[0-9]+)?$`);

const WIDER = 1.7; // so many times as many as are asked are chosen for their mix, and of those the ones that are as hard as they should be
/** Questions for whoever has this taste, in the order in which they are asked. Those that they had lately come only when there is nothing else, and a few that they missed come again. */
export function drawFor(db: Database, { count, about, parts, levels }: Draw, { seen = [], missed = [], level = NEW.level }: { seen?: Iterable<string>; missed?: readonly string[]; level?: number } = {}): Promise<{ slides: Question[]; ease: Record<string, number> }> {
  const before = [...seen];
  return drawing(async () => {
    // Some hundred at random are enough to choose a good mix from, and few enough to read quickly.
    const { read } = db, holder = alias(quizzes, "holder"), sources = db.read.selectDistinct({ asked: sql<string>`unnest(${quizSearch.asks})`.as("asked") }).from(quizSearch).where(sql`${quizSearch.id} ~ ${within(about)}`).as("ready");
    const among = (some: readonly string[]) => sql`${questionSearch.id} = ANY(${list(some)}::text[])`;
    const chosen = read.select({ id: questionSearch.id, quizId: questionSearch.quizId, nth: questionSearch.nth }).from(sources)
      .innerJoin(questionSearch, eq(questionSearch.id, sources.asked)).innerJoin(holder, and(eq(holder.id, questionSearch.quizId), isNull(holder.ownerId)))
      .leftJoin(questionRank, eq(questionRank.question, questionSearch.id)).leftJoin(questionPlay, eq(questionPlay.question, questionSearch.id))
      .where(and(parts && sql`${questionRank.part} = ANY(${list(parts)}::text[])`, levels && sql`${levelIn} = ANY(${list(levels.map(String))}::int[])`))
      .orderBy(sql`NOT ${among(missed)}`, among(before), sql`random()`).limit(Math.max(120, count * 6)).as("chosen");
    const results = await read.select({ id: chosen.id, slide: sql<string>`(${quizzes.data}::json -> 'slides' -> ${chosen.nth})::text`, ease: easeIn }).from(chosen).innerJoin(quizzes, eq(quizzes.id, chosen.quizId))
      .leftJoin(questionRank, eq(questionRank.question, chosen.id)).leftJoin(questionPlay, eq(questionPlay.question, chosen.id));
    const some = results.map(({ id, slide }) => ({ ...(JSON.parse(slide) as Question), id })).filter((q) => !slideProblems(q).length), ease = new Map(results.map((r) => [r.id, r.ease]));
    if (!some.length) throw new Refused("missing");
    const again = new Set(missed), had = new Set(before), eased = (q: Drawn) => ({ q, ease: ease.get(q.id)! });
    const others = some.filter((q) => !again.has(q.id)), fresh = others.filter((q) => !had.has(q.id)).length;
    const mixed = mix(others, fresh >= count ? Math.min(fresh, Math.round(count * WIDER)) : count, had), old = missed.flatMap((id) => some.find((q) => q.id === id) ?? []);
    const asked = arrange(mixed.map(eased), old.map(eased), count, level);
    // How long a question stays open goes by its words, as in the ready quizzes.
    return { slides: asked.map(({ q }) => question.parse({ ...q, seconds: undefined })), ease: Object.fromEntries(asked.map(({ q, ease }) => [q.id, ease])) };
  });
}
export const draw = async (db: Database, what: Draw, seen: Iterable<string> = []): Promise<Question[]> => (await drawFor(db, what, { seen })).slides;

/** A quiz that somebody put together on the home page, by its name; null when it is not one. */
export async function drawn(db: Database, quizId: string, taste?: Taste): Promise<(Played & { quizId: string }) | null> {
  const asked = drawOf(quizId);
  if (!asked) return null;
  const { about, parts, levels } = asked;
  const { slides, ease } = await drawFor(db, asked, taste);
  const subject = parts ? partsTitle(parts) : !about ? null : THEME_NAMES[about] ?? JSON.parse((await db.read.select({ about: quizzes.about }).from(quizzes).where(and(sql`${quizzes.id} ~ ${within(about)}`, eq(quizzes.public, 1), isNull(quizzes.ownerId))).limit(1))[0]!.about!) as Text;
  return { quizId, title: drawTitle(slides.length, subject, levels), bare: drawTitle(null, subject, levels), slides, ease, auto: true };
}
