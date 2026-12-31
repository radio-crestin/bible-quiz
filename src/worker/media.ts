/** The pictures and videos of people's quizzes, as the site knows them: whose each one is, how far it is, and which quizzes have it. The files are kept by a program of its own (src/files.ts), which this asks. */
import { type SQL, and, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { media as files, quiz as quizzes } from "../db/schema";
import { type Database, list } from "../host/db";
import { FACTS, NAMES } from "../files/store";
import type { Facts } from "../files/make";
import type { Stand } from "../files/desk";
import { MOST_BYTES, PIECE, type Shown, type Standing } from "../shared/media";
import type { Quiz, Slide } from "../shared/quiz";
import type { Viewer } from "./auth";
import { secretHash } from "./hashes";
import { type Fault, Refused, need } from "./quizzes";

const GB = 1024 ** 3;
/** So much may one person keep, and all of them together. */
export const PER_PERSON = GB, FOR_ALL = 200 * GB;
const AT_ONCE = 5; // files of one person that are not ready yet
const GROWS = 1.5; // the two sizes of a video together may be a little more than what was sent
const KEPT_MS = 24 * 3600_000; // one that no quiz has: long enough to undo, and for a game that is being played
const LINK_MS = 3600_000; // a link to a file is given out for so long, and is good for longer: LINK_S in src/files/store.ts
const ASK_MS = 5000;

const ROW = { id: files.id, state: files.state, why: files.why, kind: files.kind, sent: files.sent, size: files.size, width: files.width, height: files.height, seconds: files.seconds, sound: files.sound };
type Row = Pick<typeof files.$inferSelect, keyof typeof ROW>;
const counted = sql<number>`count(*)`;
const COMING = inArray(files.state, ["coming", "making"]);
/** Some quiz has it: any, or one that everybody sees. */
const used = (more?: SQL) => sql`EXISTS (SELECT 1 FROM ${quizzes} WHERE ${and(sql`${quizzes.media} @> ARRAY[${files.id}]`, more)})`;
const these = (ids: string[]) => sql`${files.id} = ANY(${list(ids)}::text[])`;
const later = ({ state }: Row) => state === "coming" || state === "making";

export class Media {
  private readonly links = new Map<string, { url: string; until: number }>();

  /**
   * `url`, `secret`: of the program that keeps the files; with commas between them, of several that share the work. Without them people can add none; the site is the same otherwise.
   * `everywhere`: the parts of the database of all the domains, which share the room for all. Two files begun at two domains in the same moment may pass it, by their own size.
   */
  constructor(private readonly db: Database, private readonly url: string, private readonly secret: string, private readonly free = { person: PER_PERSON, all: FOR_ALL }, private readonly everywhere: readonly string[] = ["public"]) {}

  get on() {
    return Boolean(this.url && this.secret);
  }

  /** Those programs, from the one that this file has. Each has a disk of its own for the files on their way, so all of one file goes to the same one, whichever others come or go. */
  private placesOf(id: string) {
    return this.url.split(",").map((url) => ({ url, by: Bun.hash.xxHash32(`${id} ${url}`) })).sort((a, b) => b.by - a.by).map(({ url }) => url);
  }
  private ask(at: string, path: string, init: RequestInit = { method: "POST" }, ms = ASK_MS) {
    return fetch(`${at}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${this.secret}` }, signal: AbortSignal.timeout(ms) });
  }
  private tell = (at: string, path: string, ids: string[]) => this.ask(at, path, { method: "POST", body: JSON.stringify({ ids }), headers: { "content-type": "application/json" } });
  /** Each program with those of the files that it has. */
  private byPlace(ids: string[]) {
    const all = new Map<string, string[]>();
    for (const id of ids) { const [at] = this.placesOf(id); all.set(at!, [...(all.get(at!) ?? []), id]); }
    return [...all];
  }
  /** How these are doing, null when one of the programs does not say. One that has nothing of a file may be new: whoever began it knows, or the bucket. */
  private async stands(ids: string[]): Promise<Record<string, Stand> | null> {
    const ask = async (at: string, some: string[]) => { const answer = await this.tell(at, "/stands", some).catch(() => null); return answer?.ok ? ((await answer.json()) as Record<string, Stand>) : null; };
    const said = await Promise.all(this.byPlace(ids).map(([at, some]) => ask(at, some)));
    if (said.includes(null)) return null;
    const all = Object.assign({}, ...said) as Record<string, Stand>, gone = ids.filter((id) => all[id]?.state === "gone"), urls = this.url.split(",");
    if (!gone.length || urls.length === 1) return all;
    for (const more of await Promise.all(urls.map((at) => ask(at, gone)))) {
      if (!more) return null; // it may be the one that has it
      for (const id of gone) if (more[id] && more[id].state !== "gone") all[id] = more[id];
    }
    return all;
  }

  /** Room for a file of so many bytes. All limits are looked at in the statement that takes it, so that many at once cannot pass them. */
  async begin(viewer: Viewer | null, size: number): Promise<string> {
    const { id: who } = need(viewer);
    if (!this.on) throw new Refused("missing");
    if (!(Number.isInteger(size) && size > 0)) throw new Refused("invalid", "size: a number of bytes");
    if (size > MOST_BYTES) throw new Refused("big");
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join(""), room = Math.ceil(size * GROWS), now = Date.now();
    // Writes come one after another, so many at once cannot pass a limit.
    const take = () => this.db.write(async (db) => {
      const taken = (from: PgTable | SQL, whose?: SQL) => db.select({ n: sql<number>`coalesce(sum(size), 0)::bigint` }).from(from).where(whose);
      const kept = sql.join(this.everywhere.map((part) => sql`SELECT size FROM ${sql.identifier(part)}.${files}`), sql` UNION ALL `);
      const [[own], [all], [busy]] = [await taken(files, eq(files.ownerId, who)), await taken(sql`(${kept}) kept`), await db.select({ n: counted }).from(files).where(and(eq(files.ownerId, who), COMING))];
      if (own!.n + room > this.free.person || all!.n + room > this.free.all || busy!.n >= AT_ONCE) return false;
      await db.insert(files).values({ id, ownerId: who, state: "coming", sent: size, size: room, madeAt: now });
      return true;
    });
    if (await take()) return id;
    // What they took out of their quizzes, or never sent whole, makes room at once; the rest of it goes by itself within a day.
    await this.settle((await this.rows(and(eq(files.ownerId, who), COMING))).map((r) => r.id));
    await this.drop((await this.rows(and(eq(files.ownerId, who), lt(files.madeAt, now - 3600_000), sql`NOT ${used()}`))).map((r) => r.id));
    if (await take()) return id;
    const [{ n } = { n: 0 }] = await this.db.read.select({ n: counted }).from(files).where(and(eq(files.ownerId, who), COMING));
    throw new Refused(n >= AT_ONCE ? "busy" : "room");
  }

  /** A piece of a file, from byte `at`. The answer is how many bytes are there now: the next piece goes on from it. Once it is whole nothing more is passed on, so that it stays what others were shown. */
  async piece(viewer: Viewer | null, id: string, at: number, bytes: ArrayBuffer): Promise<{ at: number }> {
    const [row] = await this.rows(and(eq(files.id, id), eq(files.ownerId, need(viewer).id), ne(files.state, "failed")));
    if (!row) throw new Refused("missing");
    if (!bytes.byteLength || bytes.byteLength > PIECE || !Number.isInteger(at) || at < 0) throw new Refused("invalid", "a piece has 1 byte to 2 MB");
    if (row.state !== "coming") return { at: row.sent }; // one that came twice
    const answer = await this.ask(this.placesOf(id)[0]!, `/piece?id=${id}&size=${row.sent}&at=${at}&by=${secretHash(`files of ${viewer!.id}`).slice(0, 16)}`, { method: "PUT", body: bytes }, 50_000).catch(() => null);
    const said = (await answer?.json().catch(() => null)) as { at: number; error?: string } | null;
    if (!answer || !said) throw new Refused("away");
    if (answer.ok && said.at === row.sent) {
      await this.db.write((db) => db.update(files).set({ state: "making" }).where(and(eq(files.id, id), eq(files.state, "coming"))));
      await this.settle([id]);
    }
    if (answer.ok) return { at: said.at };
    if (answer.status === 415) await this.drop([id]);
    throw new Refused(({ 415: "kind", 409: "slow", 422: "invalid", 507: "away" } as Record<number, Fault>)[answer.status] ?? "away");
  }

  /** Where they stand, for whoever has their ids. */
  async stand(viewer: Viewer | null, ids: string[]): Promise<Record<string, Standing>> {
    need(viewer);
    const rows = await this.rows(these(ids)), told = await this.settle(rows.filter(later).map((r) => r.id));
    return Object.fromEntries((told.news ? await this.rows(these(ids)) : rows).map((row): [string, Standing] => {
      const here = told.stands?.[row.id];
      return [row.id, { state: row.state, kind: row.kind ?? undefined, why: row.why ?? undefined, shown: shownOf(row), ...(row.state === "making" && { done: here?.state === "making" ? here.done : 0, waits: !told.stands || (here?.state === "making" && here.waits) }) }];
    }));
  }

  private rows = (where: SQL | undefined, most = 1_000_000): Promise<Row[]> => this.db.read.select(ROW).from(files).where(where).limit(most);

  /** Asks how those on their way are doing, and writes down what is new. `stands`: null when nobody answers. */
  private async settle(ids: string[]): Promise<{ stands: Record<string, Stand> | null; news: boolean }> {
    if (!ids.length || !this.on) return { stands: this.on ? {} : null, news: false };
    const stands = await this.stands(ids);
    if (!stands) return { stands: null, news: false };
    const write: [id: string, was: SQL, now: Partial<typeof files.$inferInsert>][] = [];
    for (const [id, s] of Object.entries(stands)) {
      if (s.state === "making") write.push([id, or(eq(files.state, "coming"), and(eq(files.state, "making"), isNull(files.kind)))!, { state: "making", kind: s.kind }]);
      if (s.state === "ready") write.push([id, COMING, (({ kind, bytes, width, height, seconds, sound }: Facts) => ({ state: "ready" as const, kind, size: bytes, width, height, seconds: seconds ?? null, sound: sound === undefined ? null : Number(sound) }))(s.facts)]);
      // With its kind, as it may fail before anybody saw it being made: a quiz without one leaves it out, and whoever made it would never be told.
      if (s.state === "failed") write.push([id, COMING, { state: "failed", why: s.why, kind: s.kind, size: 0 }]);
      // Whole once, and gone since, with the disk it waited on. One that is still being sent may have nothing there yet.
      if (s.state === "gone") write.push([id, eq(files.state, "making"), { state: "failed", why: "lost", size: 0 }]);
    }
    if (!write.length) return { stands, news: false };
    return { stands, news: await this.db.write(async (db) => {
      let news = false;
      for (const [id, was, now] of write) if ((await db.update(files).set(now).where(and(eq(files.id, id), was)).returning({ id: files.id })).length) news = true;
      return news;
    }) };
  }

  /** A quiz as it may be saved: with the files that the person sent, that it had already, or that everyone may see in a public quiz. Any other is left out, as from a file somebody else made. */
  async allowed(quiz: Quiz, viewer: Viewer, before?: Quiz): Promise<Quiz> {
    const had = new Map((before ? filesOf(before.slides) : []).map((m) => [m.id, m.kind])), asked = filesOf(quiz.slides).filter((m) => had.get(m.id) !== m.kind).map((m) => m.id);
    if (!asked.length) return quiz;
    const look = () => this.rows(and(these(asked), isNotNull(files.kind), or(eq(files.ownerId, viewer.id), used(eq(quizzes.public, 1)))));
    let rows = await look();
    if (rows.length < new Set(asked).size && (await this.settle(asked)).news) rows = await look();
    const kinds = new Map([...had, ...rows.map((r) => [r.id, r.kind!] as const)]);
    return { ...quiz, slides: quiz.slides.map((s) => {
      if (s.type === "info" || !s.media) return s;
      const kind = kinds.get(s.media.id);
      if (kind && (s.type === "question" || kind === "video")) return { ...s, media: { id: s.media.id, kind } } as Slide;
      const { media: _, ...rest } = s;
      return rest as Slide;
    }) };
  }

  /** What the players see of a quiz's files. `waits`: one that will still come. `bad`: one that could not be made ready. */
  async toPlay(slides: Slide[]): Promise<{ files: Record<string, Shown>; waits: boolean; bad: boolean }> {
    const ids = filesOf(slides).map((m) => m.id);
    if (!ids.length) return { files: {}, waits: false, bad: false };
    let rows = await this.rows(these(ids));
    if (rows.some(later) && (await this.settle(rows.filter(later).map((r) => r.id))).news) rows = await this.rows(these(ids));
    return { files: Object.fromEntries(rows.flatMap((row) => { const shown = shownOf(row); return shown ? [[row.id, shown]] : []; })), waits: rows.some(later), bad: rows.some((r) => r.state === "failed") };
  }

  /** The address where a browser finds a file for now, or null. A whole hall asks for the same one in the same moment. */
  async link(id: string, name: string): Promise<string | null> {
    if (!this.on || !(NAMES as readonly string[]).includes(name)) return null;
    const key = `${id}/${name}`, now = Date.now(), known = this.links.get(key);
    if (known && known.until > now) return known.url;
    let answer: Response | null = null;
    for (const at of this.placesOf(id)) if (!answer?.ok) answer = await this.ask(at, `/link?id=${id}&name=${name}`).catch(() => null); // each of them can say it: one that is away hides no picture
    if (!answer?.ok) throw new Refused("away");
    const { url } = (await answer.json()) as { url: string };
    if (this.links.size > 5000) this.links.clear();
    this.links.set(key, { url, until: now + LINK_MS });
    return url;
  }

  private async drop(ids: string[]) {
    if (!ids.length) return;
    if ((await Promise.all(this.byPlace(ids).map(([at, some]) => this.tell(at, "/drop", some)))).some((answer) => !answer.ok)) throw new Error("the files could not be deleted"); // they stay written down, and it is tried again
    for (const id of ids) for (const name of [...NAMES, FACTS]) this.links.delete(`${id}/${name}`);
    await this.db.write((db) => db.delete(files).where(and(these(ids), sql`NOT ${used()}`)));
  }

  /** The person does not want it after all, before any quiz has it. */
  async cancel(viewer: Viewer | null, id: string) {
    if (!this.on) throw new Refused("missing");
    const rows = await this.rows(and(eq(files.id, id), eq(files.ownerId, need(viewer).id), sql`NOT ${used()}`));
    await this.drop(rows.map((r) => r.id));
  }

  /** Every hour: a file that no quiz has had for a day goes, and at once when whoever sent it deleted their account. */
  async sweep(now: number) {
    if (!this.on) return; // nobody to delete them: they stay written down until the files are on again
    await this.settle((await this.rows(COMING, 200)).map((r) => r.id));
    await this.db.write(async (db) => {
      await db.update(files).set({ unusedSince: null }).where(and(isNotNull(files.unusedSince), used()));
      await db.update(files).set({ unusedSince: now }).where(and(isNull(files.unusedSince), sql`NOT ${used()}`));
    });
    for (;;) {
      const gone = await this.rows(or(lte(files.unusedSince, now - KEPT_MS), and(isNotNull(files.unusedSince), isNull(files.ownerId))), 50);
      if (!gone.length) return;
      await this.drop(gone.map((r) => r.id));
    }
  }
}

export const filesOf = (slides: Slide[]) => slides.flatMap((s) => (s.type !== "info" && s.media ? [s.media] : []));
function shownOf({ id, state, kind, width, height, seconds, sound }: Row): Shown | undefined {
  if (state !== "ready" || !kind) return;
  const at = (name: string) => `/media/${id}/${name}`, end = kind === "picture" ? "webp" : "mp4";
  return { kind, large: at(`large.${end}`), small: at(`small.${end}`), width: width!, height: height!, ...(kind === "video" && { poster: at("poster.webp"), seconds: seconds!, sound: sound === 1 }) };
}
