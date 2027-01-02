import { and, desc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { doubt, lower, questionSearch, quiz as quizzes, report as reports } from "../db/schema";
import { type Database, type Orm, list } from "../host/db";
import { slideProblems } from "../shared/check";
import type { Report } from "../shared/protocol";
import { asNumber } from "../shared/numbers";
import { type Question, type Quiz, question } from "../shared/quiz";
import { isGeneral, isRandom } from "../shared/random";
import { type Text, filled } from "../shared/text";
import type { Viewer } from "./auth";
import { resized, without, worded } from "./decided";
import { line } from "./line";
import { Refused, backInLine, lookedAfterBy, need, quizOf, written } from "./quizzes";
import { UNTOUCHED } from "./shelf";

const DIFFERENT = 100; // answers kept for one question of a quiz; past them, a new one takes the place of another
const FIRST = 50; // of which the oldest, that never make room: no flood drives out what was written before it
const QUESTIONS = 300; // that the panel reads at a time, the most reported first
const ROWS = 5000; // and the answers to them
const TRIES = 5;
/** A correction holds all of a person's quizzes that have the question, up to 50 MB of them: ten at once would fill the memory. */
export const oneByOne = line(1, 20);

/** A quiz with a question changed. One of the ready quizzes stays ours (updated_at = 0: shelf.ts), so that the next version goes on correcting the rest of it. */
const changed = (quiz: Quiz, at: number) => ({
  data: written(quiz), questions: quiz.slides.filter((s) => s.type === "question").length, updatedAt: sql`CASE WHEN ${UNTOUCHED} THEN 0 ELSE ${at}::bigint END`, version: sql`${quizzes.version} + 1`,
});
/** The one that was read, unless somebody saved it since. */
const still = (row: { id: string; version: number }) => and(eq(quizzes.id, row.id), eq(quizzes.version, row.version));

const NONE: Text = { ro: "", en: "" };
const sameText = (a: Text, b: Text) => a.ro.trim() === b.ro.trim() && a.en.trim() === b.en.trim();
const options = (q: Question) => q.options.filter((o) => filled(o.text)).map((o) => JSON.stringify([o.text.ro, o.text.en, o.correct]));
const rights = (q: Question) => (q.typed ?? "") + options({ ...q, options: q.options.filter((o) => o.correct) }).sort().join();
export const sameQuestion = (a: Question, b: Question) => sameText(a.text, b.text) && a.typed === b.typed && options(a).join() === options(b).join() && sameText(a.reference, b.reference) && sameText(a.explanation ?? NONE, b.explanation ?? NONE);
export const isAsked = (id: string) => (s: Quiz["slides"][number]): s is Question => s.type === "question" && s.id === id;

/** What somebody wrote, as the database will have it: without the options they left empty. A decision that is kept has to be just what stands in the quizzes, or the next version would see another question there. */
export function proper(input: unknown): Question {
  const parsed = question.safeParse(input);
  if (!parsed.success) throw new Refused("invalid", parsed.error.issues[0]!.message);
  if (slideProblems(parsed.data).length) throw new Refused("problems");
  return JSON.parse(written({ ...parsed.data, options: parsed.data.options.filter((o) => filled(o.text)) })) as Question;
}

/** Where a question stood before it was changed there. */
export interface Place { quiz: string; at: number; slide: Question }

/**
 * Keeps what a player wrote about a question as it was asked. It stores no trace of who, where or when.
 * `mayAdd` is asked whether words nobody wrote before may be kept, or only counted. True back when they were kept.
 */
export async function keepReport(db: Database, quizId: string, asked: Question, answer: string, mayAdd = async () => true): Promise<boolean> {
  if (!asked.id) return false;
  // Of a quiz with other questions in each game: it is written down for a ready quiz that has this one, where it can be corrected.
  if (isRandom(quizId)) quizId = (await db.read.select({ quizId: questionSearch.quizId }).from(questionSearch).where(eq(questionSearch.id, asked.id)))[0]?.quizId ?? quizId;
  const [row] = await db.read.select({ data: quizzes.data }).from(quizzes).where(eq(quizzes.id, quizId));
  const now = row && (JSON.parse(row.data) as Quiz).slides.find(isAsked(asked.id));
  // The question is gone, or was given another right answer since this game began: there is nothing left to correct.
  const same = (q: Question | null | undefined) => Boolean(q) && rights(q!) === rights(asked);
  if (!same(now) && !(now && asked.typed === "number" && same(asNumber(now)))) return false; // a battle may have asked it for its number alone
  const here = and(eq(reports.quizId, quizId), eq(reports.question, asked.id)), said = (answer: string) => eq(lower(reports.answer), lower(sql`${answer}::text`));
  const again = async (db: Orm, answer: string, times: number) => (await db.update(reports).set({ times: sql`${reports.times} + ${times}` }).where(and(here, said(answer))).returning({ id: reports.id })).length > 0;
  if (await db.write((db) => again(db, answer, 1))) return false;
  const may = await mayAdd();
  await db.write(async (db) => {
    const add = async (answer: string, times: number) => void ((await again(db, answer, times)) || (await db.insert(reports).values({ quizId, question: asked.id!, answer, times })));
    // Until this is over the quiz cannot be deleted: a report is of a quiz that is there.
    if (!(await db.select({ id: quizzes.id }).from(quizzes).where(eq(quizzes.id, quizId)).for("key share")).length) return;
    await add(may ? answer : "", 1);
    if (!may) return;
    // Too many different ones: after the first ones, the oldest of those written least make room, and stay counted.
    const wrote = and(here, ne(reports.answer, ""));
    const first = db.select({ id: reports.id }).from(reports).where(wrote).orderBy(reports.id).limit(FIRST);
    const least = db.select({ id: reports.id }).from(reports).where(and(wrote, sql`NOT ${said(answer)}`, notInArray(reports.id, first))).orderBy(desc(reports.times), desc(reports.id)).offset(DIFFERENT - FIRST - 1);
    const gone = await db.delete(reports).where(inArray(reports.id, least)).returning({ times: reports.times });
    if (gone.length) await add("", gone.reduce((n, r) => n + r.times, 0));
  });
  return may;
}

/** What was reported in the quizzes this person looks after: their own, and for the site's owner the ready ones too. */
export class Reports {
  constructor(private readonly db: Database, private readonly viewer: Viewer | null) {}

  private get mine() {
    return lookedAfterBy(need(this.viewer));
  }

  async count(): Promise<number> {
    const { id: who, owner } = need(this.viewer);
    const [row] = await this.db.often(`reports${owner ? " owner" : ""}`, (read) => read.select({ n: sql<number>`count(DISTINCT ${reports.question})` }).from(reports).innerJoin(quizzes, eq(quizzes.id, reports.quizId))
      .where(lookedAfterBy({ id: sql.placeholder("who"), owner })), { who });
    return row!.n;
  }

  /** One for each question, however many quizzes have it: the most reported first. */
  async list(): Promise<Report[]> {
    const { read } = this.db, mine = this.mine;
    const all = read.select({ quizId: reports.quizId, question: reports.question, n: sql<number>`sum(${reports.times})`.as("times_in_all") }).from(reports).groupBy(reports.quizId, reports.question).as("r");
    const [questions, rows] = await Promise.all([
      read.select({
        quizId: all.quizId, question: all.question, title: sql<string>`${quizzes.card}::json ->> 'title'`,
        asked: sql<string | null>`(SELECT s::text FROM json_array_elements(${quizzes.data}::json -> 'slides') s WHERE s ->> 'id' = ${all.question} LIMIT 1)`,
      }).from(all).innerJoin(quizzes, eq(quizzes.id, all.quizId)).where(mine).orderBy(desc(all.n), quizzes.n, all.question).limit(QUESTIONS),
      // Each question's first answers come before any question's last ones, so that none hides the others.
      read.select({ id: reports.id, quizId: reports.quizId, question: reports.question, answer: reports.answer, times: reports.times }).from(reports).innerJoin(quizzes, eq(quizzes.id, reports.quizId)).where(mine)
        .orderBy(sql`row_number() OVER (PARTITION BY ${reports.quizId}, ${reports.question} ORDER BY ${reports.times} DESC, ${reports.id} DESC)`).limit(ROWS),
    ]);
    const found = new Map<string, Report>();
    const gone: number[] = [];
    for (const { quizId, question: id, title, asked } of questions) {
      const wrote = rows.filter((r) => r.quizId === quizId && r.question === id);
      if (!asked) {
        gone.push(...wrote.map((r) => r.id));
        continue;
      }
      const question = JSON.parse(asked) as Question;
      const key = JSON.stringify([question.id, question.text, options(question), question.reference, question.explanation]);
      let report = found.get(key);
      if (!report) found.set(key, (report = { question, quizzes: [], answers: [], ids: [] }));
      report.quizzes.push({ id: quizId, title: JSON.parse(title) });
      for (const r of wrote) {
        report.ids.push(r.id);
        const same = report.answers.find((a) => a.answer.toLowerCase() === r.answer.toLowerCase());
        if (same) same.times += r.times;
        else report.answers.push({ answer: r.answer, times: r.times });
      }
    }
    // Deleted from its quiz since: nobody can see these any more, so what was written goes too.
    if (gone.length) await this.dismiss(gone);
    const times = (r: Report) => r.answers.reduce((n, a) => n + a.times, 0);
    for (const r of found.values()) r.answers.sort((a, b) => Number(!a.answer) - Number(!b.answer) || b.times - a.times);
    return [...found.values()].sort((a, b) => times(b) - times(a));
  }

  /** `ids`: the reports the person saw. One that came meanwhile stays. */
  async dismiss(ids: number[]): Promise<void> {
    const mine = this.mine;
    await this.db.write((db) => db.delete(reports).where(and(sql`${reports.id} = ANY(${list(ids)}::bigint[])`, inArray(reports.quizId, db.select({ id: quizzes.id }).from(quizzes).where(mine)))));
  }

  /**
   * Corrects a question in every quiz that has it, and gives how many those were. `was` is the question the person saw.
   * In their own quizzes, it is the question with the same id that still asks the same thing. The site's owner corrects
   * it for everyone: also in other people's quizzes, but only where they left it exactly as it was.
   * Whoever is not the owner needs their yes again for a public quiz, as for any other change to it.
   * Its time, points and place are each quiz's own. A game being played has its own copy and the leaderboards stay, so no score changes.
   */
  async correct(quizId: string, was: Question, input: unknown): Promise<{ quizzes: number }> {
    need(this.viewer); // signed in, before anything else
    const now = proper(input);
    return oneByOne(async () => {
      const { quizzes, ready, places } = await this.change(quizId, was, now);
      // Of the site's own quizzes: every new version has to keep it, so it is written down as a decision.
      if (ready) await this.db.write((db) => db.insert(doubt).values({ question: was.id!, decision: "written", decidedAt: Date.now(), was: JSON.stringify(was), became: JSON.stringify(now), places: JSON.stringify(places) }).onConflictDoUpdate({
        target: doubt.question, set: {
          decision: "written", decidedAt: sql`excluded.decided_at`, was: sql`coalesce(${doubt.was}, excluded.was)`, became: sql`excluded.became`,
          places: sql`CASE WHEN ${doubt.decision} IN ('taken', 'written') THEN ${doubt.places} ELSE excluded.places END`,
        },
      }));
      return { quizzes };
    });
  }

  /** All that nobody saved meanwhile, in one go; gives those. */
  private async save<T extends { next: Quiz; row: { id: string; version: number }; again?: boolean }>(all: T[]): Promise<T[]> {
    const at = Date.now();
    return this.db.write(async (db) => {
      const done: T[] = [];
      for (const one of all) if ((await db.update(quizzes).set({ ...changed(one.next, at), ...(one.again && backInLine(sql`true`, at)) }).where(still(one.row)).returning({ id: quizzes.id })).length) done.push(one);
      return done;
    });
  }

  /**
   * Puts `now` in place of a question wherever it stands; null takes it out, and only out of the site's own quizzes.
   * `ready`: whether one of those has it.
   */
  async change(quizId: string, was: Question, now: Question | null): Promise<{ quizzes: number; ready: boolean; places: Place[] }> {
    const viewer = need(this.viewer), places: Place[] = [];
    let corrected = 0, ready = false;
    const settled = new Set<string>(); // the quizzes that now have the right question
    let seen = false;
    for (let tries = 0; tries < TRIES; tries++) {
      const results = await this.db.read.select({ id: quizzes.id, owner_id: quizzes.ownerId, version: quizzes.version, data: quizzes.data, mine: sql<boolean | null>`(${lookedAfterBy(viewer)})` }).from(quizzes)
        .where(and(viewer.owner ? undefined : eq(quizzes.ownerId, viewer.id), sql`strpos(${quizzes.data}, ${JSON.stringify(was.id)}) > 0`));
      if (!seen) {
        const shown = results.find((r) => r.id === quizId && r.mine);
        if (!shown) throw new Refused("missing");
        if (!(JSON.parse(shown.data) as Quiz).slides.some((s) => isAsked(was.id!)(s) && sameQuestion(s, was))) throw new Refused("changed");
        seen = true;
      }
      const writes: { row: { id: string; version: number }; place: Place; next: Quiz; again: boolean }[] = [];
      for (const row of results) {
        await new Promise((ok) => setImmediate(ok)); // the games go on between two quizzes
        const quiz = quizOf(row);
        if (!now && (row.owner_id !== null || isGeneral(row.id))) continue; // of a general quiz only the sample: see withDecided
        let place: Place | null = null;
        const slides = quiz.slides.map((s, at) => {
          if (!isAsked(was.id!)(s) || !(row.mine ? sameText(s.text, was.text) : sameQuestion(s, was))) return s;
          if (row.owner_id === null) ready = true;
          if (now && sameQuestion(s, now)) {
            if (row.mine) settled.add(row.id);
            return s;
          }
          place = { quiz: row.id, at, slide: s };
          return now ? worded(s, now) : s;
        });
        if (place) writes.push({ row, place, next: now ? { ...quiz, slides } : without(quiz, was.id!), again: !viewer.owner });
      }
      if (!writes.length) break;
      const done = await this.save(writes);
      for (const { row, place } of done) (settled.add(row.id), places.push(place));
      corrected += done.length;
      // Someone saved one of them at this very moment: that one is read and corrected again.
      if (done.length === writes.length) break;
      if (tries === TRIES - 1) throw new Refused("changed");
    }
    // What was written about the old answer is settled there, and only there: a changed copy keeps its own reports.
    if (settled.size) await this.db.write((db) => db.delete(reports).where(and(eq(reports.question, was.id!), inArray(reports.quizId, [...settled]))));
    return { quizzes: corrected, ready, places };
  }

  /** Back to how it was, where it was changed and nobody has changed it since. */
  async putBack(places: Place[], became: Question | null): Promise<void> {
    for (let tries = 0, left = places; left.length; tries++) {
      if (tries === TRIES) throw new Refused("changed");
      const results = await this.db.read.select({ id: quizzes.id, owner_id: quizzes.ownerId, version: quizzes.version, data: quizzes.data }).from(quizzes).where(inArray(quizzes.id, left.map((p) => p.quiz)));
      const writes: { row: { id: string; version: number }; place: Place; next: Quiz }[] = [];
      for (const row of results) {
        const place = left.find((p) => p.quiz === row.id)!, quiz = quizOf(row), id = place.slide.id!, is = quiz.slides.find(isAsked(id));
        if (became) {
          if (is && sameQuestion(is, became)) writes.push({ row, place, next: { ...quiz, slides: quiz.slides.map((s) => (s === is ? worded(is, place.slide) : s)) } });
        } else if (!is) writes.push({ row, place, next: resized(quiz, quiz.slides.toSpliced(place.at, 0, place.slide)) });
      }
      if (!writes.length) return;
      const done = new Set(await this.save(writes));
      left = writes.filter((w) => !done.has(w)).map((w) => w.place);
    }
  }
}
