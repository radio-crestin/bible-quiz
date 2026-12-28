import { slideProblems } from "../shared/check";
import type { Report } from "../shared/protocol";
import { type Question, type Quiz, questionSchema } from "../shared/quiz";
import type { Text } from "../shared/text";
import type { Viewer } from "./auth";
import { Refused, need } from "./quizzes";

const DIFFERENT = 30; // answers kept for one question of a quiz; the ones after them are only counted
const AT_ONCE = 500; // rows the panel reads at a time, the oldest first
const TRIES = 5;

const sameText = (a: Text, b: Text) => a.ro.trim() === b.ro.trim() && a.en.trim() === b.en.trim();
const options = (q: Question) => q.options.map((o) => JSON.stringify([o.text.ro, o.text.en, o.correct])).sort().join();
const rights = (q: Question) => options({ ...q, options: q.options.filter((o) => o.correct) });
const sameQuestion = (a: Question, b: Question) => sameText(a.text, b.text) && options(a) === options(b);
const isAsked = (id: string) => (s: Quiz["slides"][number]): s is Question => s.type === "question" && s.id === id;

/** Keeps what a player wrote about a question as it was asked. It stores no trace of who, where or when. */
export async function keepReport(db: D1Database, quizId: string, asked: Question, answer: string): Promise<void> {
  if (!asked.id) return;
  const row = await db.prepare("SELECT data FROM quiz WHERE id = ?").bind(quizId).first<{ data: string }>();
  const now = row && (JSON.parse(row.data) as Quiz).slides.find(isAsked(asked.id));
  // The question is gone, or was given another right answer since this game began: there is nothing left to correct.
  if (!now || rights(now) !== rights(asked)) return;
  await db
    .prepare(
      `INSERT INTO report (quiz_id, question, answer)
       SELECT ?1, ?2, CASE
         WHEN EXISTS (SELECT 1 FROM report WHERE quiz_id = ?1 AND question = ?2 AND answer = ?3) THEN ?3
         WHEN (SELECT count(*) FROM report WHERE quiz_id = ?1 AND question = ?2) < ${DIFFERENT} THEN ?3
         ELSE '' END
       WHERE EXISTS (SELECT 1 FROM quiz WHERE id = ?1)
       ON CONFLICT (quiz_id, question, answer) DO UPDATE SET times = times + 1`,
    )
    .bind(quizId, asked.id, answer)
    .run();
}

/** What was reported in the quizzes this person looks after: their own, and for the site's owner the ready ones too. */
export class Reports {
  constructor(private readonly db: D1Database, private readonly viewer: Viewer | null) {}

  private get mine() {
    const viewer = need(this.viewer);
    return [viewer.id, viewer.owner ? 1 : 0] as const;
  }

