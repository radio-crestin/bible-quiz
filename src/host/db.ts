/**
 * D1's calls over PostgreSQL: prepare(sql).bind(…).first() | all() | run(), and batch(…) as one transaction.
 * As in D1, writes run one after another: each waits for the one before it, so a statement that looks before it writes
 * ("only if there are fewer than 200") sees all that was written before. Reads never wait.
 */
import { Pool, type PoolClient, type PoolConfig, types } from "pg";

export interface Result<T> { results: T[]; meta: { changes: number } }

/** Whole numbers and sums come back as numbers, as in D1, and not as text. */
const numbers: PoolConfig["types"] = {
  getTypeParser: ((oid: number, format: "text") => ([types.builtins.INT8, types.builtins.NUMERIC] as number[]).includes(oid) ? Number : types.getTypeParser(oid, format)) as typeof types.getTypeParser,
};

/** The one who writes holds this lock until its transaction ends. Other programs on this database may write beside it, and so may each other part of it. */
const WRITES = 7_015_001;
const LONGEST_WAIT = 10_000; // as for a connection
const ONLY_READS = /^\s*(SELECT|VALUES)\b/i;

/** `?` and `?1` as PostgreSQL wants them, and which of the values each one is. A value that no `?` names is left out: PostgreSQL would refuse it. */
export function placed(sql: string): { text: string; order: number[] } {
  const order: number[] = [];
  let next = 0;
  // Text, names and comments stay as they are, whatever is in them.
  const text = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|\?(\d*)/g, (whole, number: string | undefined) => {
    if (number === undefined) return whole;
    const value = number ? Number(number) - 1 : next++;
    if (!order.includes(value)) order.push(value);
    return `$${order.indexOf(value) + 1}`;
  });
  return { text, order };
}

/** PostgreSQL says in an error's details what was in the row, such as somebody's email, and errors go to the log. */
function withoutData(error: unknown) {
  if (error instanceof Error) for (const field of ["detail", "where", "internalQuery"]) delete (error as unknown as Record<string, unknown>)[field];
  return error;
}

export class Statement {
  constructor(private readonly db: Database, readonly sql: string, readonly values: readonly unknown[] = []) {}

  bind(...values: unknown[]) {
    return new Statement(this.db, this.sql, values);
  }

  async all<T = Record<string, unknown>>(): Promise<Result<T>> {
    return (await this.db.batch<T>([this]))[0]!;
  }

  run<T = Record<string, unknown>>() {
    return this.all<T>();
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return (await this.all<T>()).results[0] ?? null;
  }
}

export class Database {
  readonly pool: Pool;
  private readonly known = new Map<string, ReturnType<typeof placed>>();
  private readonly writes: { text: string; values: unknown[] };
  private last: Promise<unknown> = Promise.resolve();

  /** `schema`: the part of the database it works in. It then finds no table of another part, unless a statement names that part. */
  constructor(url: string, { schema, ...options }: PoolConfig & { schema?: string } = {}) {
    this.pool = new Pool({ ...(schema && { options: `-c search_path="${schema}"` }), connectionString: url, max: 10, connectionTimeoutMillis: 10_000, keepAlive: true, keepAliveInitialDelayMillis: 10_000, types: numbers, ...options });
    this.writes = schema ? { text: "SELECT pg_advisory_xact_lock(hashtextextended($1, $2))", values: [schema, WRITES] } : { text: "SELECT pg_advisory_xact_lock($1)", values: [WRITES] };
    // Here, so that it holds for every query on this pool, also those of a library that is given it.
    this.pool.on("connect", (client) => {
      const query = client.query.bind(client) as (...given: unknown[]) => unknown;
      client.query = ((...given: unknown[]) => {
        const last = given.at(-1);
        if (typeof last === "function") given[given.length - 1] = (error: unknown, ...more: unknown[]) => last(withoutData(error), ...more);
        const answer = query(...given);
        return answer instanceof Promise ? answer.catch((error) => { throw withoutData(error); }) : answer;
      }) as typeof client.query;
    });
    // A connection that breaks while nobody uses it, as when the database moves to its other copy: the next query opens a new one.
    this.pool.on("error", (error) => console.error("database:", error.message));
  }

  prepare(sql: string) {
    return new Statement(this, sql);
  }

  /** All of them or none. */
  async batch<T = Record<string, unknown>>(statements: readonly Statement[]): Promise<Result<T>[]> {
    if (statements.length === 1 && ONLY_READS.test(statements[0]!.sql)) return [await this.ask<T>(this.pool, statements[0]!)];
    const reads = statements.every((s) => ONLY_READS.test(s.sql));
    const work = () => this.transaction(async (client) => {
      if (!reads) await client.query(this.writes);
      const all: Result<T>[] = [];
      for (const statement of statements) all.push(await this.ask<T>(client, statement));
      return all;
    });
    return reads ? work() : this.inLine(work);
  }

  /** Those who write wait here for one another, and not at the lock, where each would keep a connection meanwhile: some dozens of them would leave none for those who read. */
  private inLine<T>(write: () => Promise<T>): Promise<T> {
    const asked = Date.now();
    const done = this.last.then(() => {
      if (Date.now() - asked > LONGEST_WAIT) throw new Error("timeout: too many writes wait for the database");
      return write();
    });
    this.last = done.catch(() => {});
    return done;
  }

  /** `held`: on this connection, which its owner keeps. */
  async transaction<T>(work: (client: PoolClient) => Promise<T>, held?: PoolClient): Promise<T> {
    const client = held ?? (await this.pool.connect());
    const lost = () => {}; // the query that waits hears of it; without a listener the whole process would stop
    client.on("error", lost);
    let broken = false;
    try {
      await client.query("BEGIN");
      const done = await work(client);
      await client.query("COMMIT");
      return done;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => (broken = true));
      throw error;
    } finally {
      client.off("error", lost);
      if (!held) client.release(broken);
      else if (broken) void held.end(); // its owner hears of it
    }
  }

  close() {
    return this.pool.end();
  }

  private async ask<T>(where: Pool | PoolClient, { sql, values }: Statement): Promise<Result<T>> {
    let query = this.known.get(sql);
    if (!query) this.known.set(sql, (query = placed(sql)));
    const given = query.order.map((i) => (typeof values[i] === "string" ? values[i].replaceAll("\0", "") : values[i])); // the one letter that PostgreSQL has no place for
    if (given.includes(undefined)) throw new TypeError(`A value is missing or undefined: ${sql.slice(0, 200)}`);
    const { rows, rowCount, command } = await where.query({ text: query.text, values: given });
    return { results: rows as T[], meta: { changes: command === "SELECT" ? 0 : (rowCount ?? 0) } };
  }
}
