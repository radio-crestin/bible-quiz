import { expect, test } from "bun:test";
import { type SQL, is } from "drizzle-orm";
import { PgColumn, PgDialect, PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "../src/db/schema";
import { freshDatabase } from "../src/host/testing";

const dialect = new PgDialect();
const tables = (Object.values(schema) as unknown[]).flatMap((t) => (is(t, PgTable) ? [getTableConfig(t)] : []));
/** As PostgreSQL writes it: without quotes, brackets, the table's name or a cast to text. */
const plain = (said: string) => said.replace(/"\w+"\.|["()]|::text/g, "").replace(/\s+/g, " ").trim();
const words = (what: SQL) => plain(dialect.sqlToQuery(what).sql);
const nameOf = (c: unknown) => (is(c, PgColumn) ? c.name : "");

/** What src/db/schema.ts says, in the words of the question below. */
const said = Object.fromEntries(tables.map((t) => [t.name, {
  columns: Object.fromEntries(t.columns.map((c) => [c.name, [
    c.getSQLType(), c.notNull ? "not null" : "", c.generatedIdentity ? `identity ${c.generatedIdentity.type}` : c.generated ? `made of ${words(c.generated.as as SQL)}` : c.hasDefault ? "default" : "",
  ].filter(Boolean).join(", ")])),
  key: [...t.primaryKeys.flatMap((k) => k.columns.map(nameOf)), ...t.columns.filter((c) => c.primary).map((c) => c.name)].join(),
  unique: t.columns.filter((c) => c.isUnique).map((c) => `${c.uniqueName}: ${c.name}`).sort(),
  links: t.foreignKeys.map((k) => { const r = k.reference(); return `${r.columns.map(nameOf)} to ${getTableConfig(r.foreignTable).name} ${r.foreignColumns.map(nameOf)}, on delete ${k.onDelete}`; }).sort(),
  indexes: t.indexes.map(({ config: i }) => `${i.name}: ${i.unique ? "unique " : ""}${i.method} ${i.columns.map((c) => ("name" in c ? `${c.name}${c.indexConfig?.order === "desc" ? " DESC" : ""}` : words(c as SQL)))}${i.where ? ` where ${words(i.where)}` : ""}`).sort(),
}]));

test("src/db/schema.ts says what the migrations make: every table, column, key, link and index, and nothing else", async () => {
  const { db } = await freshDatabase("migrations");
  const rows = async (sql: string) => (await db.pool.query<Record<string, string>>(sql)).rows;
  const names = (await rows("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'")).map((r) => r.name!);
  const there = Object.fromEntries(names.filter((name) => name !== "migration").map((name) => [name, { columns: {} as Record<string, string>, key: "", unique: [] as string[], links: [] as string[], indexes: [] as string[] }]));
  for (const c of await rows(`SELECT c.relname AS "table", a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS needed, a.attidentity AS identity, a.attgenerated AS made, pg_get_expr(d.adbin, d.adrelid) AS usual
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped`))
    if (there[c.table!]) there[c.table!]!.columns[c.name!] = [c.type, c.needed ? "not null" : "", c.identity ? `identity ${c.identity === "a" ? "always" : "byDefault"}` : c.made ? `made of ${plain(c.usual!)}` : c.usual ? "default" : ""].filter(Boolean).join(", ");
  for (const k of await rows(`SELECT conrelid::regclass::text AS "table", contype AS kind, conname AS name, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'u', 'f')`)) {
    const t = there[k.table!.replaceAll('"', "")];
    if (!t) continue;
    const [, own, to, theirs, gone] = k.def!.match(/\(([^)]*)\)(?: REFERENCES (\S+?)\(([^)]*)\) ON DELETE (.*))?$/)!;
    if (k.kind === "p") t.key = plain(own!).replaceAll(", ", ",");
    else if (k.kind === "u") t.unique.push(`${k.name}: ${plain(own!)}`);
    else t.links.push(`${plain(own!)} to ${plain(to!)} ${plain(theirs!)}, on delete ${gone!.toLowerCase()}`);
  }
  for (const i of await rows("SELECT tablename AS \"table\", indexname AS name, indexdef AS def FROM pg_indexes WHERE schemaname = 'public' AND indexname NOT IN (SELECT conname FROM pg_constraint)")) {
    const [, unique, method, columns, where] = i.def!.match(/^CREATE (UNIQUE )?INDEX .*? USING (\w+) \((.*?)\)(?: WHERE (.*))?$/)!;
    there[i.table!]?.indexes.push(`${i.name}: ${unique ? "unique " : ""}${method} ${plain(columns!).replaceAll(", ", ",")}${where ? ` where ${plain(where)}` : ""}`);
  }
  for (const t of Object.values(there)) for (const list of [t.unique, t.links, t.indexes]) list.sort();
  expect(said).toEqual(there);
});

/** While a new version's migrations run, and also after going back to the version before, that one works on these tables. What ran before this rule was looked at by hand. */
const SINCE = "0009";
test("a migration only adds, or says why the version before goes on without what it takes away", async () => {
  for (const name of new Bun.Glob("*.sql").scanSync("migrations")) {
    if (name < SINCE) continue;
    const sql = await Bun.file(`migrations/${name}`).text();
    const takes = sql.replace(/--.*/g, "").match(/\b(DROP\s+(TABLE|COLUMN|VIEW|FUNCTION|SCHEMA)|RENAME|TRUNCATE|ALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE|SET\s+NOT\s+NULL)\b/i)?.[0];
    if (takes && !/^-- The version before: \S/m.test(sql)) throw new Error(`migrations/${name} has "${takes}". The version before still runs meanwhile. If it goes on all the same, say how in a line "-- The version before: …"`);
  }
});

/** Where SQL is not Drizzle's own: what each of these files needs it for, and each text of theirs that is put together. Any other is written out whole, its values apart. */
const PLAIN: Record<string, { why: string; made?: string[] }> = {
  "src/host/db.ts": { why: "how a write begins and ends", made: ["begin"] },
  "src/host/migrate.ts": { why: "the migrations themselves", made: ["`SET LOCAL search_path TO ${part === null ?", "`SET LOCAL lock_timeout = ${Math.trunc(wait)}", "`CREATE SCHEMA IF NOT EXISTS ${escapeIdentifier(part)}`", "await readFile(join(folder, name)"] },
  "src/host/copy.ts": { why: "moves the old site's data, table by table", made: ["`SELECT ${columns.map(", "`TRUNCATE ${[...all.map(", "`INSERT INTO ${quoted(table.name)} (${names})", "`SELECT setval(pg_get_serial_sequence($1, $2), coalesce((SELECT max(${quoted("] },
  "src/host/locks.ts": { why: "PostgreSQL's locks between the site's copies, which last as long as the connection they were taken on: Drizzle takes any" },
  "src/host/live.ts": { why: "who has the games, and the kinds of its columns", made: ["ALIVE", 'types[i] ?? "text"'] },
  "src/server.ts": { why: "whether the database answers" }, "src/prepare.ts": { why: "that only one runs" }, "src/db/schema.ts": { why: "columns that the database makes itself", made: ["how"] },
  "src/host/testing.ts": { why: "only for tests", made: ["{ text: sql.replace(", "`CREATE DATABASE", "`DROP DATABASE"] },
};
/** What in this file asks the database in words of its own. */
function byItself(name: string, code: string): string[] {
  const known = PLAIN[name], found: string[] = [];
  const say = (at: number) => found.push(`${name}: ${code.slice(at, at + 90).split("\n")[0]}`);
  for (const { index, 0: call } of code.matchAll(/(?<!\breq)\.(query|raw|unsafe)\s*(<[^()]*>)?\(\s*|\.execute\s*\(\s*(?!sql`)/g)) {
    const text = code.slice(index + call.length), whole = /^("[^"\n]*"|`(?:(?!\$\{)[^`])*`)\s*[,)]/.test(text) && !call.startsWith(".raw");
    if (call.startsWith(".execute") ? name !== "src/host/db.ts" : !known || !(whole || known.made?.some((made) => text.startsWith(made)))) say(index);
  }
  // A way in by another name, or to a connection where anything may be asked.
  if (!known) for (const { index } of code.matchAll(/(?<!\b(?:req|ctx))\.query\b(?!\s*[<(])|\[\s*["'`](query|execute|raw|pool)["'`]|\b(const|let|var)\s*\{[^}]*\b(query|execute|raw|pool)\b[^}]*\}\s*=|\bpool\b|\.(transaction|over)\s*\(\s*[^)\s]|\bfrom "pg\b|\bnew SQL\b|\bStringChunk\b/g)) say(index);
  return found;
}
test("nothing asks the database but Drizzle, and no text is put into SQL as it is", async () => {
  const found = [], around = [];
  for (const name of new Bun.Glob("src/**/*.{ts,tsx}").scanSync(".")) {
    if (name.endsWith(".test.ts") || name.startsWith("src/client/")) continue;
    const code = await Bun.file(name).text();
    found.push(...byItself(name, code));
    // Better Auth has a way in of its own, which waits for nobody: the site's changes would pass its limits there.
    if (!name.startsWith("src/host/") && /\.orm\b/.test(code)) around.push(name);
  }
  expect(found).toEqual([]);
  expect(around).toEqual(["src/worker/auth.ts"]);
});
test("such a thing is found, however it is written", () => {
  const text = "`DELETE FROM quiz WHERE id = '${id}'`";
  for (const wrong of [
    `db.transaction((c) => c.query("SELECT * FROM quiz WHERE id = '" + id + "'"))`, "db.transaction((c) => c.query(text))", `c.query({ text: ${text} })`, `c.query<Row>(${text})`, `db.write((o) => o.execute(${text}))`, "o.execute(text)",
    `sql.raw(id)`, `db.pool.connect()`, "const { query } = client;", `client["query"](text)`, "const ask = client.query.bind(client);", 'import { Client } from "pg";', "new SQL([new StringChunk(id)])", "db.over(client)",
  ]) expect([wrong, byItself("src/worker/new.ts", wrong).length > 0]).toEqual([wrong, true]);
  for (const wrong of [`client.query(${text})`, "client.query(text)", `client.query("SELECT " + name)`, "sql.raw(name)"]) expect([wrong, byItself("src/host/live.ts", wrong).length]).toEqual([wrong, 1]);
  for (const right of ["orm.execute(sql`DELETE FROM ${quiz} WHERE ${quiz.id} = ${id}`)", "z.object({}).parse(c.req.query())", "db.read.select().from(quiz)", "this.over()"]) expect(byItself("src/worker/new.ts", right)).toEqual([]);
});