  async count(): Promise<number> {
    const row = await this.db
      .prepare("SELECT count(DISTINCT r.question) AS n FROM report r JOIN quiz q ON q.id = r.quiz_id WHERE q.owner_id = ?1 OR (q.owner_id IS NULL AND ?2)")
      .bind(...this.mine)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  /** One for each question, however many quizzes have it: the most reported first. */
  async list(): Promise<Report[]> {
    const { results } = await this.db
      .prepare(
        `SELECT r.id, r.quiz_id, r.answer, r.times, q.data -> '$.title' AS title,
           (SELECT s.value FROM json_each(q.data, '$.slides') s WHERE s.value ->> '$.id' = r.question LIMIT 1) AS asked
         FROM report r JOIN quiz q ON q.id = r.quiz_id WHERE q.owner_id = ?1 OR (q.owner_id IS NULL AND ?2)
         ORDER BY r.id LIMIT ${AT_ONCE}`,
      )
      .bind(...this.mine)
      .all<{ id: number; quiz_id: string; answer: string; times: number; title: string; asked: string | null }>();
    const found = new Map<string, Report>();
    for (const r of results) {
      if (!r.asked) continue;
      const question = JSON.parse(r.asked) as Question;
      const key = JSON.stringify([question.id, question.text, options(question)]);
      let report = found.get(key);
      if (!report) found.set(key, (report = { question, quizzes: [], answers: [], ids: [] }));
      report.ids.push(r.id);
      if (!report.quizzes.some((q) => q.id === r.quiz_id)) report.quizzes.push({ id: r.quiz_id, title: JSON.parse(r.title) });
      const same = report.answers.find((a) => a.answer.toLowerCase() === r.answer.toLowerCase());
      if (same) same.times += r.times;
      else report.answers.push({ answer: r.answer, times: r.times });
    }
    // Deleted from its quiz since: nobody can see these any more, so what was written goes too.
    const gone = results.filter((r) => !r.asked).map((r) => r.id);
    if (gone.length) await this.dismiss(gone);
    const times = (r: Report) => r.answers.reduce((n, a) => n + a.times, 0);
    for (const r of found.values()) r.answers.sort((a, b) => Number(!a.answer) - Number(!b.answer) || b.times - a.times);
    return [...found.values()].sort((a, b) => times(b) - times(a));
  }

  /** `ids`: the reports the person saw. One that came meanwhile stays. */
  async dismiss(ids: number[]): Promise<void> {
    await this.db
      .prepare(
        `DELETE FROM report WHERE id IN (SELECT value FROM json_each(?3))
         AND quiz_id IN (SELECT id FROM quiz WHERE owner_id = ?1 OR (owner_id IS NULL AND ?2))`,
      )
      .bind(...this.mine, JSON.stringify(ids))
      .run();
  }

  /**
   * Corrects a question in every quiz that has it, and gives how many those were. `was` is the question the person saw.
   * In their own quizzes, it is the question with the same id that still asks the same thing. The site's owner corrects
   * it for everyone: also in other people's quizzes, but only where they left it exactly as it was.
   * Its time, points and place are each quiz's own. A game being played has its own copy, so no score changes.
   */
  async correct(quizId: string, was: Question, input: unknown): Promise<{ quizzes: number }> {
    const mine = this.mine;
    const parsed = questionSchema.safeParse(input);
    if (!parsed.success) throw new Refused("invalid", parsed.error.issues[0]!.message);
    const now = parsed.data;
    if (slideProblems(now).length) throw new Refused("problems");

    let corrected = 0;
    let seen = false;
    for (let tries = 0; tries < TRIES; tries++) {
      const { results } = await this.db
        .prepare(
          `SELECT id, version, data, (owner_id = ?1 OR (owner_id IS NULL AND ?2)) AS mine FROM quiz
           WHERE (owner_id = ?1 OR ?2) AND instr(data, ?3)`,
        )
        .bind(...mine, JSON.stringify(was.id))
        .all<{ id: string; version: number; data: string; mine: number | null }>();
      if (!seen) {
        const shown = results.find((r) => r.id === quizId && r.mine);
        if (!shown) throw new Refused("missing");
        if (!(JSON.parse(shown.data) as Quiz).slides.some((s) => isAsked(was.id!)(s) && sameQuestion(s, was))) throw new Refused("changed");
        seen = true;
      }
      const writes = results.flatMap((row) => {
        const quiz = JSON.parse(row.data) as Quiz;
        let changed = false;
        const slides = quiz.slides.map((s) => {
          if (!isAsked(was.id!)(s) || !(row.mine ? sameText(s.text, was.text) : sameQuestion(s, was))) return s;
          if (sameQuestion(s, now) && sameText(s.reference, now.reference)) return s;
          changed = true;
          return { ...s, text: now.text, options: now.options, reference: now.reference };
        });
        if (!changed) return [];
        return this.db
          .prepare("UPDATE quiz SET data = ?3, updated_at = ?4, version = version + 1 WHERE id = ?1 AND version = ?2")
          .bind(row.id, row.version, JSON.stringify({ ...quiz, slides }), Date.now());
      });
      if (!writes.length) break;
      const done = (await this.db.batch(writes)).filter((r) => r.meta.changes).length;
      corrected += done;
      // Someone saved one of them at this very moment: that one is read and corrected again.
      if (done === writes.length) break;
      if (tries === TRIES - 1) throw new Refused("changed");
    }
    // What was written about the old answer is settled everywhere it was corrected.
    await this.db
      .prepare(
        `DELETE FROM report WHERE question = ?3 AND quiz_id IN (SELECT q.id FROM quiz q, json_each(q.data, '$.slides') s
         WHERE (q.owner_id = ?1 OR ?2) AND s.value ->> '$.id' = ?3 AND json(s.value -> '$.options') = json(?4) AND json(s.value -> '$.text') = json(?5))`,
      )
      .bind(...mine, was.id, JSON.stringify(now.options), JSON.stringify(now.text))
      .run();
    return { quizzes: corrected };
  }
}
