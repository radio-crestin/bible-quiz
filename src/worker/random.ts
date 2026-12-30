/** Draws the questions of a game that has others each time: from the ready quizzes as they are in the database now, so whatever is corrected or removed there is so here too. */
import type { Database } from "../host/db";
import { slideProblems } from "../shared/check";
import { THEMES } from "../shared/limits";
import { type Question, question } from "../shared/quiz";
import { type Draw, drawOf, drawTitle } from "../shared/random";
import type { Text } from "../shared/text";
import { BOOKS } from "../shared/bible";
import { plain } from "./find";
import type { Played } from "./game";
import { line } from "./line";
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

export function draw(db: Database, { count, about }: Draw, seen: Iterable<string> = []): Promise<Question[]> {
  const before = [...seen];
  return drawing(async () => {
    // Some hundred at random are enough to choose a good mix from, and few enough to read quickly.
    const { results } = await db.prepare(
      `SELECT chosen.id, (quiz.data::json -> 'slides' -> chosen.nth)::text AS slide FROM (
         SELECT found.id, found.quiz_id, found.nth FROM (SELECT DISTINCT unnest(asks) AS id FROM quiz_search WHERE id ~ ?1) ready
         JOIN question_search found ON found.id = ready.id JOIN quiz holder ON holder.id = found.quiz_id AND holder.owner_id IS NULL
         ORDER BY found.id = ANY(?2::text[]), random() LIMIT ?3
       ) chosen JOIN quiz ON quiz.id = chosen.quiz_id`,
    ).bind(within(about), before, Math.max(120, count * 6)).all<{ id: string; slide: string }>();
    const some = results.map(({ id, slide }) => ({ ...(JSON.parse(slide) as Question), id })).filter((q) => !slideProblems(q).length);
    if (!some.length) throw new Refused("missing");
    // How long a question stays open goes by its words, as in the ready quizzes.
    return mix(some, count, new Set(before)).map((q) => question.parse({ ...q, seconds: undefined }));
  });
}

/** A quiz that somebody put together on the home page, by its name; null when it is not one. */
export async function drawn(db: Database, quizId: string): Promise<(Played & { quizId: string }) | null> {
  const asked = drawOf(quizId);
  if (!asked) return null;
  const { about } = asked;
  const slides = await draw(db, asked);
  const subject = !about ? null : THEME_NAMES[about] ?? JSON.parse((await db.prepare("SELECT about FROM quiz WHERE id ~ ? AND public = 1 AND owner_id IS NULL LIMIT 1").bind(within(about)).first<{ about: string }>())!.about) as Text;
  return { quizId, title: drawTitle(slides.length, subject), slides, auto: true };
}
