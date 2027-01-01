import { type Placeholder, type SQL, and, asc, count as counted, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { play, quiz as quizzes, quizSearch, result, site } from "../db/schema";
import type { Database } from "../host/db";
import { playable, quizProblems } from "../shared/check";
import { EBIBLIA, MADE } from "../shared/limits";
import { isGeneral } from "../shared/random";
import { LIMITS, type Question, type Quiz, quizSchema } from "../shared/quiz";
import { rulesOf } from "../shared/results";
import { passage } from "../shared/bible";
import { type Text, filled } from "../shared/text";
import type { Order, Sort } from "../shared/protocol";
import type { Viewer } from "./auth";
import { matching } from "./find";
import { Media } from "./media";
import { line } from "./line";
import { type OnShelf, inOrder } from "./plays";
import { type Asked, type Found, distinct, findQuestions, withPublic, withoutAnswer } from "./questions";
import { seek } from "./seek";

const PER_PERSON = 200;

export type Fault = "signin" | "missing" | "invalid" | "changed" | "owner" | "full" | "taken" | "problems" | "slow" | "mail-often" | "mail-full" | "big" | "kind" | "room" | "busy" | "away" | "preparing" | "ai" | "ai-often" | "ai-nobody" | "ai-full" | "hidden";
const STATUS = { signin: 401, owner: 403, missing: 404, changed: 409, invalid: 422, problems: 422, full: 429, taken: 409, slow: 429, "mail-often": 429, "mail-full": 429, big: 413, kind: 415, room: 429, busy: 429, away: 503, preparing: 409, ai: 503, "ai-often": 429, "ai-nobody": 429, "ai-full": 429, hidden: 403 } as const;

/** Something the person can understand and act on; the panel has words for each. */
export class Refused extends Error {
  readonly status: (typeof STATUS)[Fault];
  /** `detail` says what is wrong in English, for an assistant; `at` says where, for the panel's own words. */
  constructor(readonly fault: Fault, readonly detail?: string, readonly at?: { path: (string | number)[]; code: string }) {
    super(detail ? `${fault}: ${detail}` : fault);
    this.status = STATUS[fault];
  }
}

/** Where a quiz stands on its way to the public list: only the site's owner lets it in. */
export type Standing = "private" | "waiting" | "public" | "refused";
/** What its maker sees of that. `asked`: they have said yes or no to it. `why`: the owner's words, if it was refused. `link`: they shared its link, so whoever has it can play. `hidden`: the site's owner hides it, so nobody else can, whatever the rest says. */
export interface Shared { standing: Standing; asked: boolean; why?: string; link?: true; hidden?: true }
/** What anybody is told of a quiz that is open by its link alone: nothing of its questions. */
export interface Linked { id: string; title: Text; description: Text; questions: number }
export interface QuizCard { id: string; title: Text; description: Text; questions: number; public: boolean; mine: boolean; updatedAt: number; shared?: Shared; sources?: NonNullable<Quiz["source"]>[]; theme?: Quiz["theme"]; about?: Quiz["about"]; keywords?: Quiz["keywords"] }
/** What the public quizzes are about, and how many there are of each. */
export interface Subject { theme: NonNullable<Quiz["theme"]> | null; about: Quiz["about"] | null; count: number }
export interface Shelf { theme?: string; about?: string; from?: number; count?: number }
export interface QuizFull { id: string; version: number; public: boolean; mine: boolean; shared?: Shared; quiz: Quiz; problems: ReturnType<typeof quizProblems> }

interface Row { id: string; owner_id: string | null; public: number; version: number; data: string; share: string | null; share_why: string | null; linked: boolean; hidden: string | null }
const COLUMNS = { id: quizzes.id, owner_id: quizzes.ownerId, public: quizzes.public, version: quizzes.version, data: quizzes.data, share: quizzes.share, share_why: quizzes.shareWhy, linked: quizzes.linked, hidden: quizzes.hidden };
export const standingOf = (row: Pick<Row, "public" | "share">): Standing => (row.public ? "public" : row.share === "waiting" || row.share === "refused" ? row.share : "private");
const sharedOf = (row: Pick<Row, "public" | "share" | "share_why" | "linked" | "hidden">): Shared => ({ standing: standingOf(row), asked: Boolean(row.public) || row.share !== null, ...(row.share_why && { why: row.share_why }), ...(row.linked && { link: true }), ...(row.hidden && { hidden: true }) });
/** In the public list, or going back there once the owner shows it again. */
const FOR_ALL = sql`(${quizzes.public} = 1 OR (${quizzes.hidden} = 'public' AND ${quizzes.share} IS NULL))`;
/**
 * What becomes of a quiz whose maker changes it: `changed` is a condition on its row. A public one leaves the public list and waits for the owner again,
 * so that nothing they have not read gets there; so does one that is hidden and would go back there once it is shown (admin.ts). It goes by the row as it is while it is written, not as it was read before.
 */
export const backInLine = (changed: SQL, now: number) => ({
  public: sql`CASE WHEN ${changed} THEN 0 ELSE ${quizzes.public} END`, share: sql`CASE WHEN ${FOR_ALL} AND ${changed} THEN 'waiting' ELSE ${quizzes.share} END`,
  sharedAt: sql`CASE WHEN ${FOR_ALL} AND ${changed} THEN ${now}::bigint ELSE ${quizzes.sharedAt} END`,
});
/** Those that a person may change: their own, and for the site's owner the ready ones too. */
export const lookedAfterBy = (viewer: { id: string | Placeholder; owner: boolean }) => (viewer.owner ? or(eq(quizzes.ownerId, viewer.id), isNull(quizzes.ownerId))! : eq(quizzes.ownerId, viewer.id));
/** The most quizzes in one answer. */
const PAGE = 100;
/** How many of the questions found for the same words whoever has no account can go through. */
const TO_GUESTS = 100;
const within = (n: number, least: number, most: number) => Math.min(Math.max(Math.trunc(n) || least, least), most);
type CardRow = Pick<Row, "id" | "owner_id" | "public" | "share" | "share_why" | "linked" | "hidden"> & { questions: number; updated_at: number; card: string };
const CARD = { id: quizzes.id, owner_id: quizzes.ownerId, public: quizzes.public, share: quizzes.share, share_why: quizzes.shareWhy, linked: quizzes.linked, hidden: quizzes.hidden, questions: quizzes.questions, updated_at: quizzes.updatedAt, card: sql<string>`${quizzes.card}` };
const LISTED = sql`${quizzes.public} = 1`; // as its index says it (migrations/0002_quizzes.sql)
const place = sql.placeholder;
/** The order of the public list. */
const IN_ORDER = [asc(quizzes.position), desc(quizzes.n)];
/** A quiz as it is kept. Half a letter, or none at all, is no text for the database. */
export const written = (quiz: Quiz | Question) => JSON.stringify(quiz, (_, value) => (typeof value === "string" ? value.toWellFormed().replaceAll("\0", "") : value));

/** A quiz's title or what someone typed, as a name and chapters: "Ioan 3:16", "1 Samuel 16–17 (2)". Without Romanian letters and capitals. */
function asName(text: string): { name: string; stem: string; chapter?: number; to?: number } | null {
  const plain = text.slice(0, 100).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s*\(\d+\)\s*$/, "").trim();
  const [, name, from, to] = plain.match(/^((?:[1-3]\s*)?[\p{L}][\p{L}\s,]*?)(?:\s+(\d{1,3})(?:\s*[–-]\s*(\d{1,3}))?(?:\s*[:.,]\s*\d.*)?)?$/u) ?? [];
  if (!name) return null;
  const whole = name.replace(/^([1-3])\s*/, "$1 ").replace(/[\s,]+/g, " ");
  return { name: whole, stem: whole.length > 6 ? whole.slice(0, -3) : whole.slice(0, Math.max(3, whole.length - 1)).trim(), ...(from && { chapter: Number(from), to: Number(to ?? from) }) };
}

