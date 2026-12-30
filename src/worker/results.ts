import type { Database } from "../host/db";
import { playable } from "../shared/check";
import { type Slide, quizSchema } from "../shared/quiz";
import { quizOf } from "./quizzes";
import { type OwnResult, type Place, KEPT_DAYS, rulesOf } from "../shared/results";

const HOUR = 3_600_000;
const KEPT_MS = KEPT_DAYS * 24 * HOUR;
const SHOWN = 50;

/** One finished online game of someone who agreed to be on the leaderboard. */
export interface NewResult extends Place { player: string }
/** A quiz, and the hash of a browser's key for it. */
export type Mine = [quizId: string, player: string];

/** What the leaderboards keep: see migrations/0005_results.sql. Nothing older than KEPT_DAYS is ever read, and `sweep` deletes it. */
export class Results {
  constructor(private readonly db: Database) {}

  /** Each player has one row for a quiz: their best game. `results`: in the game's order, which a tie keeps. Nothing is kept if the quiz changed since the game began with `slides`. */
  async save(quizId: string, slides: Slide[], results: NewResult[], now: number) {
    if (!results.length) return;
    const quiz = await this.db.prepare("SELECT owner_id, version, data FROM quiz WHERE id = ?").bind(quizId).first<{ owner_id: string | null; version: number; data: string }>();
    if (!quiz || rulesOf(playable(quizSchema.parse(quizOf(quiz)))) !== rulesOf(slides)) return;
    const put = this.db.prepare(
      `INSERT INTO result (quiz_id, player, name, score, hits, at) SELECT id, ?2, ?3, ?4::int, ?5::int, ?6::bigint FROM quiz WHERE id = ?1 AND version = ?7 AND public = 1
       ON CONFLICT (quiz_id, player) DO UPDATE SET name = excluded.name, score = excluded.score, hits = excluded.hits, at = excluded.at WHERE excluded.score > result.score OR result.at <= ?8`,
    );
    await this.db.batch(results.map((r, i) => put.bind(quizId, r.player, r.name, r.score, r.hits, now + i, quiz.version, now - KEPT_MS)));
  }

  async top(quizId: string, now: number): Promise<Place[]> {
    const { results } = await this.db
      .prepare("SELECT name, score, hits FROM result WHERE quiz_id = ?1 AND at > ?2 ORDER BY score DESC, at LIMIT ?3")
      .bind(quizId, now - KEPT_MS, SHOWN)
      .all<Place>();
    return results;
  }

  /** The quizzes that have results. */
  async quizzes(): Promise<string[]> {
    const { results } = await this.db.prepare("SELECT DISTINCT quiz_id AS id FROM result").all<{ id: string }>();
    return results.map((r) => r.id);
  }

  /** The results of one browser, and their places. */
  async mine(mine: Mine[], now: number): Promise<OwnResult[]> {
    const { results } = await this.db
      .prepare(
        `SELECT r.quiz_id AS "quizId", r.name, r.score, r.hits, r.at, (q.data::json -> 'title')::text AS title,
           (SELECT count(*) + 1 FROM result o WHERE o.quiz_id = r.quiz_id AND o.at > ?2 AND (o.score > r.score OR (o.score = r.score AND o.at < r.at))) AS place
         FROM json_array_elements(?1::json) k JOIN result r ON r.quiz_id = k ->> 0 AND r.player = k ->> 1 JOIN quiz q ON q.id = r.quiz_id
         WHERE r.at > ?2 ORDER BY r.at DESC`,
      )
      .bind(JSON.stringify(mine), now - KEPT_MS)
      .all<Omit<OwnResult, "title" | "until"> & { title: string; at: number }>();
    return results.map(({ at, title, ...r }) => ({ ...r, title: JSON.parse(title), until: at + KEPT_MS }));
  }

  async remove(mine: Mine[]) {
    await this.db.prepare("DELETE FROM result WHERE (quiz_id, player) IN (SELECT k ->> 0, k ->> 1 FROM json_array_elements(?1::json) k)").bind(JSON.stringify(mine)).run();
  }

  /** Every hour: deletes what would be kept for too long before the next time. */
  async sweep(now: number) {
    await this.db.prepare("DELETE FROM result WHERE at <= ?1").bind(now - KEPT_MS + HOUR).run();
  }
}
