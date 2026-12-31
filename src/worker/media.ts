/** The pictures and videos of people's quizzes, as the site knows them: whose each one is, how far it is, and which quizzes have it. The files are kept by a program of its own (src/files.ts), which this asks. */
import type { Database } from "../host/db";
import { FACTS, NAMES } from "../files/store";
import type { Facts } from "../files/make";
import type { Stand } from "../files/desk";
import { MOST_BYTES, type MediaKind, PIECE, type Shown, type Standing, type Wrong } from "../shared/media";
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

interface Row { id: string; state: Standing["state"]; why: Wrong | null; kind: MediaKind | null; sent: number; size: number; width: number | null; height: number | null; seconds: number | null; sound: number | null }
const COLUMNS = "id, state, why, kind, sent, size, width, height, seconds, sound";
const later = ({ state }: Row) => state === "coming" || state === "making";

export class Media {
  private readonly links = new Map<string, { url: string; until: number }>();

  /**
    * `url`, `secret`: of the program that keeps the files. Without them people can add none; the site is the same otherwise.
   * `everywhere`: the tables of all the domains, which share the room for all. Two files begun at two domains in the same moment may pass it, by their own size.
   */
  constructor(private readonly db: Database, private readonly url: string, private readonly secret: string, private readonly free = { person: PER_PERSON, all: FOR_ALL }, private readonly everywhere: readonly string[] = ["media"]) {}

  get on() {
    return Boolean(this.url && this.secret);
  }

