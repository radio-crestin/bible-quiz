import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { quiz as quizzes, result, user } from "../db/schema";
import { type Database, list } from "../host/db";
import { playable } from "../shared/check";
import { type Slide, quizSchema } from "../shared/quiz";
import { quizOf } from "./quizzes";
import { type OwnResult, type Place, type Standing, KEPT_DAYS, rulesOf } from "../shared/results";

const HOUR = 3_600_000;
const KEPT_MS = KEPT_DAYS * 24 * HOUR;
const SHOWN = 50;

/** One finished game of an account, with the points it counts for. */
export interface NewResult extends Place { userId: string }
/** A quiz, and the hash of a browser's key for it: whose a result was before they belonged to accounts. */
export type Mine = [quizId: string, player: string];
/** Whose results: an account's, and those that this browser still has from before; `quizId`: of one quiz alone. */
export interface Whose { userId?: string; old: Mine[]; quizId?: string }

const these = ({ userId, old, quizId }: Whose) => or(
  userId === undefined ? undefined : and(eq(result.userId, userId), quizId === undefined ? undefined : eq(result.quizId, quizId)),
  old.length ? sql`(${result.userId} IS NULL AND (${result.quizId}, ${result.player}) IN (SELECT * FROM unnest(${list(old.map(([quiz]) => quiz))}::text[], ${list(old.map(([, player]) => player))}::text[])))` : undefined,
) ?? sql`false`;

/** What the leaderboards keep: see migrations/0002_quizzes.sql and 0013_played_alone.sql. Nothing older than KEPT_DAYS is ever read, and `sweep` deletes it. */
export class Results {
  constructor(private readonly db: Database) {}

  /**
   * Each account has one row for a quiz: their best game, also of two at once. `results`: in the game's order, which a tie keeps. Nothing is kept if the quiz changed since the game began with `slides`,
   * nor of an account that is gone or took itself off the leaderboards, also while the game went on.
   */
  async save(quizId: string, slides: Slide[], results: NewResult[], now: number) {
    if (!results.length) return;
    const [quiz] = await this.db.read.select({ owner_id: quizzes.ownerId, version: quizzes.version, data: quizzes.data }).from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz || rulesOf(playable(quizSchema.parse(quizOf(quiz)))) !== rulesOf(slides)) return;
    const best = new Map<string, NewResult & { at: number }>();
    results.forEach((r, i) => { if (r.score > (best.get(r.userId)?.score ?? -1)) best.set(r.userId, { ...r, at: now + i }); });
    await this.db.write(async (db) => {
      const same = await db.select({ id: quizzes.id }).from(quizzes).where(and(eq(quizzes.id, quizId), eq(quizzes.version, quiz.version), eq(quizzes.public, 1))).for("key share"); // it cannot be deleted meanwhile
      if (!same.length) return;
      const there = await db.select({ id: user.id }).from(user).where(and(sql`${user.id} = ANY(${list([...best.keys()])}::text[])`, sql`${user.onTop} IS NOT FALSE`)).for("share");
      const rows = there.map(({ id }) => { const { userId, name, score, hits, alone, at } = best.get(id)!; return { quizId, player: userId, userId, name, score, hits, alone, at }; });
      if (rows.length) await db.insert(result).values(rows).onConflictDoUpdate({
        target: [result.quizId, result.player], set: { name: sql`excluded.name`, score: sql`excluded.score`, hits: sql`excluded.hits`, alone: sql`excluded.alone`, at: sql`excluded.at` },
        setWhere: or(sql`excluded.score > ${result.score}`, lte(result.at, now - KEPT_MS)),
      });
    });
  }

  async top(quizId: string, now: number): Promise<Place[]> {
    const { placeholder: place } = sql;
    return this.db.often("top", (read) => read.select({ name: result.name, score: result.score, hits: result.hits, alone: result.alone }).from(result)
      .where(and(eq(result.quizId, place("quizId")), gt(result.at, place("since")))).orderBy(desc(result.score), result.at).limit(place("most")), { quizId, since: now - KEPT_MS, most: SHOWN });
  }

  /** The quizzes that have results from before they belonged to accounts. */
  async quizzes(): Promise<string[]> {
    return (await this.db.read.selectDistinct({ id: result.quizId }).from(result).where(isNull(result.userId))).map((r) => r.id);
  }

  /** The results of one person, and their places. */
  async mine(whose: Whose, now: number): Promise<OwnResult[]> {
    const kept = now - KEPT_MS, other = alias(result, "other");
    const rows = await this.db.read.select({
      quizId: result.quizId, name: result.name, score: result.score, hits: result.hits, alone: result.alone, at: result.at, title: sql<string>`${quizzes.card}::json ->> 'title'`,
      place: sql<number>`(SELECT count(*) + 1 FROM ${result} ${other} WHERE ${other.quizId} = ${result.quizId} AND ${other.at} > ${kept} AND (${other.score} > ${result.score} OR (${other.score} = ${result.score} AND ${other.at} < ${result.at})))`,
    }).from(result).innerJoin(quizzes, eq(quizzes.id, result.quizId)).where(and(these(whose), gt(result.at, kept))).orderBy(desc(result.at));
    return rows.map(({ at, title, ...r }) => ({ ...r, title: JSON.parse(title), until: at + KEPT_MS }));
  }

  /**
   * Where an account stands among all: by the sum of its rows on the boards of all public quizzes, each quiz once with its best game. So a good online game of another quiz always adds to it, and one alone half as much.
   * The same points are the same place.
   */
  async standing(userId: string, now: number): Promise<Standing | null> {
    const its = (name: string) => sql<number>`${sql.identifier(name)}`.mapWith(Number);
    const [row] = await this.db.read.select({ points: its("points"), place: its("place"), of: its("of") }).from(sql`(
      WITH totals AS MATERIALIZED (SELECT ${result.userId} AS id, sum(${result.score}) AS points FROM ${result} JOIN ${quizzes} ON ${quizzes.id} = ${result.quizId} AND ${quizzes.public} = 1 WHERE ${result.userId} IS NOT NULL AND ${result.at} > ${now - KEPT_MS} GROUP BY 1)
      SELECT mine.points, (SELECT count(*) + 1 FROM totals WHERE totals.points > mine.points) AS place, (SELECT count(*) FROM totals) AS "of" FROM totals mine WHERE mine.id = ${userId}) AS mine`);
    return row ?? null;
  }

  async remove(whose: Whose) {
    await this.db.write((db) => db.delete(result).where(these(whose)));
  }

  /** Every hour: deletes what would be kept for too long before the next time. */
  async sweep(now: number) {
    await this.db.write((db) => db.delete(result).where(lte(result.at, now - KEPT_MS + HOUR)));
  }
}
