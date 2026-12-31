import type { Database } from "../host/db";
import { quizProblems } from "../shared/check";
import type { Shown } from "../shared/media";
import { type Quiz, quizSchema } from "../shared/quiz";
import type { Text } from "../shared/text";
import { PROVEN } from "./auth";
import { wordsOf } from "./find";
import { Media } from "./media";
import type { Note } from "./plays";
import { Refused, type Standing, quizOf, standingOf } from "./quizzes";

/** How many of a list come at a time. */
const PAGE = 40;
/** So many may look after one domain. */
const OWNERS = 20;
/** How far back the charts go: 12 whole weeks. */
const DAYS = 84;

/** Who made a quiz; null: it is one of the site's own. */
export interface Maker { name: string; email: string }
export interface AdminQuiz { id: string; title: Text; questions: number; standing: Standing; maker: Maker | null; /** 0: it came with the site. */ createdAt: number; sharedAt: number | null; games: number }
export interface AdminQuizFull extends AdminQuiz { version: number; quiz: Quiz; problems: ReturnType<typeof quizProblems>; why: string | null; /** Its pictures and videos, by their id. */ files: Record<string, Shown>; /** One of them is still made ready, so nobody has seen it yet. */ waits: boolean }
export interface AdminPerson { name: string; email: string; createdAt: number; google: boolean; password: boolean; quizzes: number; /** Browsers that are signed in now, and since when the newest of them is. */ signedIn: number; since: number | null }
export interface AdminGame extends Pick<Note, "way" | "began" | "players" | "seen" | "questions" | "score"> { id: string; title: Text | null; ended: number | null; how: "finished" | "stopped" | "left" | null }
export interface AdminDay { day: string; games: number; players: number }
export interface Some<T> { some: T[]; total: number }
export interface Totals { people: number; signedIn: number; quizzes: number; public: number; waiting: number; games: number }

/** Who was named to look after a domain. "proven": they can; "unproven": there is an account with this email, and nothing shows yet that it is theirs; "none": no account there yet. */
export interface AdminOwner { email: string; name: string; state: "proven" | "unproven" | "none" }
/** One of the domains, for the one who sees them all. */
export interface AdminSite { site: string; main: boolean; sender: string; owners: AdminOwner[]; totals: Totals }

export const SHOW = ["all", "waiting", "public", "private", "refused"] as const;
export const QUIZ_SORTS = ["newest", "played", "title"] as const;
export const PEOPLE_SORTS = ["newest", "name", "quizzes"] as const;

const IS: Record<(typeof SHOW)[number], string> = { all: "true", public: "q.public = 1", waiting: "q.public = 0 AND q.share = 'waiting'", refused: "q.public = 0 AND q.share = 'refused'", private: "q.public = 0 AND q.share IS DISTINCT FROM 'waiting' AND q.share IS DISTINCT FROM 'refused'" };
/** Each word that was typed, for LIKE ALL: wordsOf leaves letters and digits alone, so none of them is a wildcard. */
const like = (typed: string) => wordsOf(typed.slice(0, 100)).slice(0, 8).map((w) => `%${w}%`);
const quizColumns = `q.id, card::json ->> 'title' AS title, q.questions, q.public, q.share, q.created_at, q.shared_at, u.name, u.email, coalesce(p.games, 0) AS games`;
const QUIZ = `quiz q LEFT JOIN "user" u ON u.id = q.owner_id LEFT JOIN play p ON p.quiz_id = q.id`;
interface QuizRow { id: string; title: string; questions: number; public: number; share: string | null; created_at: number; shared_at: number | null; name: string | null; email: string | null; games: number }
const quizFrom = (r: QuizRow): AdminQuiz => ({
  id: r.id, title: JSON.parse(r.title), questions: r.questions, standing: standingOf(r), maker: r.email === null ? null : { name: r.name ?? "", email: r.email },
  createdAt: r.created_at, sharedAt: r.shared_at, games: r.games,
});

/**
 * What the site's owner sees of the whole site, and their yes or no to a quiz that is shared. Who asks is checked before any of it: index.ts.
 * Every column is named: nothing here reads a password, a session's key or a sign-in code, nor the code of a running game or the names in it.
 */
export class Admin {
  constructor(private readonly db: Database, private readonly media = new Media(db, "", "")) {}

  async totals(now = Date.now()): Promise<Totals> {
    return (await this.db.prepare(
      `SELECT (SELECT count(*) FROM "user") AS people, (SELECT count(DISTINCT "userId") FROM session WHERE "expiresAt" > ?1::timestamptz) AS "signedIn",
         (SELECT count(*) FROM quiz) AS quizzes, (SELECT count(*) FROM quiz WHERE public = 1) AS public, (SELECT count(*) FROM quiz q WHERE ${IS.waiting}) AS waiting,
         (SELECT coalesce(sum(games), 0) FROM play) AS games`,
    ).bind(new Date(now).toISOString()).first<Totals>())!;
  }