  private ask(path: string, init: RequestInit = { method: "POST" }, ms = ASK_MS) {
    return fetch(`${this.url}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${this.secret}` }, signal: AbortSignal.timeout(ms) });
  }
  private tell = (path: string, ids: string[]) => this.ask(path, { method: "POST", body: JSON.stringify({ ids }), headers: { "content-type": "application/json" } });

  /** Room for a file of so many bytes. All limits are looked at in the statement that takes it, so that many at once cannot pass them. */
  async begin(viewer: Viewer | null, size: number): Promise<string> {
    const { id: who } = need(viewer);
    if (!this.on) throw new Refused("missing");
    if (!(Number.isInteger(size) && size > 0)) throw new Refused("invalid", "size: a number of bytes");
    if (size > MOST_BYTES) throw new Refused("big");
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join(""), room = Math.ceil(size * GROWS), now = Date.now();
    const take = () => this.db.prepare(
      `INSERT INTO media (id, owner_id, state, sent, size, made_at) SELECT ?1, ?2, 'coming', ?3::bigint, ?4::bigint, ?5::bigint
       WHERE (SELECT coalesce(sum(size), 0) FROM media WHERE owner_id = ?2) + ?4::bigint <= ?6::bigint AND (SELECT coalesce(sum(size), 0) FROM (${this.everywhere.map((table) => `SELECT size FROM ${table}`).join(" UNION ALL ")}) kept) + ?4::bigint <= ?7::bigint
         AND (SELECT count(*) FROM media WHERE owner_id = ?2 AND state IN ('coming', 'making')) < ${AT_ONCE}`,
    ).bind(id, who, size, room, now, this.free.person, this.free.all).run();
    if ((await take()).meta.changes) return id;
    // What they took out of their quizzes, or never sent whole, makes room at once; the rest of it goes by itself within a day.
    await this.settle((await this.rows("owner_id = ? AND state IN ('coming', 'making')", who)).map((r) => r.id));
    const { results } = await this.db.prepare("SELECT id FROM media WHERE owner_id = ? AND made_at < ? AND NOT EXISTS (SELECT 1 FROM quiz WHERE quiz.media @> ARRAY[media.id])").bind(who, now - 3600_000).all<{ id: string }>();
    if (results.length) await this.drop(results.map((r) => r.id));
    if ((await take()).meta.changes) return id;
    const { n } = (await this.db.prepare("SELECT count(*) AS n FROM media WHERE owner_id = ? AND state IN ('coming', 'making')").bind(who).first<{ n: number }>())!;
    throw new Refused(n >= AT_ONCE ? "busy" : "room");
  }

  /** A piece of a file, from byte `at`. The answer is how many bytes are there now: the next piece goes on from it. Once it is whole nothing more is passed on, so that it stays what others were shown. */
  async piece(viewer: Viewer | null, id: string, at: number, bytes: ArrayBuffer): Promise<{ at: number }> {
    const row = await this.db.prepare("SELECT sent, state FROM media WHERE id = ? AND owner_id = ? AND state <> 'failed'").bind(id, need(viewer).id).first<{ sent: number; state: Row["state"] }>();
    if (!row) throw new Refused("missing");
    if (!bytes.byteLength || bytes.byteLength > PIECE || !Number.isInteger(at) || at < 0) throw new Refused("invalid", "a piece has 1 byte to 2 MB");
    if (row.state !== "coming") return { at: row.sent }; // one that came twice
    const answer = await this.ask(`/piece?id=${id}&size=${row.sent}&at=${at}&by=${secretHash(`files of ${viewer!.id}`).slice(0, 16)}`, { method: "PUT", body: bytes }, 50_000).catch(() => null);
    const said = (await answer?.json().catch(() => null)) as { at: number; error?: string } | null;
    if (!answer || !said) throw new Refused("away");
    if (answer.ok && said.at === row.sent) {
      await this.db.prepare("UPDATE media SET state = 'making' WHERE id = ? AND state = 'coming'").bind(id).run();
      await this.settle([id]);
    }
    if (answer.ok) return { at: said.at };
    if (answer.status === 415) await this.drop([id]);
    throw new Refused(({ 415: "kind", 409: "slow", 422: "invalid", 507: "away" } as Record<number, Fault>)[answer.status] ?? "away");
  }

  /** Where they stand, for whoever has their ids. */
  async stand(viewer: Viewer | null, ids: string[]): Promise<Record<string, Standing>> {
    need(viewer);
    const rows = await this.rows("id = ANY(?::text[])", ids), told = await this.settle(rows.filter(later).map((r) => r.id));
    return Object.fromEntries((told.news ? await this.rows("id = ANY(?::text[])", ids) : rows).map((row): [string, Standing] => {
      const here = told.stands?.[row.id];
      return [row.id, { state: row.state, kind: row.kind ?? undefined, why: row.why ?? undefined, shown: shownOf(row), ...(row.state === "making" && { done: here?.state === "making" ? here.done : 0, waits: !told.stands || (here?.state === "making" && here.waits) }) }];
    }));
  }

  private rows = async (where: string, ...values: unknown[]) => (await this.db.prepare(`SELECT ${COLUMNS} FROM media WHERE ${where}`).bind(...values).all<Row>()).results;

  /** Asks how those on their way are doing, and writes down what is new. `stands`: null when nobody answers. */
  private async settle(ids: string[]): Promise<{ stands: Record<string, Stand> | null; news: boolean }> {
    if (!ids.length || !this.on) return { stands: this.on ? {} : null, news: false };
    const answer = await this.tell("/stands", ids).catch(() => null);
    if (!answer?.ok) return { stands: null, news: false };
    const stands = (await answer.json()) as Record<string, Stand>, write: ReturnType<Database["prepare"]>[] = [];
    const set = (id: string, what: string, ...values: unknown[]) => write.push(this.db.prepare(`UPDATE media SET ${what} WHERE id = ?1 AND state IN ('coming', 'making')`).bind(id, ...values));
    for (const [id, s] of Object.entries(stands)) {
      if (s.state === "making") write.push(this.db.prepare("UPDATE media SET state = 'making', kind = ? WHERE id = ? AND (state = 'coming' OR (state = 'making' AND kind IS NULL))").bind(s.kind, id));
      if (s.state === "ready") set(id, "state = 'ready', kind = ?2, size = ?3, width = ?4, height = ?5, seconds = ?6, sound = ?7", ...((f: Facts) => [f.kind, f.bytes, f.width, f.height, f.seconds ?? null, f.sound === undefined ? null : Number(f.sound)])(s.facts));
      // With its kind, as it may fail before anybody saw it being made: a quiz without one leaves it out, and whoever made it would never be told.
      if (s.state === "failed") set(id, "state = 'failed', why = ?2, kind = ?3, size = 0", s.why, s.kind);
      // Whole once, and gone since, with the disk it waited on. One that is still being sent may have nothing there yet.
      if (s.state === "gone") write.push(this.db.prepare("UPDATE media SET state = 'failed', why = 'lost', size = 0 WHERE id = ? AND state = 'making'").bind(id));
    }
    if (!write.length) return { stands, news: false };
    return { stands, news: (await this.db.batch(write)).some((r) => r.meta.changes > 0) };
  }

  /** A quiz as it may be saved: with the files that the person sent, that it had already, or that everyone may see in a public quiz. Any other is left out, as from a file somebody else made. */
  async allowed(quiz: Quiz, viewer: Viewer, before?: Quiz): Promise<Quiz> {
    const had = new Map((before ? filesOf(before.slides) : []).map((m) => [m.id, m.kind])), asked = filesOf(quiz.slides).filter((m) => had.get(m.id) !== m.kind).map((m) => m.id);
    if (!asked.length) return quiz;
    const look = () => this.rows("id = ANY(?1::text[]) AND kind IS NOT NULL AND (owner_id = ?2 OR EXISTS (SELECT 1 FROM quiz WHERE quiz.public = 1 AND quiz.media @> ARRAY[media.id]))", asked, viewer.id);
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
    let rows = await this.rows("id = ANY(?::text[])", ids);
    if (rows.some(later) && (await this.settle(rows.filter(later).map((r) => r.id))).news) rows = await this.rows("id = ANY(?::text[])", ids);
    return { files: Object.fromEntries(rows.flatMap((row) => { const shown = shownOf(row); return shown ? [[row.id, shown]] : []; })), waits: rows.some(later), bad: rows.some((r) => r.state === "failed") };
  }

  /** The address where a browser finds a file for now, or null. A whole hall asks for the same one in the same moment. */
  async link(id: string, name: string): Promise<string | null> {
    if (!this.on || !(NAMES as readonly string[]).includes(name)) return null;
    const key = `${id}/${name}`, now = Date.now(), known = this.links.get(key);
    if (known && known.until > now) return known.url;
    const answer = await this.ask(`/link?id=${id}&name=${name}`).catch(() => null);
    if (!answer?.ok) throw new Refused("away");
    const { url } = (await answer.json()) as { url: string };
    if (this.links.size > 5000) this.links.clear();
    this.links.set(key, { url, until: now + LINK_MS });
    return url;
  }

  private async drop(ids: string[]) {
    if (!ids.length) return;
    if (!(await this.tell("/drop", ids)).ok) throw new Error("the files could not be deleted"); // they stay written down, and it is tried again
    for (const id of ids) for (const name of [...NAMES, FACTS]) this.links.delete(`${id}/${name}`);
    await this.db.prepare("DELETE FROM media WHERE id = ANY(?::text[]) AND NOT EXISTS (SELECT 1 FROM quiz WHERE quiz.media @> ARRAY[media.id])").bind(ids).run();
  }

  /** The person does not want it after all, before any quiz has it. */
  async cancel(viewer: Viewer | null, id: string) {
    if (!this.on) throw new Refused("missing");
    const rows = await this.rows("id = ?1 AND owner_id = ?2 AND NOT EXISTS (SELECT 1 FROM quiz WHERE quiz.media @> ARRAY[media.id])", id, need(viewer).id);
    await this.drop(rows.map((r) => r.id));
  }

  /** Every hour: a file that no quiz has had for a day goes, and at once when whoever sent it deleted their account. */
  async sweep(now: number) {
    if (!this.on) return; // nobody to delete them: they stay written down until the files are on again
    const used = "EXISTS (SELECT 1 FROM quiz WHERE quiz.media @> ARRAY[media.id])";
    await this.settle((await this.rows("state IN ('coming', 'making') LIMIT 200")).map((r) => r.id));
    await this.db.batch([
      this.db.prepare(`UPDATE media SET unused_since = NULL WHERE unused_since IS NOT NULL AND ${used}`).bind(),
      this.db.prepare(`UPDATE media SET unused_since = ? WHERE unused_since IS NULL AND NOT ${used}`).bind(now),
    ]);
    for (;;) {
      const { results } = await this.db.prepare("SELECT id FROM media WHERE unused_since <= ? OR (unused_since IS NOT NULL AND owner_id IS NULL) LIMIT 50").bind(now - KEPT_MS).all<{ id: string }>();
      if (!results.length) return;
      await this.drop(results.map((r) => r.id));
    }
  }
}

export const filesOf = (slides: Slide[]) => slides.flatMap((s) => (s.type !== "info" && s.media ? [s.media] : []));
function shownOf({ id, state, kind, width, height, seconds, sound }: Row): Shown | undefined {
  if (state !== "ready" || !kind) return;
  const at = (name: string) => `/media/${id}/${name}`, end = kind === "picture" ? "webp" : "mp4";
  return { kind, large: at(`large.${end}`), small: at(`small.${end}`), width: width!, height: height!, ...(kind === "video" && { poster: at("poster.webp"), seconds: seconds!, sound: sound === 1 }) };
}
