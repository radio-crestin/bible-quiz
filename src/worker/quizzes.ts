import { quizProblems } from "../shared/check";
import { LIMITS, type Quiz, quizSchema } from "../shared/quiz";
import type { Text } from "../shared/text";
import type { Viewer } from "./auth";

const PER_PERSON = 200;

export type Fault = "signin" | "missing" | "invalid" | "changed" | "owner" | "full" | "problems";
const STATUS = { signin: 401, owner: 403, missing: 404, changed: 409, invalid: 422, problems: 422, full: 429 } as const;

/** Something the person can understand and act on; the panel has words for each. */
export class Refused extends Error {
  readonly status: (typeof STATUS)[Fault];
  /** `detail` says what is wrong in English, for an assistant; `at` says where, for the panel's own words. */
  constructor(readonly fault: Fault, readonly detail?: string, readonly at?: { path: (string | number)[]; code: string }) {
    super(detail ? `${fault}: ${detail}` : fault);
    this.status = STATUS[fault];
  }
}

export interface QuizCard { id: string; title: Text; description: Text; questions: number; public: boolean; mine: boolean; updatedAt: number; source?: Quiz["source"] }
export interface QuizFull { id: string; version: number; public: boolean; mine: boolean; quiz: Quiz; problems: ReturnType<typeof quizProblems> }

interface Row { id: string; owner_id: string | null; public: number; version: number; data: string }
const COLUMNS = "id, owner_id, public, version, data";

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
export const need = (viewer: Viewer | null): Viewer => {
  if (!viewer) throw new Refused("signin");
  return viewer;
};
const full = (row: Row, viewer: Viewer | null): QuizFull => {
  const quiz = quizSchema.parse(JSON.parse(row.data)); // what the format has gained since it was saved gets its usual value
  return { id: row.id, version: row.version, public: Boolean(row.public), mine: owns(viewer, row), quiz, problems: quizProblems(quiz) };
};

export class Quizzes {
  constructor(private readonly db: D1Database, private readonly viewer: Viewer | null) {}

  async list(which: "public" | "mine"): Promise<QuizCard[]> {
    const mine = which === "mine" ? need(this.viewer) : null;
    const where = mine ? "owner_id = ?1 OR (owner_id IS NULL AND ?2)" : "public = 1";
    const query = this.db.prepare(
      `SELECT id, owner_id, public, questions, updated_at, json_extract(data, '$.title') AS title, json_extract(data, '$.description') AS description, data -> '$.source' AS source
       FROM quiz WHERE ${where} ORDER BY ${mine ? "owner_id IS NULL, " : ""}position, updated_at DESC LIMIT 500`,
    );
    const { results } = await (mine ? query.bind(mine.id, mine.owner ? 1 : 0) : query).all<
      Pick<Row, "id" | "owner_id" | "public"> & { questions: number; updated_at: number; title: string; description: string; source: string | null }
    >();
    return results.map((r) => ({
      id: r.id, title: JSON.parse(r.title), description: JSON.parse(r.description), questions: r.questions,
      public: Boolean(r.public), mine: owns(this.viewer, r), updatedAt: r.updated_at,
      source: r.source ? JSON.parse(r.source) : undefined,
    }));
  }

  /** With its right answers, so never to someone who only came to play. */
  async get(id: string): Promise<QuizFull> {
    need(this.viewer);
    return full(await this.readable(id), this.viewer);
  }

  /** For the server itself, to start a game with: a player's phone never gets this. */
  async toPlay(id: string): Promise<QuizFull> {
    return full(await this.readable(id), this.viewer);
  }

  async create(input: unknown): Promise<QuizFull> {
    const viewer = need(this.viewer);
    const quiz = named(parseQuiz(input));
    const now = Date.now();
    const id = crypto.randomUUID();
    // Counted in the same statement, so that many at once cannot pass the limit.
    const { meta } = await this.db
      .prepare(
        `INSERT INTO quiz (id, owner_id, public, version, questions, data, created_at, updated_at)
         SELECT ?1, ?2, 0, 1, ?3, ?4, ?5, ?5 WHERE (SELECT count(*) FROM quiz WHERE owner_id = ?2) < ${PER_PERSON}`,
      )
      .bind(id, viewer.id, count(quiz), JSON.stringify(quiz), now)
      .run();
    if (!meta.changes) throw new Refused("full");
    return this.get(id);
  }

  /** `version` is the one the change was made on: a quiz changed meanwhile elsewhere is not overwritten. */
  async update(id: string, version: number, input: unknown): Promise<QuizFull> {
    const row = await this.writable(id);
    const quiz = named(parseQuiz(input), JSON.parse(row.data) as Quiz);
    if (row.public && quizProblems(quiz).length) throw new Refused("problems");
    return this.changed("data = ?3, questions = ?4, updated_at = ?5", id, version, JSON.stringify(quiz), count(quiz), Date.now());
  }

  async publish(id: string, on: boolean): Promise<QuizFull> {
    const row = await this.writable(id);
    if (!this.viewer!.owner) throw new Refused("owner");
    if (on && full(row, this.viewer).problems.length) throw new Refused("problems");
    return this.changed("public = ?3", id, row.version, on ? 1 : 0);
  }

  /** Writes only over the version it was made on, and gives back exactly what it wrote, even if another change follows at once. */
  private async changed(set: string, id: string, version: number, ...values: (string | number)[]): Promise<QuizFull> {
    const row = await this.db
      .prepare(`UPDATE quiz SET ${set}, version = version + 1 WHERE id = ?1 AND version = ?2 RETURNING ${COLUMNS}`)
      .bind(id, version, ...values)
      .first<Row>();
    if (!row) throw new Refused("changed");
    return full(row, this.viewer);
  }

  async remove(id: string): Promise<void> {
    await this.writable(id);
    await this.db.prepare("DELETE FROM quiz WHERE id = ?").bind(id).run();
  }

  private async readable(id: string): Promise<Row> {
    const row = await this.db.prepare(`SELECT ${COLUMNS} FROM quiz WHERE id = ?`).bind(id).first<Row>();
    // Another person's private quiz looks exactly like one that does not exist.
    if (!row || (!row.public && !owns(this.viewer, row))) throw new Refused("missing");
    return row;
  }

  private async writable(id: string): Promise<Row> {
    need(this.viewer);
    const row = await this.readable(id);
    if (!owns(this.viewer, row)) throw new Refused("missing");
    return row;
  }
}