  async owners(): Promise<AdminOwner[]> {
    const { results } = await this.db.prepare(
      `SELECT o.email, coalesce(u.name, '') AS name, CASE WHEN u.id IS NULL THEN 'none' WHEN ${PROVEN} THEN 'proven' ELSE 'unproven' END AS state
       FROM owner o LEFT JOIN "user" u ON lower(u.email) = o.email ORDER BY o.added_at, o.email`,
    ).all<AdminOwner>();
    return results;
  }

  /** From then on, whoever proves this email at this domain looks after it. Once more changes nothing. */
  async addOwner(email: string, now = Date.now()) {
    const { meta } = await this.db.prepare(
      `INSERT INTO owner (email, added_at) SELECT ?1, ?2::bigint WHERE (SELECT count(*) FROM owner WHERE email <> ?1) < ${OWNERS} ON CONFLICT (email) DO UPDATE SET email = excluded.email`,
    ).bind(email, now).run();
    if (!meta.changes) throw new Refused("full");
  }

  /** At once: who they are is asked again with each thing they do. Their account and their quizzes stay theirs. */
  async removeOwner(email: string) {
    await this.db.batch([
      this.db.prepare("DELETE FROM owner WHERE email = ?").bind(email),
      this.db.prepare("DELETE FROM verification WHERE identifier LIKE 'look-after:%' AND value = ?").bind(email), // nor does an older link work, should they be named again
    ]);
  }

  async waiting(): Promise<number> {
    return (await this.db.prepare(`SELECT count(*) AS n FROM quiz q WHERE ${IS.waiting}`).first<{ n: number }>())!.n;
  }