/** The ready quizzes belong to nobody: the site's owner looks after them. */
const owns = (viewer: Viewer | null, row: Pick<Row, "owner_id">) =>
  viewer !== null && (row.owner_id === viewer.id || (row.owner_id === null && viewer.owner));

export function parseQuiz(input: unknown): Quiz {
  const parsed = quizSchema.safeParse(input);
  if (!parsed.success) {
    const { path, message, code } = parsed.error.issues[0]!;
    throw new Refused("invalid", `${path.join(".") || "quiz"}: ${message}`, { path: path.map((p) => (typeof p === "number" ? p : String(p))), code });
  }
  if (JSON.stringify(parsed.data).length > LIMITS.bytes) throw new Refused("invalid", "quiz: too large", { path: [], code: "too_big" });
  return parsed.data;
}

/** Gives an id to each question without one: that of the question it was before this change, or a new one. */
function named(quiz: Quiz, before?: Quiz): Quiz {
  const asks = (q: Quiz) => q.slides.filter((s) => s.type === "question");
  const taken = new Set<string>();
  const given = new Set(asks(quiz).flatMap((q) => q.id ?? []));
  const slides = quiz.slides.map((s) => {
    if (s.type !== "question") return s;
    const free = (id?: string) => (id && !taken.has(id) ? id : undefined);
    const old = s.id ? undefined : before && asks(before).find((q) => q.id && !given.has(q.id) && !taken.has(q.id) && q.text.ro === s.text.ro && q.text.en === s.text.en);
    const id = free(s.id) ?? old?.id ?? crypto.randomUUID();
    taken.add(id);
    return { ...s, id };
  });
  return { ...quiz, slides };
}

