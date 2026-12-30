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

/** Where SQL is not Drizzle's own: what each of these files needs it for. */
const PLAIN: Record<string, string> = {
  "src/host/db.ts": "how a write begins and ends", "src/host/migrate.ts": "the migrations themselves", "src/host/copy.ts": "moves the old site's data, table by table", "src/host/live.ts": "who has the games, and the kinds of its columns",
  "src/server.ts": "whether the database answers", "src/prepare.ts": "that only one runs", "src/db/schema.ts": "columns that the database makes itself", "src/host/testing.ts": "only for tests",
};
test("nothing asks the database but Drizzle, and no text is put into SQL as it is", async () => {
  const found = [];
  for (const name of new Bun.Glob("src/**/*.{ts,tsx}").scanSync(".")) {
    if (name in PLAIN || name.endsWith(".test.ts")) continue;
    const code = await Bun.file(name).text();
    for (const [what] of code.matchAll(/\bsql\.raw\b|\bpool\b|\.query\(\s*[`"']\s*\w+ \w+|\bfrom "pg"|\bnew SQL\b/g)) if (!/^\.query\(/.test(what) || /select|insert|update|delete/i.test(what)) found.push(`${name}: ${what}`);
  }
  expect(found).toEqual([]);
  // Better Auth has a way in of its own, which waits for nobody: the site's changes would pass its limits there.
  const around = [];
  for (const name of new Bun.Glob("src/**/*.ts").scanSync(".")) if (!/^src\/host\//.test(name) && /\.orm\b/.test(await Bun.file(name).text())) around.push(name);
  expect(around).toEqual(["src/worker/auth.ts"]);
});
