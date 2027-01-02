import { type SQL, type SQLWrapper, and, count, desc, eq, gt, isNotNull, isNull, like as looksLike, or, sql } from "drizzle-orm";
import { account, game, owner, play, quiz as quizzes, session, user, verification, wishLimit } from "../db/schema";
import { type Database, list } from "../host/db";
import { quizProblems } from "../shared/check";
import type { Shown } from "../shared/media";
import { type Quiz, quizSchema } from "../shared/quiz";
import type { Text } from "../shared/text";
import { PROVEN } from "./auth";
import { WISHES } from "./choose";
import { wordsOf } from "./find";
import { Media } from "./media";
import type { Note } from "./plays";
import { Refused, type Standing, quizOf, standingOf } from "./quizzes";

/** How many of a list come at a time. */
export const PAGE = 40;
/** So many may look after one domain. */
const OWNERS = 20;
/** How far back the charts go: 12 whole weeks. */
const DAYS = 84;

/** Who made a quiz; null: it is one of the site's own. */
export interface Maker { name: string; email: string }
export interface AdminQuiz { id: string; title: Text; questions: number; standing: Standing; /** The owner hides it: nobody but its maker finds or plays it. */ hidden: boolean; /** Its maker shared its link. */ link: boolean; maker: Maker | null; /** 0: it came with the site. */ createdAt: number; sharedAt: number | null; games: number }
export interface AdminQuizFull extends AdminQuiz { version: number; quiz: Quiz; problems: ReturnType<typeof quizProblems>; why: string | null; /** Its pictures and videos, by their id. */ files: Record<string, Shown>; /** One of them is still made ready, so nobody has seen it yet. */ waits: boolean }
export interface AdminPerson { name: string; email: string; createdAt: number; google: boolean; apple: boolean; password: boolean; quizzes: number; /** Browsers that are signed in now, and since when the newest of them is. */ signedIn: number; since: number | null; /** How many quizzes a day they may describe. */ searches: number }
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

const hidden = eq(quizzes.public, 0);
const IS: Record<(typeof SHOW)[number], SQL | undefined> = {
  all: undefined, public: eq(quizzes.public, 1), waiting: and(hidden, eq(quizzes.share, "waiting")), refused: and(hidden, eq(quizzes.share, "refused")),
  private: and(hidden, sql`coalesce(${quizzes.share}, 'no') NOT IN ('waiting', 'refused')`),
};
/** Each word that was typed, for LIKE ALL: wordsOf leaves letters and digits alone, so none of them is a wildcard. */
const like = (typed: string) => wordsOf(typed.slice(0, 100)).slice(0, 8).map((w) => `%${w}%`);
/** That all of these words are in what it says somewhere: plain() (migrations/0003_search.sql) takes capitals and marks off. */
const has = (words: string[], ...where: SQLWrapper[]) => (words.length ? sql`plain(concat_ws(' ', ${sql.join(where, sql`, `)})) LIKE ALL (${list(words)}::text[])` : undefined);
const titleIn = (lang: "ro" | "en") => sql`(${quizzes.card}::json -> 'title' ->> ${lang}::text)`;
const games = sql<number>`coalesce(${play.games}, 0)`;
const quizColumns = {
  id: quizzes.id, title: sql<string>`${quizzes.card}::json ->> 'title'`, questions: quizzes.questions, public: quizzes.public, share: quizzes.share, hidden: quizzes.hidden, linked: quizzes.linked, created_at: quizzes.createdAt, shared_at: quizzes.sharedAt,
  name: user.name, email: user.email, games,
};
interface QuizRow { id: string; title: string; questions: number; public: number; share: string | null; hidden: string | null; linked: boolean; created_at: number; shared_at: number | null; name: string | null; email: string | null; games: number }
const quizFrom = (r: QuizRow): AdminQuiz => ({
  id: r.id, title: JSON.parse(r.title), questions: r.questions, standing: standingOf(r), hidden: r.hidden !== null, link: r.linked, maker: r.email === null ? null : { name: r.name ?? "", email: r.email },
  createdAt: r.created_at, sharedAt: r.shared_at, games: r.games,
});

