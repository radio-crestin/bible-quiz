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
/**
 * A machine that died says no goodbye: PostgreSQL asks after 10 quiet seconds, and ends the connection, and its locks with it, 15 later. As it is set usually, that takes two hours.
 * The last one is for when that machine died before it heard an answer: PostgreSQL does not ask then, but sends the answer again for a quarter of an hour. Each connection that has locks begins with this.
 */
export const noticeDeath = (client: PoolClient) => client.query("SET tcp_keepalives_idle = 10; SET tcp_keepalives_interval = 5; SET tcp_keepalives_count = 3; SET tcp_user_timeout = 25000");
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
const DOOR_MS = 5000;
/** Those who are inside on a connection that is given up keep it for so long at most. */
const LEAVING_MS = 15_000;

/** One connection, and who is inside by its locks. */
interface Held { client: PoolClient; last: Promise<unknown>; inside: Set<Promise<void>>; over: boolean }

/**
 * What `Alone` (src/worker/alone.ts) is within one copy, between all of them; by locks of PostgreSQL and not by Redis, as what depends on it is who gets into an account.
 * Whoever wants to be alone holds the door first, so that nobody comes in any more, and then has the room once it is empty. All of a copy's locks are on one connection, so nobody who waits takes one more;
 * but a connection never waits for itself, so within the copy `Alone` comes first. Nobody waits at a lock there either: it is asked for again and again, as the others here use the same connection.
 */
export class Across {
  private connection: Promise<Held> | null = null;
  private before: Promise<unknown> = Promise.resolve(); // until the connection before it is given back: there is one at a time
  /** So long at most does anybody wait at the door, or hold it until those inside are out: a lock that nobody gives back would else keep everybody from signing in. Then they let go of all, and come again (src/worker/alone.ts). */
  doorFor = DOOR_MS;
  constructor(private readonly db: Database) {}

  private get held(): Promise<Held> {
    if (this.connection) return this.connection;
    const next = this.before.then(() => this.db.pool.connect()).then(async (client) => {
      const held: Held = { client, last: Promise.resolve(), inside: new Set(), over: false };
      client.on("error", () => {});
      (client as unknown as Client).once("end", () => { held.inside.clear(); this.leave(held); });
      await noticeDeath(client).catch((error) => { this.leave(held); throw error; });
      return held;
    });
    next.catch(() => void (this.connection === next && (this.connection = null)));
    return (this.connection = next);
  }

  /**
   * After a question that failed nobody knows whether PostgreSQL still does what it was asked, as when it stalled: it would then hold a lock of which we know nothing, for as long as the connection lasts.
   * So that ends, and all its locks with it, once those who are inside by them are out.
   */
  private leave(held: Held) {
    if (held.over) return;
    held.over = true;
    this.connection = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    this.before = Promise.race([Promise.all(held.inside), new Promise((ok) => (timer = setTimeout(ok, LEAVING_MS)))]).finally(() => (clearTimeout(timer), held.client.release(true)));
  }

  /** One question after another: they share the connection. */
  private inTurn<T>(held: Held, ask: () => Promise<T>): Promise<T> {
    const said = held.last.then(() => {
      if (held.over) throw new Error("the connection that has the locks ended");
      return ask();
    });
    held.last = said.catch(() => this.leave(held));
    return said;
  }

  private async within(held: Held, ask: () => Promise<{ rows: Got[] }>) {
    for (const end = Date.now() + this.doorFor; !(await this.inTurn(held, ask)).rows[0]!.got; await new Promise((ok) => setTimeout(ok, AGAIN_MS))) if (Date.now() > end) return false;
    return true;
  }

  /** Comes in, and gives what to do when going out. Null: not now, and nothing is held. */
  async comeIn(alone: boolean): Promise<(() => Promise<void>) | null> {
    const held = await this.held, { client } = held;
    let back: () => Promise<unknown>;
    if (alone) {
      if (!(await this.within(held, () => client.query<Got>("SELECT pg_try_advisory_lock($1, 0) AS got", [SIGNING_IN])))) return null;
      if (!(await this.within(held, () => client.query<Got>("SELECT pg_try_advisory_lock($1, 1) AS got", [SIGNING_IN])))) {
        await this.inTurn(held, () => client.query("SELECT pg_advisory_unlock($1, 0)", [SIGNING_IN]));
        return null;
      }
      back = () => client.query("SELECT pg_advisory_unlock($1, 1), pg_advisory_unlock($1, 0)", [SIGNING_IN]);
    } else {
      // Through the door and into the room, and the door is free again: one after the other, as CASE has it.
      if (!(await this.within(held, () => client.query<Got>(`SELECT CASE WHEN pg_try_advisory_lock_shared($1, 0) THEN
        CASE WHEN pg_try_advisory_lock_shared($1, 1) THEN pg_advisory_unlock_shared($1, 0) ELSE NOT pg_advisory_unlock_shared($1, 0) END ELSE false END AS got`, [SIGNING_IN])))) return null;
      back = () => client.query("SELECT pg_advisory_unlock_shared($1, 1)", [SIGNING_IN]);
    }
    const { promise: out, resolve } = Promise.withResolvers<void>();
    held.inside.add(out);
    return async () => {
      if (!held.over) await this.inTurn(held, back).catch(() => {}); // with a connection that ends they go too
      held.inside.delete(out);
      resolve();
    };
  }

  async close() {
    const held = await this.connection?.catch(() => null);
    held?.inside.clear();
    if (held) this.leave(held);
    await this.before;
  }
}
