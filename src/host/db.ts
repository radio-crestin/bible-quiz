/**
 * PostgreSQL through Drizzle, in two ways: `read`, which never waits, and `write`, all of it or nothing.
 * Writes run one after another: each waits for the one before it, so a statement that looks before it writes
 * ("only if there are fewer than 200") sees all that was written before.
 */
import { sql } from "drizzle-orm";
import { NodePgDatabase } from "drizzle-orm/node-postgres";
import { NodePgSession } from "drizzle-orm/node-postgres/session";
import { PgDialect, type PreparedQueryConfig } from "drizzle-orm/pg-core";
import { Pool, type PoolClient, type PoolConfig, escapeLiteral, types } from "pg";

/** Whole numbers and sums come back as numbers, and not as text. */
const numbers: PoolConfig["types"] = {
  getTypeParser: ((oid: number, format: "text") => ([types.builtins.INT8, types.builtins.NUMERIC] as number[]).includes(oid) ? Number : types.getTypeParser(oid, format)) as typeof types.getTypeParser,
};

/** What may be asked and changed: inside `write`, and by Better Auth, which has its own order. */
export type Orm = NodePgDatabase;
/** What may only be asked. */
export type Reader = Pick<Orm, "select" | "selectDistinct" | "selectDistinctOn">;
/** One value for the whole list, as `unnest` and `= ANY` take it: written into sql`…` as it is, a list becomes one value for each of its items. */
export const list = (values: readonly unknown[]) => sql.param(values);

const dialect = new PgDialect();
// Where a query has one table, Drizzle leaves its name off the columns, also inside sql`EXISTS (SELECT 1 FROM account WHERE ${account.userId} = ${user.id})`:
// "id" is then the account's own, and the answer wrong without a word. Here every column says its table.
const inside = dialect as unknown as { buildSelection(fields: unknown[], how: { isSingleTable?: boolean }): unknown };
const selection = inside.buildSelection.bind(dialect);
inside.buildSelection = (fields) => selection(fields, { isSingleTable: false });
/** Drizzle over one connection, or over all of them. */
class Session extends NodePgSession<any, any> {
  constructor(private readonly own: Pool | PoolClient, private readonly owner: Database) {
    super(own, dialect, undefined);
  }

  override prepareQuery<T extends PreparedQueryConfig>(...asked: Parameters<NodePgSession<any, any>["prepareQuery"]>) {
    const query = super.prepareQuery<T>(...asked);
    // Drizzle puts the values, such as somebody's email, in the message of an error, and errors go to the log. PostgreSQL's own goes on as it is.
    // And it reads numbers and times in a way of its own, but only from columns that it knows: here they are read as everywhere else.
    const inside = query as unknown as { queryWithCache(text: string, values: unknown[], ask: () => Promise<unknown>): Promise<unknown>; rawQueryConfig: { types: unknown }; queryConfig: { types: unknown } };
    inside.queryWithCache = (_text, _values, ask) => ask();
    inside.rawQueryConfig.types = inside.queryConfig.types = numbers;
    return query;
  }

  /** For Better Auth, which asks Drizzle for one: ours, which gives a broken connection back as one. */
  override transaction<T>(work: (orm: never) => Promise<T>): Promise<T> {
    if (!(this.own instanceof Pool)) throw new Error("This is in a transaction already");
    return this.owner.transaction((client) => work(this.owner.over(client) as never));
  }
}

/** The one who writes holds this lock until its transaction ends. Other programs on this database may write beside it, and so may each other part of it. */
const WRITES = 7_015_001;

/** PostgreSQL says in an error's details what was in the row, such as somebody's email, and errors go to the log. */
function withoutData(error: unknown) {
  if (error instanceof Error) for (const field of ["detail", "where", "internalQuery"]) delete (error as unknown as Record<string, unknown>)[field];
  return error;
}

/** The one letter that PostgreSQL has no place for is left out. A value that is not there is a mistake here, and never the database's NULL. */
function sendable(value: unknown): unknown {
  if (value === undefined) throw new TypeError("A value is undefined");
  return typeof value === "string" ? value.replaceAll("\0", "") : Array.isArray(value) ? value.map((v) => (typeof v === "string" ? v.replaceAll("\0", "") : v)) : value;
}

export class Database {
  readonly pool: Pool;
  /** Reads as they are written in src/db/schema.ts's words: db.read.select().from(quiz). */
  readonly read: Reader;
  /** Everything, with nobody waiting for anybody: for Better Auth. The site's own changes go through `write`. */
  readonly orm: Orm;
  private readonly orms = new WeakMap<PoolClient, Orm>();
  /** Begins a write once the one before it is over, in one go: nobody else waits longer for the way there and back. */
  private readonly begin: string;

  /** `schema`: the part of the database it works in. It then finds no table of another part, unless a statement names that part. */
  constructor(url: string, { schema, ...options }: PoolConfig & { schema?: string } = {}) {
    this.pool = new Pool({ ...(schema && { options: `-c search_path="${schema}"` }), connectionString: url, max: 10, connectionTimeoutMillis: 10_000, keepAlive: true, keepAliveInitialDelayMillis: 10_000, types: numbers, ...options });
    this.begin = `BEGIN; SELECT pg_advisory_xact_lock(${schema ? `hashtextextended(${escapeLiteral(schema)}, ${WRITES})` : WRITES})`;
    this.read = this.orm = new NodePgDatabase(dialect, new Session(this.pool, this) as never, undefined);
    // Here, so that it holds for every query on this pool, also those of a library that is given it.
    this.pool.on("connect", (client) => {
      const query = client.query.bind(client) as (...given: unknown[]) => unknown;
      client.query = ((...given: unknown[]) => {
        const [asked, values] = given as [string | { values?: unknown[] }, unknown];
        if (typeof asked === "object" && asked.values) given[0] = { ...asked, values: asked.values.map(sendable) };
        if (Array.isArray(values)) given[1] = values.map(sendable);
        const last = given.at(-1);
        if (typeof last === "function") given[given.length - 1] = (error: unknown, ...more: unknown[]) => last(withoutData(error), ...more);
        const answer = query(...given);
        return answer instanceof Promise ? answer.catch((error) => { throw withoutData(error); }) : answer;
      }) as typeof client.query;
    });
    // A connection that breaks while nobody uses it, as when the database moves to its other copy: the next query opens a new one.
    this.pool.on("error", (error) => console.error("database:", error.message));
  }

  /** Drizzle over this one connection. */
  over(client: PoolClient): Orm {
    let orm = this.orms.get(client);
    if (!orm) this.orms.set(client, (orm = new NodePgDatabase(dialect, new Session(client, this) as never, undefined)));
    return orm;
  }

  /** All of it or nothing, once every write before it is over. */
  write<T>(work: (orm: Orm) => Promise<T>): Promise<T> {
    return this.transaction((client) => work(this.over(client)), undefined, this.begin);
  }

  /** `held`: on this connection, which its owner keeps. */
  async transaction<T>(work: (client: PoolClient) => Promise<T>, held?: PoolClient, begin = "BEGIN"): Promise<T> {
    const client = held ?? (await this.pool.connect());
    const lost = () => {}; // the query that waits hears of it; without a listener the whole process would stop
    client.on("error", lost);
    let broken = false;
    try {
      await client.query(begin);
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
}
