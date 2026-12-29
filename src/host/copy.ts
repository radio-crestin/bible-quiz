/** Moves a site's data from D1 to PostgreSQL, and back, for tables of the same names on both sides. Nothing is taken on trust: every row is read again and compared. */
import type { Pool, PoolClient } from "pg";
import type { Database } from "./db";

type Row = Record<string, unknown>;
/** Runs one statement on D1 and gives its rows: `wrangler d1 execute … --json`, or whatever reaches it. */
export type Ask = (sql: string) => Promise<Row[]>;
export interface Choice {
  /** Tables that stay behind. */
  skip?: string[];
  /** Tables that the database fills by itself from the others, such as a search's: only emptied. */
  derived?: string[];
  /** How a text of D1 is read where PostgreSQL would refuse it as it is: { quiz: { data: tidied } }. What is only written otherwise does not count as different. */
  read?: Record<string, Record<string, (text: string) => string>>;
  /** A column whose value has another name in D1, such as { quiz: { n: "rowid" } }. It is not written back. */
  from?: Record<string, Record<string, string>>;
  /** Columns that are written back only along with something else of their row: { quiz: ["created_at"] }, when each side put the same ones in at a time of its own. */
  along?: Record<string, string[]>;
  /** At most how many rows are asked for at a time. Tables with long rows are asked for fewer by themselves. */
  page?: Record<string, number>;
}
interface Column { name: string; type: string }
interface Table { name: string; key: string[]; columns: Column[]; identity: string[] }

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const PAGE = 1000;
const ANSWER = 10_000_000; // letters that D1 is asked for at a time

/** The tables of the database, each after those that it points to. */
async function tablesOf(client: Pool | PoolClient, { skip = [], derived = [] }: Choice): Promise<Table[]> {
  const { rows } = await client.query<{ name: string; key: string[] | null; to: string[]; columns: Column[]; identity: string[] }>(`
    SELECT c.relname AS name,
      (SELECT array_agg(a.attname::text ORDER BY k.place) FROM pg_index i, unnest(i.indkey) WITH ORDINALITY AS k (attnum, place) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum WHERE i.indrelid = c.oid AND i.indisprimary) AS key,
      ARRAY(SELECT DISTINCT t.relname::text FROM pg_constraint f JOIN pg_class t ON t.oid = f.confrelid WHERE f.conrelid = c.oid AND f.contype = 'f' AND f.confrelid <> c.oid) AS to,
      (SELECT json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, NULL)) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '') AS columns,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attidentity <> '') AS identity
    FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace ORDER BY c.relname`);
  const left = new Map(rows.filter((t) => ![...skip, ...derived].includes(t.name)).map((t) => [t.name, t]));
  const sorted: Table[] = [];
  while (left.size) {
    const next = [...left.values()].find((t) => !t.to.some((name) => left.has(name)));
    if (!next) throw new Error(`These tables point at each other: ${[...left.keys()].join(", ")}`);
    if (!next.key) throw new Error(`${next.name} has no primary key`);
    left.delete(next.name);
    sorted.push({ name: next.name, key: next.key, columns: next.columns, identity: next.identity });
  }
  return sorted;
}

/** One value, the same whichever side it comes from. */
function same(value: unknown, type: string): unknown {
  if (value === null || value === undefined) return null;
  if (type === "boolean") return typeof value === "string" ? value === "true" || value === "1" : Boolean(value);
  if (type.startsWith("timestamp")) {
    const time = value instanceof Date ? value : new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : (value as string | number));
    if (Number.isNaN(time.getTime())) throw new Error(`Not a time: ${JSON.stringify(value)}`);
    return time.toISOString();
  }
  if (type === "jsonb" || type === "json") return sorted(typeof value === "string" ? JSON.parse(value) : value);
  if (/int|numeric|double|real/.test(type)) return Number(value);
  return String(value).toWellFormed().replaceAll("\0", ""); // half a letter, or none at all, is no text for PostgreSQL
}
/** JSONB puts an object's fields in an order of its own. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]));
}
const keyOf = ({ key }: Table, row: Row) => JSON.stringify(key.map((k) => row[k]));

/** What D1 has of a table: only the columns that both sides have. Null: it has no such table. */
async function fromD1(ask: Ask, table: Table, { from = {}, page = {}, read = {} }: Choice): Promise<{ columns: Column[]; rows: Map<string, Row> } | null> {
  const there = new Set((await ask(`PRAGMA table_info(${quoted(table.name)})`)).map((c) => String(c.name)));
  if (!there.size) return null;
  const other = from[table.name] ?? {};
  const columns = table.columns.filter((c) => c.name in other || there.has(c.name));
  const lost = [...there].filter((name) => !columns.some((c) => c.name === name));
  if (lost.length) throw new Error(`${table.name}: D1 has ${lost.join(", ")}, and there is no place for it here`);
  const names = columns.map((c) => (c.name in other ? `${other[c.name]} AS ${quoted(c.name)}` : quoted(c.name))).join(", ");
  const rows = new Map<string, Row>();
  const [{ n, most } = { n: 0, most: 0 }] = await ask(`SELECT count(*) AS n, max(${columns.map((c) => `coalesce(length(${c.name in other ? other[c.name] : quoted(c.name)}), 0)`).join(" + ")}) AS most FROM ${quoted(table.name)}`);
  if (!n) return { columns, rows };
  const size = Math.max(1, Math.min(page[table.name] ?? PAGE, Math.floor(ANSWER / Math.max(1, Number(most)))));
  const readers = Object.entries(read[table.name] ?? {});
  const key = table.key.map(quoted).join(", ");
  // Each page begins after the last key of the one before. By its place (OFFSET), D1 would read all earlier rows again for each page, and it reads only so many a day.
  const edge = (value: unknown) => (typeof value === "number" ? String(value) : asBytes(Buffer.from(String(value))));
  for (let after = ""; ; ) {
    const some = await ask(`SELECT ${names} FROM ${quoted(table.name)}${after} ORDER BY ${key} LIMIT ${size}`);
    const before = rows.size;
    for (const one of some) {
      const row = Object.fromEntries(columns.map((c) => [c.name, same(one[c.name], c.type)]));
      for (const [name, tidy] of readers) if (typeof row[name] === "string") row[name] = tidy(row[name]);
      rows.set(keyOf(table, row), row);
    }
    const full = some.length === size;
    if (full ? rows.size === before : rows.size < Number(n)) throw new Error(`${table.name}: D1 counted ${n} rows and gave ${rows.size}. Try again`);
    if (!full) return { columns, rows };
    after = ` WHERE (${key}) > (${table.key.map((k) => edge(some.at(-1)![k])).join(", ")})`;
  }
}

