import type { Database, Statement } from "../host/db";
import { slideProblems } from "../shared/check";
import type { Report } from "../shared/protocol";
import { type Question, type Quiz, question } from "../shared/quiz";
import { isGeneral, isRandom } from "../shared/random";
import { type Text, filled } from "../shared/text";
import type { Viewer } from "./auth";
import { resized, without, worded } from "./decided";
import { line } from "./line";
import { Refused, backInLine, need, quizOf, written } from "./quizzes";
import { UNTOUCHED } from "./shelf";

const DIFFERENT = 100; // answers kept for one question of a quiz; past them, a new one takes the place of another
const FIRST = 50; // of which the oldest, that never make room: no flood drives out what was written before it
const QUESTIONS = 300; // that the panel reads at a time, the most reported first
const ROWS = 5000; // and the answers to them
const TRIES = 5;
/** A correction holds all of a person's quizzes that have the question, up to 50 MB of them: ten at once would fill the memory. */
export const oneByOne = line(1, 20);

/** One of the ready quizzes stays ours (updated_at = 0: shelf.ts), so that the next version goes on correcting the rest of it. */
const CHANGED = `UPDATE quiz SET data = ?3, questions = ?5::int, updated_at = CASE WHEN ${UNTOUCHED} THEN 0 ELSE ?4::bigint END, version = version + 1`;
const questionsIn = (quiz: Quiz) => quiz.slides.filter((s) => s.type === "question").length;

const NONE: Text = { ro: "", en: "" };
const sameText = (a: Text, b: Text) => a.ro.trim() === b.ro.trim() && a.en.trim() === b.en.trim();
const options = (q: Question) => q.options.filter((o) => filled(o.text)).map((o) => JSON.stringify([o.text.ro, o.text.en, o.correct]));
const rights = (q: Question) => options({ ...q, options: q.options.filter((o) => o.correct) }).sort().join();
export const sameQuestion = (a: Question, b: Question) => sameText(a.text, b.text) && options(a).join() === options(b).join() && sameText(a.reference, b.reference) && sameText(a.explanation ?? NONE, b.explanation ?? NONE);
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
  if (isRandom(quizId)) quizId = (await db.prepare("SELECT quiz_id FROM question_search WHERE id = ?").bind(asked.id).first<{ quiz_id: string }>())?.quiz_id ?? quizId;
  const row = await db.prepare("SELECT data FROM quiz WHERE id = ?").bind(quizId).first<{ data: string }>();
  const now = row && (JSON.parse(row.data) as Quiz).slides.find(isAsked(asked.id));
  // The question is gone, or was given another right answer since this game began: there is nothing left to correct.
  if (!now || rights(now) !== rights(asked)) return false;
  const again = await db
    .prepare("UPDATE report SET times = times + 1 WHERE quiz_id = ?1 AND question = ?2 AND lower(answer) = lower(?3)")
    .bind(quizId, asked.id, answer)
    .run();
  if (again.meta.changes) return false;
  const add = db.prepare(
    `INSERT INTO report (quiz_id, question, answer, times) SELECT ?1, ?2, ?3, ?4::int WHERE ?4::int > 0 AND EXISTS (SELECT 1 FROM quiz WHERE id = ?1)
     ON CONFLICT (quiz_id, question, lower(answer)) DO UPDATE SET times = report.times + excluded.times`,
  );
  if (!(await mayAdd())) {
    await add.bind(quizId, asked.id, "", 1).run();
    return false;
  }
  await add.bind(quizId, asked.id, answer, 1).run();
  // Too many different ones: after the first ones, the oldest of those written least make room, and stay counted.
  const { results } = await db
    .prepare(
      `DELETE FROM report WHERE id IN (SELECT id FROM report WHERE quiz_id = ?1 AND question = ?2 AND answer <> '' AND lower(answer) <> lower(?3)
         AND id NOT IN (SELECT id FROM report WHERE quiz_id = ?1 AND question = ?2 AND answer <> '' ORDER BY id LIMIT ${FIRST})
         ORDER BY times DESC, id DESC OFFSET ${DIFFERENT - FIRST - 1})
       RETURNING times`,
    )
    .bind(quizId, asked.id, answer)
    .all<{ times: number }>();
  if (results.length) await add.bind(quizId, asked.id, "", results.reduce((n, r) => n + r.times, 0)).run();
  return true;
}