const count = (quiz: Quiz) => quiz.slides.filter((s) => s.type === "question").length;
export const need = <T extends object = Viewer>(viewer: T | null): T => {
  if (!viewer) throw new Refused("signin");
  return viewer;
};
/** A quiz as it is stored. The ready ones came with times that no person chose: until somebody changes one, its questions go by the number of their words. */
export const quizOf = (row: Pick<Row, "owner_id" | "version" | "data">): Quiz => {
  const quiz = JSON.parse(row.data) as Quiz;
  return row.owner_id === null && row.version === 1 ? { ...quiz, slides: quiz.slides.map((s) => (s.type === "question" ? { ...s, seconds: undefined } : s)) } : quiz;
};
const full = (row: Row, viewer: Viewer | null): QuizFull => {
  const quiz = quizSchema.parse(quizOf(row)); // what the format has gained since it was saved gets its usual value
  return { id: row.id, version: row.version, public: Boolean(row.public), mine: owns(viewer, row), ...(owns(viewer, row) && { shared: sharedOf(row) }), quiz, problems: quizProblems(quiz) };
};

/** Those with the `words` that are looked for, in the search's own language (find.ts), and of a theme if one is chosen. */
const says = (theme?: string) => and(sql`${quizSearch.words} @@ ${place("words")}::tsquery`, theme ? eq(quizSearch.theme, place("theme")) : undefined);
/** A general quiz is found by what it says of itself, never by the questions it is kept with: a game of it has others. */
const TOLD = sql`(${quizSearch.theme} IS DISTINCT FROM 'general' OR ts_filter(${quizSearch.words}, '{a,b,c}') @@ ${place("words")}::tsquery)`;
/** A quiz as it is being written: see `changed`. */
const NEW = sql<string>`written.data`;

/** All searches together, the assistants' too, are only so many at a time: signing in and starting a game never wait for them. */
const searching = line(4, 40);

/** Everyone who opens the site asks for the subjects of one and the same shelf. */
const subjectsOf = new WeakMap<OnShelf[], Subject[]>();

export class Quizzes {
  constructor(readonly db: Database, private readonly viewer: Viewer | null, private readonly media = new Media(db, "", "")) {}

