/**
 * PostgreSQL through Drizzle, in two ways: `read`, which never waits, and `write`, all of it or nothing.
 * Writes run one after another: each waits for the one before it, so a statement that looks before it writes
 * ("only if there are fewer than 200") sees all that was written before.
 */
import { Column, Param, Placeholder, SQL, is, noopDecoder, sql } from "drizzle-orm";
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
interface Known<T> { execute(values?: Record<string, unknown>): Promise<T> }
type Ask<T> = (orm: Orm) => { prepare(name: string): Known<T> };
/** One value for the whole list, as `unnest` and `= ANY` take it: written into sql`…` as it is, a list becomes one value for each of its items. */
export const list = (values: readonly unknown[]) => sql.param(values);

const dialect = new PgDialect();
// Where a query has one table, Drizzle leaves its name off the columns, also inside sql`EXISTS (SELECT 1 FROM account WHERE ${account.userId} = ${user.id})`:
// "id" is then the account's own, and the answer wrong without a word. Here every column says its table.
const inside = dialect as unknown as { buildSelection(fields: unknown[], how: { isSingleTable?: boolean }): unknown };
const selection = inside.buildSelection.bind(dialect);
inside.buildSelection = (fields) => selection(fields, { isSingleTable: false });
interface Decoder { mapFromDriverValue(value: unknown): unknown }
/** Rows as they were asked for. Drizzle finds out anew for each value of each row how it is read: for a list of thousands that takes longer than the database does. */
function reader(fields: { path: string[]; field: unknown }[]) {
  if (fields.some((f) => f.path.length > 1)) return undefined; // one with parts, which Drizzle puts together
  const names = fields.map((f) => f.path[0]!);
  const decoders = fields.map(({ field }) => (is(field, Column) ? field : is(field, SQL) ? field : is(field, SQL.Aliased) ? field.sql : (field as { _: { sql: SQL } })._.sql)).map((of) => (is(of, Column) ? of : (of as unknown as { decoder: Decoder }).decoder) as Decoder);
  const asItCame = decoders.map((d) => d.mapFromDriverValue === Column.prototype.mapFromDriverValue || d === noopDecoder), none = Object.fromEntries(names.map((name) => [name, null]));
  return (rows: unknown[][]) => rows.map((row) => {
    const made: Record<string, unknown> = { ...none };
    for (let i = 0; i < names.length; i++) if (row[i] !== null) made[names[i]!] = asItCame[i] ? row[i] : decoders[i]!.mapFromDriverValue(row[i]);
    return made;
  });
}

/** Drizzle over one connection, or over all of them. */
class Session extends NodePgSession<any, any> {
  constructor(private readonly own: Pool | PoolClient, private readonly owner: Database) {
    super(own, dialect, undefined);
  }

  override prepareQuery<T extends PreparedQueryConfig>(...[query_, fields, name, inArrays, mapper, ...rest]: Parameters<NodePgSession<any, any>["prepareQuery"]>) {
    const query = super.prepareQuery<T>(query_, fields, name, inArrays, mapper ?? (fields && reader(fields)), ...rest);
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
const LONGEST_WAIT = 10_000; // as for a connection

/** PostgreSQL says in an error's details what was in the row, such as somebody's email, and in its message the value that it could not read. Errors go to the log. */
function withoutData(error: unknown) {
  if (!(error instanceof Error)) return error;
  for (const field of ["detail", "where", "internalQuery"]) delete (error as unknown as Record<string, unknown>)[field];
  const said = error.message, unread = String((error as { code?: string }).code).startsWith("22");
  error.message = unread ? said.replace(/"[^]*"/, '"…"') : said.replace(/: "[^]*/, ': "…"');
  if (error.message !== said) error.stack = error.stack?.replace(said, () => error.message);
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
  private readonly known = new WeakMap<Reader, Map<string, Known<unknown>>>();
  private last: Promise<unknown> = Promise.resolve();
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

  /**
   * What is asked all the time, faster: it is put together once, and from then on known by its name, here and in PostgreSQL. The name says all that its text depends on,
   * and each value has a place: `sql.placeholder("id")`. One written in as it is would be the same for whoever asks next, so it is refused; what never changes is written in sql`…`.
   * `on`: inside a write, what that one is given.
   */
  often<T>(name: string, ask: Ask<T>, values: Record<string, unknown> = {}, on: Orm = this.orm): Promise<T> {
    return this.put(name, name, ask, values, on);
  }

  /** The same for a search. Its name stays here: PostgreSQL would keep one plan for whatever is looked for, and "Ioan" is in a thousand quizzes where "Filipeni" is in ten. */
  search<T>(name: string, ask: Ask<T>, values: Record<string, unknown>): Promise<T> {
    return this.put(name, "", ask, values, this.orm);
  }

  private put<T>(name: string, there: string, ask: Ask<T>, values: Record<string, unknown>, on: Orm): Promise<T> {
    let all = this.known.get(on);
    if (!all) this.known.set(on, (all = new Map()));
    let known = all.get(name) as Known<T> | undefined;
    if (!known) {
      known = ask(on).prepare(there);
      const fixed = (known as unknown as { params: unknown[] }).params.filter((p) => !is(p, Placeholder) && !(is(p, Param) && is(p.value, Placeholder)));
      if (fixed.length) throw new TypeError(`${name}: ${fixed.length} of its values have no place of their own`);
      all.set(name, known);
    }
    return known.execute(values);
  }

  /** Drizzle over this one connection. */
  over(client: PoolClient): Orm {
    let orm = this.orms.get(client);
    if (!orm) this.orms.set(client, (orm = new NodePgDatabase(dialect, new Session(client, this) as never, undefined)));
    return orm;
  }

  /** All of it or nothing, once every write before it is over. */
  write<T>(work: (orm: Orm) => Promise<T>): Promise<T> {
    return this.inLine(() => this.transaction((client) => work(this.over(client)), undefined, this.begin));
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