/** What was reported in the quizzes this person looks after: their own, and for the site's owner the ready ones too. */
export class Reports {
  constructor(private readonly db: Database, private readonly viewer: Viewer | null) {}

  private get mine() {
    const viewer = need(this.viewer);
    return [viewer.id, viewer.owner ? 1 : 0] as const;
  }

  async count(): Promise<number> {
    const row = await this.db
      .prepare("SELECT count(DISTINCT r.question) AS n FROM report r JOIN quiz q ON q.id = r.quiz_id WHERE q.owner_id = ?1 OR (q.owner_id IS NULL AND ?2 = 1)")
      .bind(...this.mine)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  /** One for each question, however many quizzes have it: the most reported first. */
  async list(): Promise<Report[]> {
    const mine = this.mine;
    const [questions, rows] = await Promise.all([
      this.db
        .prepare(
          `SELECT r.quiz_id, r.question, (q.data::json -> 'title')::text AS title,
             (SELECT s::text FROM json_array_elements(q.data::json -> 'slides') s WHERE s ->> 'id' = r.question LIMIT 1) AS asked
           FROM (SELECT quiz_id, question, sum(times) AS n FROM report GROUP BY quiz_id, question) r JOIN quiz q ON q.id = r.quiz_id
           WHERE q.owner_id = ?1 OR (q.owner_id IS NULL AND ?2 = 1) ORDER BY r.n DESC, q.n, r.question LIMIT ${QUESTIONS}`,
        )
        .bind(...mine)
        .all<{ quiz_id: string; question: string; title: string; asked: string | null }>(),
      // Each question's first answers come before any question's last ones, so that none hides the others.
      this.db
        .prepare(
          `SELECT r.id, r.quiz_id, r.question, r.answer, r.times FROM report r JOIN quiz q ON q.id = r.quiz_id
           WHERE q.owner_id = ?1 OR (q.owner_id IS NULL AND ?2 = 1)
           ORDER BY row_number() OVER (PARTITION BY r.quiz_id, r.question ORDER BY r.times DESC, r.id DESC) LIMIT ${ROWS}`,
        )
        .bind(...mine)
        .all<{ id: number; quiz_id: string; question: string; answer: string; times: number }>(),
    ]);
    const found = new Map<string, Report>();
    const gone: number[] = [];
    for (const { quiz_id, question: id, title, asked } of questions.results) {
      const wrote = rows.results.filter((r) => r.quiz_id === quiz_id && r.question === id);
      if (!asked) {
        gone.push(...wrote.map((r) => r.id));
        continue;
      }
      const question = JSON.parse(asked) as Question;
      const key = JSON.stringify([question.id, question.text, options(question), question.reference, question.explanation]);
      let report = found.get(key);
      if (!report) found.set(key, (report = { question, quizzes: [], answers: [], ids: [] }));
      report.quizzes.push({ id: quiz_id, title: JSON.parse(title) });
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
    await this.db
      .prepare(
        `DELETE FROM report WHERE id = ANY(?3::bigint[])
         AND quiz_id IN (SELECT id FROM quiz WHERE owner_id = ?1 OR (owner_id IS NULL AND ?2 = 1))`,
      )
      .bind(...this.mine, ids)
      .run();
  }

  /**
   * Corrects a question in every quiz that has it, and gives how many those were. `was` is the question the person saw.
   * In their own quizzes, it is the question with the same id that still asks the same thing. The site's owner corrects
   * it for everyone: also in other people's quizzes, but only where they left it exactly as it was.
   * Whoever is not the owner needs their yes again for a public quiz, as for any other change to it.
   * Its time, points and place are each quiz's own. A game being played has its own copy and the leaderboards stay, so no score changes.
   */
  async correct(quizId: string, was: Question, input: unknown): Promise<{ quizzes: number }> {
    void this.mine; // signed in, before anything else
    const now = proper(input);
    return oneByOne(async () => {
      const { quizzes, ready, places } = await this.change(quizId, was, now);
      // Of the site's own quizzes: every new version has to keep it, so it is written down as a decision.
      if (ready) await this.db.prepare(
        `INSERT INTO doubt (question, decision, decided_at, was, became, places) VALUES (?1, 'written', ?2::bigint, ?3, ?4, ?5)
         ON CONFLICT (question) DO UPDATE SET decision = 'written', decided_at = excluded.decided_at, was = coalesce(doubt.was, excluded.was), became = excluded.became,
           places = CASE WHEN doubt.decision IN ('taken', 'written') THEN doubt.places ELSE excluded.places END`,
      ).bind(was.id, Date.now(), JSON.stringify(was), JSON.stringify(now), JSON.stringify(places)).run();
      return { quizzes };
    });
  }

  /**
   * Puts `now` in place of a question wherever it stands; null takes it out, and only out of the site's own quizzes.
   * `ready`: whether one of those has it.
   */
  async change(quizId: string, was: Question, now: Question | null): Promise<{ quizzes: number; ready: boolean; places: Place[] }> {
    const mine = this.mine, places: Place[] = [];
    let corrected = 0, ready = false;
    const settled = new Set<string>(); // the quizzes that now have the right question
    let seen = false;
    for (let tries = 0; tries < TRIES; tries++) {
      const { results } = await this.db
        .prepare(
          `SELECT id, owner_id, version, data, (owner_id = ?1 OR (owner_id IS NULL AND ?2 = 1)) AS mine FROM quiz
           WHERE (owner_id = ?1 OR ?2 = 1) AND strpos(data, ?3) > 0`,
        )
        .bind(...mine, JSON.stringify(was.id))
        .all<{ id: string; owner_id: string | null; version: number; data: string; mine: boolean | null }>();
      if (!seen) {
        const shown = results.find((r) => r.id === quizId && r.mine);
        if (!shown) throw new Refused("missing");
        if (!(JSON.parse(shown.data) as Quiz).slides.some((s) => isAsked(was.id!)(s) && sameQuestion(s, was))) throw new Refused("changed");
        seen = true;
      }
      const writes: { id: string; place: Place; write: Statement }[] = [];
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
        if (!place) continue;
        const next = now ? { ...quiz, slides } : without(quiz, was.id!);
        const write = this.db
          .prepare(`${CHANGED}${mine[1] ? "" : `, ${backInLine("true", "?4::bigint")}`} WHERE id = ?1 AND version = ?2`)
          .bind(row.id, row.version, written(next), Date.now(), questionsIn(next));
        writes.push({ id: row.id, place, write });
      }
      if (!writes.length) break;
      const wrote = await this.db.batch(writes.map((w) => w.write));
      const done = writes.filter((_, i) => wrote[i]!.meta.changes);
      for (const { id, place } of done) (settled.add(id), places.push(place));
      corrected += done.length;
      // Someone saved one of them at this very moment: that one is read and corrected again.
      if (done.length === writes.length) break;
      if (tries === TRIES - 1) throw new Refused("changed");
    }
    // What was written about the old answer is settled there, and only there: a changed copy keeps its own reports.
    await this.db
      .prepare("DELETE FROM report WHERE question = ?1 AND quiz_id = ANY(?2::text[])")
      .bind(was.id, [...settled])
      .run();
    return { quizzes: corrected, ready, places };
  }

  /** Back to how it was, where it was changed and nobody has changed it since. */
  async putBack(places: Place[], became: Question | null): Promise<void> {
    for (let tries = 0, left = places; left.length; tries++) {
      if (tries === TRIES) throw new Refused("changed");
      const { results } = await this.db.prepare("SELECT id, owner_id, version, data FROM quiz WHERE id = ANY(?::text[])").bind(left.map((p) => p.quiz)).all<{ id: string; owner_id: string | null; version: number; data: string }>();
      const writes: { place: Place; write: Statement }[] = [];
      for (const row of results) {
        const place = left.find((p) => p.quiz === row.id)!, quiz = quizOf(row), id = place.slide.id!, is = quiz.slides.find(isAsked(id));
        let next: Quiz;
        if (became) {
          if (!is || !sameQuestion(is, became)) continue;
          next = { ...quiz, slides: quiz.slides.map((s) => (s === is ? worded(is, place.slide) : s)) };
        } else {
          if (is) continue;
          next = resized(quiz, quiz.slides.toSpliced(place.at, 0, place.slide));
        }
        writes.push({ place, write: this.db.prepare(`${CHANGED} WHERE id = ?1 AND version = ?2`).bind(row.id, row.version, written(next), Date.now(), questionsIn(next)) });
      }
      if (!writes.length) return;
      const wrote = await this.db.batch(writes.map((w) => w.write));
      left = writes.filter((_, i) => !wrote[i]!.meta.changes).map((w) => w.place);
    }
  }
}