  /** A change by the site's owner to a quiz of anybody's, from the admin alone: neither their own pages nor their assistant reach what is another's. It stays its maker's, and where it stands stays as it is. */
  async correct(id: string, version: number, input: unknown): Promise<QuizFull> {
    if (!need(this.viewer).owner) throw new Refused("missing");
    const row = await this.row(id);
    if (!row) throw new Refused("missing");
    return this.write(row, version, input);
  }

  /** The person's own. The site's owner also sees the ready ones that are not public: nobody else could find them. */
  async mine(): Promise<QuizCard[]> {
    const viewer = need(this.viewer);
    const rows = await this.db.often(`mine${viewer.owner ? " owner" : ""}`, (read) => read.select(CARD).from(quizzes)
      .where(viewer.owner ? or(eq(quizzes.ownerId, place("who")), and(isNull(quizzes.ownerId), sql`${quizzes.public} = 0`)) : eq(quizzes.ownerId, place("who")))
      .orderBy(sql`${quizzes.ownerId} IS NULL`, quizzes.position, desc(quizzes.updatedAt)).limit(place("most")), { who: viewer.id, most: 500 });
    return rows.map((r) => this.card(r));
  }

  /** The public ones, a page at a time: all, those of a theme, or those about one book, person, event or topic (its Romanian name). */
  async list({ theme, about, from = 0, count = PAGE }: Shelf = {}): Promise<QuizCard[]> {
    const rows = await this.db.often(`list${theme ? " theme" : ""}${about ? " about" : ""}`, (read) => read.select(CARD).from(quizzes)
      .where(and(LISTED, theme ? eq(quizzes.theme, place("theme")) : undefined, about ? sql`${quizzes.about}::json ->> 'ro' = ${place("about")}` : undefined))
      .orderBy(...IN_ORDER).limit(place("count")).offset(place("from")), { theme, about, count: within(count, 1, PAGE), from: within(from, 0, 100_000) });
    return rows.map((r) => this.card(r));
  }

  /** All the public ones, as little of each as puts them in order. */
  async shelf(): Promise<OnShelf[]> {
    const or0 = (n: typeof play.games | typeof play.ended | typeof play.score) => sql<number>`coalesce(${n}, 0)`;
    return this.db.often("shelf", (read) => read.select({ id: quizzes.id, theme: quizzes.theme, about: quizzes.about, questions: quizzes.questions, games: or0(play.games), ended: or0(play.ended), score: or0(play.score) })
      .from(quizzes).leftJoin(play, eq(play.quizId, quizzes.id)).where(LISTED).orderBy(...IN_ORDER));
  }

  /** What they are about, in the order of the list: the books as they stand in the Bible. */
  async subjects(shelf?: OnShelf[]): Promise<Subject[]> {
    shelf ??= await this.shelf();
    const known = subjectsOf.get(shelf);
    if (known) return known;
    const all = new Map<string, Subject>();
    for (const { theme, about } of shelf) {
      const key = `${theme} ${about}`, subject = all.get(key);
      if (!subject) all.set(key, { theme: theme as Subject["theme"], about: about ? JSON.parse(about) : null, count: 1 });
      else subject.count++;
    }
    subjectsOf.set(shelf, [...all.values()]);
    return subjectsOf.get(shelf)!;
  }

  /**
   * The order of a whole list, as ids, and its first quizzes. The page asks for the next ones by their ids, so however long someone looks,
   * and whatever is played or added meanwhile, none of them comes twice or is left out.
   */
  async order(shelf: OnShelf[], { sort, search, theme, about, count = PAGE }: { sort: Sort; search?: string; theme?: string; about?: string; count?: number }): Promise<Order> {
    const of = shelf.filter((q) => (!theme || q.theme === theme) && (!about || (q.about && (JSON.parse(q.about) as Text).ro === about)));
    let order: Omit<Order, "some">;
    if (search === undefined) order = inOrder(of, sort);
    else if (sort === "mixed") order = { ids: (await this.search(search, theme)).map((q) => q.id), told: {} };
    else {
      const found = await searching(() => this.found(search, theme));
      order = inOrder(of.filter((q) => found.has(q.id)), sort);
    }
    return { ...order, some: await this.some(order.ids.slice(0, within(count, 1, PAGE))) };
  }

