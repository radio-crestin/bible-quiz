/**
 * Brings a database up to date: each .sql file of a folder once, in the order of their names, for the main part and for every domain's own.
 * All of it is one transaction, so either every part is as the new version needs it, or nothing changed and the version that runs goes on.
 * Not Drizzle's own way to do it (0.45): that one goes by the time of the last file that ran, so it leaves out a file that was written earlier and
 * came in later, as from another branch; it lets two run at once; and the links it writes between tables lead out of a domain's part into the main one.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { type PoolClient, escapeIdentifier } from "pg";
import type { Database } from "./db";

const ONE_AT_A_TIME = 7_015_002;
/** Somebody else has the table, and this one stands in line: or two wait for each other. */
const BUSY = ["55P03", "40P01"];

export interface Patience {
  /** How long a change may stand in line for a table, in ms: whoever comes after it waits too, and soon the whole site, whose connections they hold. */
  wait?: number;
  /** Then it lets everyone through for three times as long, and stands in line again, until so much time has passed in all. */
  most?: number;
}
export interface Ran { /** A domain, or null: the main part. */ part: string | null; files: string[] }

const filesIn = async (folder: string) => (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
/** Works in this part of the database until the transaction ends. */
const enter = (client: PoolClient, part: string | null) => client.query(`SET LOCAL search_path TO ${part === null ? "DEFAULT" : escapeIdentifier(part)}`);
const ranIn = async (client: PoolClient) => new Set((await client.query<{ name: string }>("SELECT name FROM migration")).rows.map((r) => r.name));

/** `domains`: the other parts, each made if it is not there. Gives back what ran now. */
export async function migrate(db: Database, folder: string, domains: readonly string[] = [], { wait = 300, most = 300_000 }: Patience = {}): Promise<Ran[]> {
  const files = await filesIn(folder), until = Date.now() + most;
  // The main part comes last: it has the most visitors, and what is changed there is closed to them until all is done.
  const work = async (client: PoolClient) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [ONE_AT_A_TIME]);
    // Should this process die, the database notices, also in the middle of a long change, and takes all of it back.
    await client.query(`SET LOCAL lock_timeout = ${Math.trunc(wait)}; SET LOCAL client_connection_check_interval = '5s'`);
    const all: Ran[] = [];
    for (const part of [...domains, null]) {
      if (part !== null) await client.query(`CREATE SCHEMA IF NOT EXISTS ${escapeIdentifier(part)}`);
      await enter(client, part);
      await client.query("CREATE TABLE IF NOT EXISTS migration (name TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now())");
      const ran = await ranIn(client), now = files.filter((name) => !ran.has(name));
      // An older version finds newer ones here, and has nothing to run. With something to run, a file that ran has another name now, and would run twice.
      const unknown = [...ran].filter((name) => !files.includes(name));
      if (now.length && unknown.length) throw new Error(`${part ?? "The main part"}: ${unknown.join(", ")} ran here and is not in ${folder}, which has ${now.join(", ")} to run. A migration that has run keeps its name.`);
      for (const name of now) {
        await client.query(await readFile(join(folder, name), "utf8")).catch((error: Error & { code?: string }) => {
          throw Object.assign(new Error(`${part ?? "The main part"}, ${name}: ${error.message}`), { code: error.code });
        });
        await client.query("INSERT INTO migration (name) VALUES ($1)", [name]);
      }
      all.push({ part, files: now });
    }
    return all;
  };
  for (let told = false; ; told = true) {
    try {
      return await db.transaction(work);
    } catch (error) {
      if (!BUSY.includes((error as { code?: string }).code ?? "") || Date.now() + 4 * wait > until) throw error;
      if (!told) console.log(`${(error as Error).message}: nothing was changed, and it is tried again until ${new Date(until).toISOString()}`);
      await new Promise((ok) => setTimeout(ok, 3 * wait));
    }
  }
}

/** The files that did not run yet, with the part they are missing in: what a new version must not start without. */
export async function missing(db: Database, folder: string, domains: readonly string[] = []): Promise<string[]> {
  const files = await filesIn(folder);
  return db.transaction(async (client) => {
    const all: string[] = [];
    for (const part of [null, ...domains]) {
      await enter(client, part);
      const { rows: [there] } = await client.query<{ yes: boolean }>("SELECT to_regclass('migration') IS NOT NULL AS yes");
      const ran = there!.yes ? await ranIn(client) : new Set<string>();
      all.push(...files.filter((name) => !ran.has(name)).map((name) => (part === null ? name : `${part}: ${name}`)));
    }
    return all;
  });
}