  async quizzes({ search = "", show = "all", sort = "newest", lang = "ro", from = 0 }: { search?: string; show?: (typeof SHOW)[number]; sort?: (typeof QUIZ_SORTS)[number]; lang?: "ro" | "en"; from?: number }): Promise<Some<AdminQuiz>> {
    // The one that waits longest comes first, whatever else is chosen.
    const order = show === "waiting" ? "q.shared_at" : { newest: "q.created_at DESC", played: "games DESC", title: `plain(coalesce(nullif(card::json #>> '{title,${lang}}', ''), card::json #>> '{title,${lang === "ro" ? "en" : "ro"}}', ''))` }[sort];
    const typed = like(search);
    const where = `${IS[show]}${typed.length ? ` AND plain(concat_ws(' ', card::json #>> '{title,ro}', card::json #>> '{title,en}', u.name, u.email)) LIKE ALL (?1::text[])` : ""}`;
    const [found, total] = await this.db.batch<QuizRow & { n: number }>([
      this.db.prepare(`SELECT ${quizColumns} FROM ${QUIZ} WHERE ${where} ORDER BY ${order}, q.n DESC LIMIT ${PAGE} OFFSET ?2`).bind(typed, from),
      this.db.prepare(`SELECT count(*) AS n FROM ${QUIZ} WHERE ${where}`).bind(typed),
    ]);
    return { some: found!.results.map(quizFrom), total: total!.results[0]!.n };
  }

  async quiz(id: string): Promise<AdminQuizFull> {
    const row = await this.db.prepare(`SELECT ${quizColumns}, q.version, q.data, q.owner_id, q.share_why FROM ${QUIZ} WHERE q.id = ?`).bind(id)
      .first<QuizRow & { version: number; data: string; owner_id: string | null; share_why: string | null }>();
    if (!row) throw new Refused("missing");
    const quiz = quizSchema.parse(quizOf(row)), { files, waits } = await this.media.toPlay(quiz.slides);
    return { ...quizFrom(row), version: row.version, quiz, problems: quizProblems(quiz), why: row.share_why, files, waits };
  }

  /** Into the public list. `version` is the one that was read: if its maker changed it since, it has to be read again. */
  async approve(id: string, version: number): Promise<AdminQuizFull> {
    const quiz = await this.quiz(id);
    if (quiz.version !== version || quiz.standing !== "waiting") throw new Refused("changed");
    if (quiz.problems.length) throw new Refused("problems");
    if (quiz.waits) throw new Refused("preparing");
    return this.decide(id, version, "public = 1, share = NULL, share_why = NULL", "share = 'waiting'");
  }

  /** Not into the public list, or out of it again. The site's own quizzes have a switch of their own, where they are edited. */
  async refuse(id: string, version: number, why: string): Promise<AdminQuizFull> {
    return this.decide(id, version, "public = 0, share = 'refused', share_why = ?3", "owner_id IS NOT NULL AND (public = 1 OR share = 'waiting')", why || null);
  }

  private async decide(id: string, version: number, set: string, where: string, ...values: (string | null)[]) {
    const { meta } = await this.db.prepare(`UPDATE quiz SET ${set}, shared_at = NULL WHERE id = ?1 AND version = ?2 AND ${where}`).bind(id, version, ...values).run();
    if (!meta.changes) throw new Refused("changed");
    return this.quiz(id);
  }

  async people({ search = "", sort = "newest", signedIn = false, from = 0 }: { search?: string; sort?: (typeof PEOPLE_SORTS)[number]; signedIn?: boolean; from?: number }, now = Date.now()): Promise<Some<AdminPerson>> {
    const typed = like(search), at = new Date(now).toISOString();
    const order = { newest: `u."createdAt" DESC`, name: "plain(u.name) = '', plain(u.name)", quizzes: "quizzes DESC" }[sort];
    const FROM = `"user" u LEFT JOIN (SELECT "userId", count(*) AS n, max("createdAt") AS since FROM session WHERE "expiresAt" > ?2::timestamptz GROUP BY "userId") s ON s."userId" = u.id`;
    const where = `?2::text <> ''${signedIn ? " AND s.n > 0" : ""}${typed.length ? " AND plain(concat_ws(' ', u.name, u.email)) LIKE ALL (?1::text[])" : ""}`;
    const has = (what: string) => `EXISTS (SELECT 1 FROM account a WHERE a."userId" = u.id AND ${what})`;
    const [found, total] = await this.db.batch<Record<string, any>>([
      this.db.prepare(
        `SELECT u.name, u.email, u."createdAt", ${has(`a."providerId" = 'google'`)} AS google, ${has("a.password IS NOT NULL")} AS password,
           (SELECT count(*) FROM quiz WHERE owner_id = u.id) AS quizzes, coalesce(s.n, 0) AS "signedIn", s.since
         FROM ${FROM} WHERE ${where} ORDER BY ${order}, u.id LIMIT ${PAGE} OFFSET ?3`,
      ).bind(typed, at, from),
      this.db.prepare(`SELECT count(*) AS n FROM ${FROM} WHERE ${where}`).bind(typed, at),
    ]);
    return {
      some: found!.results.map((r) => ({ ...r, createdAt: new Date(r.createdAt).getTime(), since: r.since && new Date(r.since).getTime() }) as AdminPerson),
      total: total!.results[0]!.n,
    };
  }

  /** The history, the newest first. */
  async games({ from = 0 }: { from?: number } = {}): Promise<Some<AdminGame>> {
    const [found, total] = await this.db.batch<Record<string, any>>([
      this.db.prepare(
        `SELECT g.id, q.card::json ->> 'title' AS title, g.way, g.began, g.ended, g.how, g.players, g.seen, g.questions, g.score
         FROM game g LEFT JOIN quiz q ON q.id = g.quiz_id ORDER BY g.began DESC, g.id LIMIT ${PAGE} OFFSET ?1`,
      ).bind(from),
      this.db.prepare("SELECT count(*) AS n FROM game"),
    ]);
    return { some: found!.results.map((r) => ({ ...r, title: r.title && JSON.parse(r.title) }) as AdminGame), total: total!.results[0]!.n };
  }

  /** How many games began on each of the last days, as they are counted in Romania, and how many played in them. Every day is there, also an empty one. */
  async days(now = Date.now()): Promise<{ days: AdminDay[]; /** The first game in the history. */ first: number | null }> {
    const [days, first] = await this.db.batch<Record<string, any>>([
      this.db.prepare(
        `WITH today AS (SELECT (to_timestamp(?1::bigint / 1000.0) AT TIME ZONE 'Europe/Bucharest')::date AS day)
         SELECT to_char(d, 'YYYY-MM-DD') AS day, count(g.id) AS games, coalesce(sum(g.players), 0) AS players
         FROM today, generate_series(today.day - ${DAYS - 1}, today.day, interval '1 day') d
         LEFT JOIN game g ON g.began >= ?1::bigint - ${(DAYS + 1) * 86_400_000}::bigint AND (to_timestamp(g.began / 1000.0) AT TIME ZONE 'Europe/Bucharest')::date = d::date
         GROUP BY d ORDER BY d`,
      ).bind(now),
      this.db.prepare("SELECT min(began) AS first FROM game"),
    ]);
    return { days: days!.results as AdminDay[], first: first!.results[0]!.first };
  }
}