/** Every table with what D1 has of it. Asked for before anything is begun here: D1 may take minutes, and PostgreSQL ends a transaction that is quiet for long. */
async function readD1(db: Database, ask: Ask, choice: Choice) {
  const all: { table: Table; had: Awaited<ReturnType<typeof fromD1>> }[] = [];
  for (const table of await tablesOf(db.pool, choice)) all.push({ table, had: await fromD1(ask, table, choice) });
  return all;
}

async function fromPostgres(client: PoolClient, table: Table, columns: Column[]): Promise<Map<string, Row>> {
  // JSON as text, or the driver would read it.
  const { rows } = await client.query<Row>(`SELECT ${columns.map((c) => (c.type.startsWith("json") ? `${quoted(c.name)}::text AS ${quoted(c.name)}` : quoted(c.name))).join(", ")} FROM ${quoted(table.name)}`);
  return new Map(rows.map((one) => {
    const row = Object.fromEntries(columns.map((c) => [c.name, same(one[c.name], c.type)]));
    return [keyOf(table, row), row];
  }));
}

function differ(a: Map<string, Row>, b: Map<string, Row>, along: string[] = []): Row[] {
  const rest = Object.fromEntries(along.map((name) => [name, null]));
  const told = (row?: Row) => row && JSON.stringify({ ...row, ...rest });
  return [...a].filter(([key, row]) => told(row) !== told(b.get(key))).map(([, row]) => row);
}

export interface Copied { table: string; rows: number; /** A table that D1 does not have yet. */ new?: true }

/** Empties the database's tables and fills them with what D1 has, whole or not at all: it is kept only if every row reads the same afterwards. */
export async function copyIn(db: Database, ask: Ask, choice: Choice = {}): Promise<Copied[]> {
  const all = await readD1(db, ask, choice);
  return db.transaction(async (client) => {
    await client.query(`TRUNCATE ${[...all.map(({ table }) => table.name), ...(choice.derived ?? [])].map(quoted).join(", ")}`);
    const report: Copied[] = [];
    for (const { table, had } of all) {
      if (!had) { report.push({ table: table.name, rows: 0, new: true }); continue; }
      const { columns, rows } = had;
      const values = [...rows.values()];
      for (let at = 0; at < values.length; at += 200) {
        const names = columns.map((c) => quoted(c.name)).join(", ");
        // As text, each turned into its column's own type by the database.
        const casts = columns.map((c) => `(r ->> '${c.name.replaceAll("'", "''")}')::${c.type}`).join(", ");
        await client.query(`INSERT INTO ${quoted(table.name)} (${names}) SELECT ${casts} FROM json_array_elements($1::json) r`, [JSON.stringify(values.slice(at, at + 200).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v !== null && typeof v === "object" ? JSON.stringify(v) : v]))))]);
      }
      const now = await fromPostgres(client, table, columns);
      const wrong = differ(rows, now);
      if (now.size !== rows.size || wrong.length) throw new Error(`${table.name}: ${rows.size} rows there, ${now.size} here, ${wrong.length} not the same. Nothing was kept`);
      for (const column of table.identity) await client.query(`SELECT setval(pg_get_serial_sequence($1, $2), coalesce((SELECT max(${quoted(column)}) FROM ${quoted(table.name)}), 0) + 1, false)`, [quoted(table.name), column]);
      report.push({ table: table.name, rows: rows.size });
    }
    return report;
  });
}