/**
 * What the site's owner sees of the whole site, and their yes or no to a quiz that is shared. Who asks is checked before any of it: index.ts.
 * Every column is named: nothing here reads a password, a session's key or a sign-in code, nor the code of a running game or the names in it.
 */
export class Admin {
  constructor(private readonly db: Database, private readonly media = new Media(db, "", "")) {}

  async totals(now = Date.now()): Promise<Totals> {
    const { read } = this.db;
    const [[people], [signedIn], [all], [played]] = await Promise.all([
      read.select({ n: count() }).from(user),
      read.select({ n: sql<number>`count(DISTINCT ${session.userId})` }).from(session).where(gt(session.expiresAt, new Date(now))),
      read.select({ quizzes: count(), public: sql<number>`count(*) FILTER (WHERE ${IS.public})`, waiting: sql<number>`count(*) FILTER (WHERE ${IS.waiting})` }).from(quizzes),
      read.select({ n: sql<number>`coalesce(sum(${play.games}), 0)` }).from(play),
    ]);
    return { people: people!.n, signedIn: signedIn!.n, ...all!, games: played!.n };
  }

  async owners(): Promise<AdminOwner[]> {
    return this.db.read.select({
      email: owner.email, name: sql<string>`coalesce(${user.name}, '')`, state: sql<AdminOwner["state"]>`CASE WHEN ${user.id} IS NULL THEN 'none' WHEN ${PROVEN} THEN 'proven' ELSE 'unproven' END`,
    }).from(owner).leftJoin(user, eq(sql`lower(${user.email})`, owner.email)).orderBy(owner.addedAt, owner.email);
  }

  /** From then on, whoever proves this email at this domain looks after it. Once more changes nothing. */
  async addOwner(email: string, now = Date.now()) {
    await this.db.write(async (db) => {
      const there = await db.select({ email: owner.email }).from(owner);
      if (there.some((o) => o.email === email)) return;
      if (there.length >= OWNERS) throw new Refused("full");
      await db.insert(owner).values({ email, addedAt: now });
    });
  }

  /** At once: who they are is asked again with each thing they do. Their account and their quizzes stay theirs. */
  async removeOwner(email: string) {
    await this.db.write(async (db) => {
      await db.delete(owner).where(eq(owner.email, email));
      await db.delete(verification).where(and(looksLike(verification.identifier, "look-after:%"), eq(verification.value, email))); // nor does an older link work, should they be named again
    });
  }

  async waiting(): Promise<number> {
    return (await this.db.read.select({ n: count() }).from(quizzes).where(IS.waiting))[0]!.n;
  }

  async quizzes({ search = "", show = "all", sort = "newest", lang = "ro", from = 0 }: { search?: string; show?: (typeof SHOW)[number]; sort?: (typeof QUIZ_SORTS)[number]; lang?: "ro" | "en"; from?: number }): Promise<Some<AdminQuiz>> {
    // The one that waits longest comes first, whatever else is chosen.
    const order = show === "waiting" ? quizzes.sharedAt : { newest: desc(quizzes.createdAt), played: desc(games), title: sql`plain(coalesce(nullif(${titleIn(lang)}, ''), ${titleIn(lang === "ro" ? "en" : "ro")}, ''))` }[sort];
    const where = and(IS[show], has(like(search), titleIn("ro"), titleIn("en"), user.name, user.email));
    const [found, [total]] = await Promise.all([
      this.all().where(where).orderBy(order, desc(quizzes.n)).limit(PAGE).offset(from),
      this.db.read.select({ n: count() }).from(quizzes).leftJoin(user, eq(user.id, quizzes.ownerId)).where(where),
    ]);
    return { some: found.map(quizFrom), total: total!.n };
  }

