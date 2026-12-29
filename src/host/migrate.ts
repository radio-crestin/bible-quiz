/** Brings a database up to date: each .sql file of a folder once, in the order of their names, whole or not at all. */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Database } from "./db";

const ONE_AT_A_TIME = 7_015_002;

/** Gives back the files that ran now. */
export function migrate(db: Database, folder: string): Promise<string[]> {
  return db.transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [ONE_AT_A_TIME]);
    await client.query("CREATE TABLE IF NOT EXISTS migration (name TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const { rows } = await client.query<{ name: string }>("SELECT name FROM migration");
    const done = new Set(rows.map((r) => r.name));
    const files = (await readdir(folder)).filter((name) => name.endsWith(".sql") && !done.has(name)).sort();
    for (const name of files) {
      await client.query(await readFile(join(folder, name), "utf8"));
      await client.query("INSERT INTO migration (name) VALUES ($1)", [name]);
    }
    return files;
  });
}