  /** These public quizzes, in this order. One that is not public any more is left out. */
  async some(ids: string[]): Promise<QuizCard[]> {
    if (!ids.length) return [];
    const some = ids.slice(0, PAGE);
    const there = new Map((await this.db.often("some", (read) => read.select(CARD).from(quizzes).where(and(LISTED, sql`${quizzes.id} = ANY(${place("some")}::text[])`)), { some })).map((r) => [r.id, r]));
    return some.flatMap((id) => { const r = there.get(id); return r ? [this.card(r)] : []; });
  }

  /**
   * The public quizzes with these words in their title, keywords, description or questions, the closest first.
   * Before them, those named just so, in the order of the list: "David", or for "John 3" the quizzes on that chapter.
   * Never by an option: that could give an answer away.
   */
  async search(typed: string, theme?: string): Promise<QuizCard[]> {
    const words = matching(typed, "ABCD");
    if (!words) return [];
    return searching(() => this.closestFirst(typed, words, theme));
  }

  private async closestFirst(typed: string, words: string, theme?: string): Promise<QuizCard[]> {
    const [named, found] = await Promise.all([this.named(typed, theme), this.closest(words, theme)]);
    const some = found.length || named.length ? found : await this.closest(matching(typed, "ABCD", true), theme);
    const first = new Set(named.map((r) => r.id));
    return [...named, ...some.filter((r) => !first.has(r.id))].slice(0, PAGE).map((r) => this.card(r));
  }

  /**
   * All that a search finds, to be sorted by something else than how close they are: those that say it in their title or keywords.
   * One that only has it in a question comes when no other does: the hardest quiz for "David" is not one about jobs that names him once.
   */
  private async found(typed: string, theme?: string): Promise<Set<string>> {
    const like = async (words: string) => words ? this.db.search(`found${theme ? " theme" : ""}`, (read) => read.select({ id: quizSearch.id }).from(quizSearch).where(and(says(theme), TOLD)), { words, theme }) : [];
    const [named, about] = await Promise.all([this.named(typed, theme), like(matching(typed, "AB"))]);
    let some: { id: string }[] = [...named, ...about];
    for (const [loose, where] of [[true, "AB"], [false, "CD"], [true, "CD"]] as const) some = some.length ? some : await like(matching(typed, where, loose));
    return new Set(some.map((r) => r.id));
  }

  private async closest(words: string, theme?: string): Promise<CardRow[]> {
    // What a word counts for in a question, the description, the keywords and the title; in a long text it counts for less.
    const near = sql<number>`ts_rank('{0.08, 0.25, 0.67, 1}', ${quizSearch.words}, ${place("words")}::tsquery, 1)`.as("near");
    return this.db.search(`closest${theme ? " theme" : ""}`, (read) => {
      const found = read.select({ id: quizSearch.id, near }).from(quizSearch).where(and(says(theme), TOLD)).orderBy(desc(near)).limit(place("most")).as("found");
      return read.select(CARD).from(found).innerJoin(quizzes, eq(quizzes.id, found.id)).where(LISTED).orderBy(desc(found.near), ...IN_ORDER);
    }, { words, theme, most: PAGE });
  }