  private all() {
    return this.db.read.select(quizColumns).from(quizzes).leftJoin(user, eq(user.id, quizzes.ownerId)).leftJoin(play, eq(play.quizId, quizzes.id));
  }

  async quiz(id: string): Promise<AdminQuizFull> {
    const [row] = await this.db.read.select({ ...quizColumns, version: quizzes.version, data: quizzes.data, owner_id: quizzes.ownerId, share_why: quizzes.shareWhy })
      .from(quizzes).leftJoin(user, eq(user.id, quizzes.ownerId)).leftJoin(play, eq(play.quizId, quizzes.id)).where(eq(quizzes.id, id));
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
    return this.decide(id, version, { public: 1, share: null, shareWhy: null, hidden: null }, eq(quizzes.share, "waiting"));
  }

  /** Not into the public list, or out of it again. The site's own quizzes have a switch of their own, where they are edited. */
  async refuse(id: string, version: number, why: string): Promise<AdminQuizFull> {
    return this.decide(id, version, { public: 0, share: "refused", shareWhy: why || null }, and(isNotNull(quizzes.ownerId), or(eq(quizzes.public, 1), eq(quizzes.share, "waiting"))));
  }

  /** Hides it from everybody but its maker, wherever it stood and whoever has its link: one that is shared by link alone is read by nobody first, so this is how the owner takes it down. */
  async hide(id: string): Promise<AdminQuizFull> {
    await this.db.write((db) => db.update(quizzes).set({ hidden: sql`CASE WHEN ${quizzes.public} = 1 THEN 'public' ELSE 'other' END`, public: 0 }).where(and(eq(quizzes.id, id), isNotNull(quizzes.ownerId), isNull(quizzes.hidden))));
    return this.quiz(id);
  }

  /** Shows it again, where it stood: also in the public list, unless its maker said something else about it meanwhile. `version` is the one that was read, as its maker may have changed it. */
  async show(id: string, version: number): Promise<AdminQuizFull> {
    const quiz = await this.quiz(id);
    if (!quiz.hidden) return quiz;
    const [row] = await this.db.read.select({ hidden: quizzes.hidden, share: quizzes.share }).from(quizzes).where(eq(quizzes.id, id));
    const listed = row?.hidden === "public" && row.share === null;
    if (listed && quiz.problems.length) throw new Refused("problems");
    if (listed && quiz.waits) throw new Refused("preparing");
    const done = await this.db.write((db) => db.update(quizzes).set({ hidden: null, ...(listed && { public: 1 }) }).where(and(eq(quizzes.id, id), eq(quizzes.version, version), listed ? isNull(quizzes.share) : undefined)).returning({ id: quizzes.id }));
    if (!done.length) throw new Refused("changed");
    return this.quiz(id);
  }

  private async decide(id: string, version: number, set: Partial<typeof quizzes.$inferInsert>, where: SQL | undefined) {
    const done = await this.db.write((db) => db.update(quizzes).set({ ...set, sharedAt: null }).where(and(eq(quizzes.id, id), eq(quizzes.version, version), where)).returning({ id: quizzes.id }));
    if (!done.length) throw new Refused("changed");
    return this.quiz(id);
  }

