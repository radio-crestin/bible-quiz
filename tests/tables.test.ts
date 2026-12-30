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