  private async named(typed: string, theme?: string): Promise<CardRow[]> {
    const asked = asName(typed);
    if (!asked) return [];
    // The beginning of the name is enough here (Psalmul 23 is in Psalmii 23–24); which ones really are it is seen below.
    const rows = await this.db.search(`named${theme ? " theme" : ""}`, (read) => read.select(CARD).from(quizSearch).innerJoin(quizzes, eq(quizzes.id, quizSearch.id)).where(and(says(theme), LISTED)).orderBy(...IN_ORDER).limit(place("most")),
      { words: matching(asked.stem, "A"), theme, most: 400 });
    const names = rows.map((r) => { const { title } = JSON.parse(r.card) as { title: Text }; return { r, of: [asName(title.ro), asName(title.en)] }; });
    const { chapter } = asked;
    const like = (same: (name: string) => boolean) => names.filter(({ of }) => of.some((x) => x && same(x.name) && (chapter === undefined ? true : x.chapter !== undefined && x.chapter <= chapter && chapter <= x.to!)));
    const exact = like((name) => name === asked.name);
    const some = exact.length || chapter === undefined ? exact : [like((name) => name.startsWith(asked.name)), like((name) => name.startsWith(asked.stem))].find((x) => x.length) ?? [];
    return some.map(({ r }) => r);
  }

  private card(r: CardRow): QuizCard {
    const { title, description, source, sources, theme, about, keywords } = JSON.parse(r.card);
    const from = [...new Map([source, ...(sources ?? []), ...(isGeneral(r.id) ? [EBIBLIA] : [])].filter((s) => s?.name).map((s: NonNullable<Quiz["source"]>) => [s.name + (s.license?.name ?? ""), s])).values()];
    return {
      id: r.id, title, description, questions: r.questions, public: Boolean(r.public), mine: owns(this.viewer, r), updatedAt: r.updated_at, ...(owns(this.viewer, r) && { shared: sharedOf(r) }),
      ...(from.length && { sources: from }), theme: theme ?? undefined, about: about ?? undefined, keywords: keywords ?? undefined,
    };
  }

  /** The questions of the public quizzes one by one. With their right answers, as `get`. */
  async questions(asked: Asked) {
    need(this.viewer);
    return searching(() => findQuestions(this.db, asked));
  }

  /** The same search for whoever puts a quiz together on the page. Without an account they see what the questions are, never which answer is right, nor a tag, which may be the answer; and only the first of them; `cut` says after how many, where there are more. */
  async toPick(words: string, from: number, count: number): Promise<Found & { cut?: number }> {
    if (this.viewer) return this.questions({ words, from, count });
    if (from >= TO_GUESTS) return { total: 0, questions: [], sources: [] };
    const { next, ...found } = await searching(() => findQuestions(this.db, { words, from, count: Math.min(count, TO_GUESTS - from) }));
    return { ...found, ...(next !== undefined && (next < TO_GUESTS ? { next } : { cut: TO_GUESTS })), questions: found.questions.map(withoutAnswer) };
  }

  /** The questions that come closest to a subject, as short as an assistant needs them to choose. No model of ours is asked: it is one itself. */
  async nearest({ tags, passages, words }: { tags: string[]; passages: string[]; words: string[] }, { category, language = "en", count = 20 }: Pick<Asked, "category" | "language" | "count">) {
    need(this.viewer);
    for (const said of passages) if (!passage(said)) throw new Refused("invalid", `passages: "${said}" is not one place in the Bible. Write it like "John 3:16", "Psalms 90" or "1 Samuel 16-18"`);
    const say = (t: Text) => t[language] || t.en || t.ro;
    const found = await searching(() => seek(this.db, { tags, passages, words, kind: category }, count));
    return {
      questions: found.map((q) => ({ id: q.id, question: say(q.text), right: q.options.filter((o) => o.correct).map((o) => say(o.text)).join("; "), ...(filled(q.reference) && { verse: say(q.reference) }) })),
      sources: distinct(found.map((q) => q.source)).map(({ name, url }) => ({ name, url })),
    };
  }

  /** A quiz as an assistant writes it, with public questions by their id: whole, each with its source. */
  async whole(quiz: Parameters<typeof withPublic>[1]): Promise<Quiz> {
    need(this.viewer);
    return parseQuiz(await withPublic(this.db, quiz));
  }

