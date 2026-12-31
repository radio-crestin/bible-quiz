/**
 * PostgreSQL's locks between the site's copies: who has which live objects, and who is alone while a password changes. Only here is PostgreSQL asked for them, in plain SQL:
 * such a lock lasts for as long as the connection that took it, so each of these is asked on a connection of its own, which Drizzle, that takes any, cannot promise.
 */
import type { Client, PoolClient } from "pg";
import type { Database } from "./db";
import { SHARES } from "./shares";

/** The lock of whoever has all objects alone, as every version before had them. Copies that share them hold it together: so neither begins while the other is there. */
const ONLY_ONE = 7_015_003;
/** The locks of the shares, by their numbers; of those who take part; and of sign-ins, where 0 is the door and 1 the room. */
const SHARE = 7_015_004, TAKES_PART = 7_015_005, SIGNING_IN = 7_015_006;
const NAME = "quiz copy "; // before a copy's name, in the name that its connection has in PostgreSQL
type Got = { got: boolean };

/** `together`: beside other copies that share the objects; else alone. */
export const mayServe = async (client: PoolClient, together: boolean) => (await (together
  ? client.query<Got>("SELECT pg_try_advisory_lock_shared($1) AS got", [ONLY_ONE])
  : client.query<Got>("SELECT pg_try_advisory_lock($1) AS got", [ONLY_ONE]))).rows[0]!.got;

// ---------------------------------------------------------------- who has which objects

/** `parts`: those who take part, with how many shares each has. One that is about to stop has its shares a little longer, and takes no more. `there`: all of them. */
export interface Look { holders: (string | undefined)[]; parts: Map<string, number>; there: Set<string> }

export async function look(client: PoolClient): Promise<Look> {
  const { rows } = await client.query<{ who: string; part: boolean; shares: number[] }>(`SELECT a.application_name AS who, bool_or(l.classid = $2::int8) AS part, coalesce(array_agg(l.objid::int8::int4) FILTER (WHERE l.classid = $1::int8), '{}') AS shares
    FROM pg_lock_status() l JOIN pg_stat_get_activity(NULL) a USING (pid)
    WHERE l.locktype = 'advisory' AND l.granted AND l.objsubid = 2 AND l.classid IN ($1::int8, $2::int8) AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND starts_with(a.application_name, $3) GROUP BY 1`, [SHARE, TAKES_PART, NAME]);
  const seen: Look = { holders: new Array(SHARES).fill(undefined), parts: new Map(), there: new Set() };
  for (const { who, part, shares } of rows) {
    const copy = who.slice(NAME.length);
    seen.there.add(copy);
    for (const n of shares) seen.holders[n] = copy;
    if (part) seen.parts.set(copy, shares.length);
  }
  return seen;
}

export const comeIn = async (client: PoolClient, me: string) => {
  await client.query("SELECT set_config('application_name', $1, false)", [NAME + me]);
  await client.query("SELECT pg_advisory_lock_shared($1, 0)", [TAKES_PART]);
};
/** Takes no more shares, and keeps those it has. */
export const takeNoMore = (client: PoolClient) => client.query("SELECT pg_advisory_unlock_shared($1, 0)", [TAKES_PART]);
/** Those of them that nobody else has. */
export const lock = async (client: PoolClient, shares: number[]) => (await client.query<{ n: number }>("SELECT n FROM unnest($2::int4[]) AS n WHERE pg_try_advisory_lock($1, n)", [SHARE, shares])).rows.map(({ n }) => n);
export const unlock = (client: PoolClient, shares: number[]) => client.query("SELECT pg_advisory_unlock($1, n) FROM unnest($2::int4[]) AS n", [SHARE, shares]);

// ---------------------------------------------------------------- who is alone

const AGAIN_MS = 15;

/**
 * What `Alone` (src/worker/alone.ts) is within one copy, between all of them; by locks of PostgreSQL and not by Redis, as what depends on it is who gets into an account.
 * Whoever wants to be alone holds the door first, so that nobody comes in any more, and then has the room once it is empty. All of a copy's locks are on one connection, so nobody who waits takes one more;
 * but a connection never waits for itself, so within the copy `Alone` comes first. Nobody waits at a lock there either: it is asked for again and again, as the others here use the same connection.
 */
export class Across {
  private connection: Promise<PoolClient> | null = null;
  constructor(private readonly db: Database) {}

  private get client(): Promise<PoolClient> {
    if (this.connection) return this.connection;
    const next = this.db.pool.connect().then((client) => {
      client.on("error", () => {});
      (client as unknown as Client).once("end", () => { if (this.connection === next) this.connection = null, client.release(true); });
      return client;
    });
    next.catch(() => void (this.connection === next && (this.connection = null)));
    return (this.connection = next);
  }

  private last: Promise<unknown> = Promise.resolve();
  /** One question after another: they share the connection. */
  private inTurn<T>(ask: () => Promise<T>): Promise<T> {
    const said = this.last.then(ask);
    this.last = said.catch(() => {});
    return said;
  }

  private async until(ask: () => Promise<{ rows: Got[] }>) {
    while (!(await this.inTurn(ask)).rows[0]!.got) await new Promise((ok) => setTimeout(ok, AGAIN_MS));
  }

  async turn<T>(alone: boolean, work: () => Promise<T>): Promise<T> {
    const client = await this.client;
    let back: (() => Promise<unknown>) | undefined;
    try {
      if (alone) {
        await this.until(() => client.query<Got>("SELECT pg_try_advisory_lock($1, 0) AS got", [SIGNING_IN]));
        back = () => client.query("SELECT pg_advisory_unlock($1, 0)", [SIGNING_IN]);
        await this.until(() => client.query<Got>("SELECT pg_try_advisory_lock($1, 1) AS got", [SIGNING_IN]));
        back = () => client.query("SELECT pg_advisory_unlock($1, 1), pg_advisory_unlock($1, 0)", [SIGNING_IN]);
      } else {
        // Through the door and into the room, and the door is free again: one after the other, as CASE has it.
        await this.until(() => client.query<Got>(`SELECT CASE WHEN pg_try_advisory_lock_shared($1, 0) THEN
          CASE WHEN pg_try_advisory_lock_shared($1, 1) THEN pg_advisory_unlock_shared($1, 0) ELSE NOT pg_advisory_unlock_shared($1, 0) END ELSE false END AS got`, [SIGNING_IN]));
        back = () => client.query("SELECT pg_advisory_unlock_shared($1, 1)", [SIGNING_IN]);
      }
      return await work();
    } finally {
      if (back) await this.inTurn(back).catch(() => {}); // a connection that ended took them along
    }
  }

  async close() {
    const client = await this.connection?.catch(() => null);
    this.connection = null;
    client?.release(true);
  }
}