/** What each side has that the other does not, or not the same: nothing is changed. */
export async function compare(db: Database, ask: Ask, choice: Choice = {}): Promise<{ table: string; there: number; here: number; onlyThere: Row[]; onlyHere: Row[] }[]> {
  const all = await readD1(db, ask, choice);
  return db.transaction(async (client) => {
    const report = [];
    for (const { table, had } of all) {
      const columns = (had?.columns ?? table.columns).filter((c) => !(c.name in (choice.from?.[table.name] ?? {})));
      const only = (rows: Map<string, Row>) => new Map([...rows].map(([key, row]) => [key, Object.fromEntries(columns.map((c) => [c.name, row[c.name]]))]));
      const [there, here] = [only(had?.rows ?? new Map()), only(await fromPostgres(client, table, columns))];
      report.push({ table: table.name, there: there.size, here: here.size, onlyThere: differ(there, here), onlyHere: differ(here, there) });
    }
    return report;
  });
}

const LONGEST = 95_000; // D1 takes statements of up to 100 KB
const PIECE = 40_000; // bytes of a longer text that go into one statement: twice as many letters there
const SHORT = 500; // bytes of a text that goes into its row's own statement
const PIECES = "way_back_piece"; // where the longer ones are put together

/** A text as SQL. What people wrote goes as its bytes: nothing in it can then look like a statement, to D1 or to Wrangler, which reads the file before. */
const asBytes = (bytes: Uint8Array) => `CAST(X'${Buffer.from(bytes).toString("hex")}' AS TEXT)`;
function* inPieces(bytes: Uint8Array) {
  for (let from = 0, end; from < bytes.length; from = end) {
    end = Math.min(from + PIECE, bytes.length);
    while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--; // never inside a letter
    yield asBytes(bytes.subarray(from, end));
  }
}

/**
 * The statements that make D1 the same as the database again, for the way back: only what changed since is written. They go in together.
 * First what changed: a row that points to something else by now must not go with what it pointed to. Then what is gone, which
 * makes room for what is new, such as another account with the same email.
 */
export async function wayBack(db: Database, ask: Ask, choice: Choice = {}): Promise<string[]> {
  const all = await readD1(db, ask, choice);
  return db.transaction(async (client) => {
    const [changed, gone, added, pieces]: [string[], string[], string[], string[]] = [[], [], [], []];
    let long = 0;
    for (const { table, had } of all) {
      const columns = (had?.columns ?? table.columns).filter((c) => !(c.name in (choice.from?.[table.name] ?? {})));
      const here = await fromPostgres(client, table, columns);
      if (!had) {
        if (here.size) throw new Error(`D1 has no table ${table.name}, and there are ${here.size} rows for it`);
        continue;
      }
      const there = new Map([...had.rows].map(([key, row]) => [key, Object.fromEntries(columns.map((c) => [c.name, row[c.name]]))]));
      const literal = (value: unknown) => {
        if (value === null) return "NULL";
        if (typeof value === "boolean") return value ? "1" : "0";
        if (typeof value === "number") return String(value);
        const whole = typeof value === "object" ? JSON.stringify(value) : String(value);
        if (/^[\w@.:/+=-]{0,200}$/.test(whole)) return `'${whole}'`; // an id, a time, an email
        const bytes = Buffer.from(whole);
        if (bytes.length <= SHORT) return asBytes(bytes);
        const n = ++long;
        let first = true;
        for (const piece of inPieces(bytes)) {
          pieces.push(first ? `INSERT INTO ${PIECES} VALUES (${n}, ${piece});` : `UPDATE ${PIECES} SET part = part || ${piece} WHERE n = ${n};`);
          first = false;
        }
        return `(SELECT part FROM ${PIECES} WHERE n = ${n})`;
      };
      const where = (row: Row) => table.key.map((k) => `${quoted(k)} = ${literal(row[k])}`).join(" AND ");
      gone.unshift(...[...there].filter(([key]) => !here.has(key)).map(([, row]) => `DELETE FROM ${quoted(table.name)} WHERE ${where(row)};`));
      const rest = columns.filter((c) => !table.key.includes(c.name));
      for (const row of differ(here, there, choice.along?.[table.name])) {
        const old = there.has(keyOf(table, row));
        const statement = old
          ? `UPDATE ${quoted(table.name)} SET ${rest.map((c) => `${quoted(c.name)} = ${literal(row[c.name])}`).join(", ")} WHERE ${where(row)};`
          : `INSERT INTO ${quoted(table.name)} (${columns.map((c) => quoted(c.name)).join(", ")}) VALUES (${columns.map((c) => literal(row[c.name])).join(", ")});`;
        if (Buffer.byteLength(statement) > LONGEST) throw new Error(`${table.name} ${keyOf(table, row)} has too many columns for one statement of D1`);
        (old ? changed : added).push(statement);
      }
    }
    const writes = [...changed, ...gone, ...added];
    if (!writes.length) return [];
    const held = pieces.length ? { before: [`CREATE TABLE ${PIECES} (n INTEGER PRIMARY KEY, part TEXT NOT NULL);`, ...pieces], after: [`DROP TABLE ${PIECES};`] } : { before: [], after: [] };
    return ["PRAGMA defer_foreign_keys = ON;", ...held.before, ...writes, ...held.after];
  });
}