  /** With its right answers, so never to someone who only came to play. */
  async get(id: string): Promise<QuizFull> {
    need(this.viewer);
    return full(await this.readable(id), this.viewer);
  }

  /** For the server itself, to start a game with: a player's phone never gets this. `byLink`: also one that is open to whoever has its link. */
  async toPlay(id: string, { byLink = false } = {}): Promise<QuizFull> {
    return full(await this.readable(id, byLink), this.viewer);
  }

  /** What the page of a quiz says to whoever comes by its link, where it is in no list. Null: nobody shared it, or it is not there, which look the same. */
  async linked(id: string): Promise<Linked | null> {
    const row = await this.row(id);
    if (!row?.linked || row.hidden || row.public) return null;
    const { title, description, slides } = quizOf(row);
    return { id, title, description: { ro: description?.ro ?? "", en: description?.en ?? "" }, questions: slides.filter((s) => s.type === "question").length };
  }

  /** As it would be saved, with nothing saved. */
  async check(input: unknown): Promise<Quiz> {
    return this.media.allowed(parseQuiz(input), need(this.viewer));
  }

  /** `waits`: it is for everyone once the site's owner has read it and says yes, whoever made it. Else it is theirs alone, until they share it. */
  async create(input: unknown, { waits = false } = {}): Promise<QuizFull> {
    const viewer = need(this.viewer);
    const quiz = await this.media.allowed(named(parseQuiz(input)), viewer);
    const now = Date.now();
    const id = crypto.randomUUID();
    // Writes come one after another, so many at once cannot pass the limit.
    await this.db.write(async (db) => {
      const [has] = await db.select({ n: counted() }).from(quizzes).where(eq(quizzes.ownerId, viewer.id));
      if (has!.n >= PER_PERSON) throw new Refused("full");
      await db.insert(quizzes).values({ id, ownerId: viewer.id, questions: count(quiz), data: written(quiz), createdAt: now, updatedAt: now, ...(waits && { share: "waiting", sharedAt: now }) });
    });
    return this.get(id);
  }

  /** `version` is the one the change was made on: a quiz changed meanwhile elsewhere is not overwritten. */
  async update(id: string, version: number, input: unknown): Promise<QuizFull> {
    return this.write(await this.writable(id), version, input);
  }

  private async write(row: Row, version: number, input: unknown): Promise<QuizFull> {
    const { id } = row, before = JSON.parse(row.data) as Quiz;
    // One put together from our questions stays one, however it is changed: it has a category of its own, and its questions are lent to nobody (migrations/0007_made.sql).
    const quiz: Quiz = { ...(await this.media.allowed(named(parseQuiz(input), before), this.viewer!, before)), ...(before.theme === MADE ? { theme: MADE } as const : {}) };
    const { owner } = this.viewer!;
    if (owner && row.public && quizProblems(quiz).length) throw new Refused("problems");
    const now = Date.now(), another = sql`${quizzes.data}::jsonb <> ${NEW}::jsonb`;
    const saved = await this.changed({ questions: count(quiz), updatedAt: now, ...(!owner && backInLine(another, now)) }, id, version, written(quiz));
    // Its results were won with other questions, answers or points: they can't be compared with the next ones, and say nothing of how hard it is now.
    if (rulesOf(playable(full(row, null).quiz)) !== rulesOf(playable(quiz)))
      await this.db.write(async (db) => {
        await db.delete(result).where(eq(result.quizId, id));
        await db.update(play).set({ ended: 0, score: 0 }).where(eq(play.quizId, id));
      });
    return saved;
  }

  async publish(id: string, on: boolean): Promise<QuizFull> {
    const row = await this.writable(id);
    if (!this.viewer!.owner) throw new Refused("owner");
    if (on && full(row, this.viewer).problems.length) throw new Refused("problems");
    return this.changed({ public: on ? 1 : 0, share: on ? null : "no", sharedAt: null, shareWhy: null, ...(on && { hidden: null }) }, id, row.version, written(quizOf(row))); // from its second version on, a ready quiz is taken at its word
  }