  async people({ search = "", sort = "newest", signedIn = false, from = 0 }: { search?: string; sort?: (typeof PEOPLE_SORTS)[number]; signedIn?: boolean; from?: number }, now = Date.now()): Promise<Some<AdminPerson>> {
    const { read } = this.db;
    const open = read.select({ userId: session.userId, n: count().as("n"), since: sql<Date>`max(${session.createdAt})`.as("since") }).from(session).where(gt(session.expiresAt, new Date(now))).groupBy(session.userId).as("open");
    const way = (what: SQL | undefined) => sql<boolean>`EXISTS (SELECT 1 FROM ${account} WHERE ${and(eq(account.userId, user.id), what)})`;
    const made = sql<number>`(SELECT count(*) FROM ${quizzes} WHERE ${quizzes.ownerId} = ${user.id})`;
    const name = sql`plain(${user.name})`;
    const order = { newest: [desc(user.createdAt)], name: [sql`${name} = ''`, name], quizzes: [desc(made)] }[sort];
    const where = and(signedIn ? gt(open.n, 0) : undefined, has(like(search), user.name, user.email));
    const [found, [total]] = await Promise.all([
      read.select({
        name: user.name, email: user.email, createdAt: user.createdAt, google: way(eq(account.providerId, "google")), apple: way(eq(account.providerId, "apple")), password: way(isNotNull(account.password)),
        quizzes: made, signedIn: sql<number>`coalesce(${open.n}, 0)`, since: open.since, searches: sql<number>`coalesce(${wishLimit.searches}, ${WISHES.each}::int)`,
      }).from(user).leftJoin(open, eq(open.userId, user.id)).leftJoin(wishLimit, eq(wishLimit.userId, user.id)).where(where).orderBy(...order, user.id).limit(PAGE).offset(from),
      read.select({ n: count() }).from(user).leftJoin(open, eq(open.userId, user.id)).where(where),
    ]);
    return { some: found.map((r) => ({ ...r, createdAt: r.createdAt.getTime(), since: r.since && r.since.getTime() })), total: total!.n };
  }

  /** How many quizzes a day this person may describe from now on, also today. */
  async setSearches(email: string, n: number): Promise<{ searches: number }> {
    await this.db.write(async (db) => {
      const [who] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
      if (!who) throw new Refused("missing");
      if (n === WISHES.each) await db.delete(wishLimit).where(eq(wishLimit.userId, who.id));
      else await db.insert(wishLimit).values({ userId: who.id, searches: n }).onConflictDoUpdate({ target: wishLimit.userId, set: { searches: n } });
    });
    return { searches: n };
  }

  /** The history, the newest first. */
  async games({ from = 0 }: { from?: number } = {}): Promise<Some<AdminGame>> {
    const [found, [total]] = await Promise.all([
      this.db.read.select({
        id: game.id, title: sql<string | null>`${quizzes.card}::json ->> 'title'`, way: sql<AdminGame["way"]>`${game.way}`, began: game.began, ended: game.ended, how: game.how, players: game.players, seen: game.seen,
        questions: game.questions, score: game.score,
      }).from(game).leftJoin(quizzes, eq(quizzes.id, game.quizId)).orderBy(desc(game.began), game.id).limit(PAGE).offset(from),
      this.db.read.select({ n: count() }).from(game),
    ]);
    return { some: found.map((r) => ({ ...r, title: r.title && JSON.parse(r.title) })), total: total!.n };
  }

  /** How many games began on each of the last days, as they are counted in Romania, and how many played in them. Every day is there, also an empty one. */
  async days(now = Date.now()): Promise<{ days: AdminDay[]; /** The first game in the history. */ first: number | null }> {
    const here = (at: SQLWrapper) => sql`(to_timestamp(${at} / 1000.0) AT TIME ZONE 'Europe/Bucharest')::date`;
    const today = here(sql`${now}::bigint`), day = sql`day::date`;
    const [days, [first]] = await Promise.all([
      this.db.read.select({ day: sql<string>`to_char(day, 'YYYY-MM-DD')`, games: count(game.id), players: sql<number>`coalesce(sum(${game.players}), 0)` })
        .from(sql`generate_series(${today} - ${DAYS - 1}::int, ${today}, interval '1 day') AS day`)
        .leftJoin(game, and(gt(game.began, now - (DAYS + 1) * 86_400_000), sql`${here(game.began)} = ${day}`)).groupBy(sql`day`).orderBy(sql`day`),
      this.db.read.select({ first: sql<number | null>`min(${game.began})` }).from(game),
    ]);
    return { days, first: first!.first };
  }
}