  /**
   * Its maker's answer to whether everyone may have it. Yes: it waits until the site's owner has read it (admin.ts); the owner's own is public at once. No, or no longer: it is theirs alone.
   * The quiz itself stays as it is, so its version does too.
   */
  async share(id: string, on: boolean): Promise<QuizFull> {
    const row = await this.writable(id);
    if (this.viewer!.owner && (on || row.public)) return this.publish(id, on);
    if (on && (row.public || row.share === "waiting")) return full(row, this.viewer); // since when it waits stays
    if (on && full(row, this.viewer).problems.length) throw new Refused("problems");
    const [said] = await this.db.write((db) => db.update(quizzes).set({ public: 0, share: on ? "waiting" : "no", sharedAt: on ? Date.now() : null, shareWhy: null })
      .where(and(eq(quizzes.id, id), eq(quizzes.version, row.version))).returning(COLUMNS));
    if (!said) throw new Refused("changed");
    return full(said, this.viewer);
  }

  /** Its maker shares its link: from now on whoever has it can play this quiz. Where the quiz stands, in the public list or not, is another matter and stays as it is, and so does its version. */
  async link(id: string): Promise<QuizFull> {
    const row = await this.writable(id);
    if ((row.linked && !row.hidden) || (row.public && row.owner_id === null)) return full(row, this.viewer); // the address of a ready one is everybody's already
    const { owner } = this.viewer!;
    if (row.hidden && !owner) throw new Refused("hidden"); // by the site's owner (admin.ts), who alone shows it again
    if (full(row, this.viewer).problems.length) throw new Refused("problems"); // nobody could play it
    const [said] = await this.db.write((db) => db.update(quizzes).set({ linked: true, hidden: null }).where(and(eq(quizzes.id, id), owner ? undefined : isNull(quizzes.hidden))).returning(COLUMNS));
    if (!said) throw new Refused("missing");
    return full(said, this.viewer);
  }

  /** Writes only over the version it was made on, and gives back exactly what it wrote, even if another change follows at once. */
  private async changed(set: PgUpdateSetSource<typeof quizzes>, id: string, version: number, data: string): Promise<QuizFull> {
    const [row] = await this.db.write((db) => db.update(quizzes).set({ ...set, data: NEW, version: sql`${quizzes.version} + 1` })
      .from(sql`(SELECT ${data}::text AS data) AS written`) // once in the statement, however often it is asked for: it may be 1 MB
      .where(and(eq(quizzes.id, id), eq(quizzes.version, version))).returning(COLUMNS)) as Row[];
    if (!row) throw new Refused("changed");
    return full(row, this.viewer);
  }

  /** True when it was a public one. */
  async remove(id: string): Promise<boolean> {
    const { owner_id, public: listed } = await this.writable(id);
    await this.db.write(async (db) => {
      await db.delete(quizzes).where(eq(quizzes.id, id));
      // A ready quiz would come back with the next version (src/worker/shelf.ts), so it is written down that it went.
      if (owner_id === null) await db.insert(site).values({ key: `deleted:${id}`, value: "1" }).onConflictDoNothing();
    });
    return Boolean(listed);
  }

  private async row(id: string): Promise<Row | undefined> {
    const [row] = await this.db.often("quiz", (read) => read.select(COLUMNS).from(quizzes).where(eq(quizzes.id, place("id"))), { id });
    return row;
  }

  private async readable(id: string, byLink = false): Promise<Row> {
    const row = await this.row(id);
    // Another person's private quiz looks exactly like one that does not exist.
    if (!row || (!row.public && !(byLink && row.linked && !row.hidden) && !owns(this.viewer, row))) throw new Refused("missing");
    return row;
  }

  private async writable(id: string): Promise<Row> {
    need(this.viewer);
    const row = await this.readable(id);
    if (!owns(this.viewer, row)) throw new Refused("missing");
    return row;
  }
}
