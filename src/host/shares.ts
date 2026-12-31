/**
 * Which copy of the site has which live objects. They are dealt out in shares, each to one copy at a time, and PostgreSQL's locks say to whom: a copy has a share for as long as its
 * connection holds that lock, and it saves over the same connection. So there is never a moment when two copies could save the same object, and no list that may be wrong.
 */
import type { PoolClient } from "pg";

export const SHARES = 128;
/** The lock of whoever has all objects alone, as every version before had them. Copies that share them hold it together: so neither begins while the other is there. */
export const ONLY_ONE = 7_015_003;
/** The locks of the shares, by their numbers, and of those who take part. */
const SHARE = 7_015_004, TAKES_PART = 7_015_005;
const NAME = "quiz copy "; // before a copy's name, in the name that its connection has in PostgreSQL

/** The same in every version, for as long as two of them may run beside each other. */
export const shareOf = (key: string) => Bun.hash.xxHash32(key) % SHARES;

/** Shares that nobody has, each to whoever has the fewest then. Every copy that sees the same comes to the same, so no two reach for one. `counts`: how many each copy has. */
export function deal(free: readonly number[], counts: ReadonlyMap<string, number>): Map<string, number[]> {
  const all = [...counts].map(([copy, n]) => ({ copy, n, given: [] as number[] })).sort((a, b) => (a.copy < b.copy ? -1 : 1));
  for (const share of all.length ? free : []) {
    const least = all.reduce((a, b) => (b.n < a.n ? b : a));
    least.n++;
    least.given.push(share);
  }
  return new Map(all.map(({ copy, given }) => [copy, given]));
}

/** `parts`: those who take part, with how many shares each has. One that is about to stop has its shares a little longer, and takes no more. `there`: all of them. */
export interface Look { holders: (string | undefined)[]; parts: Map<string, number>; there: Set<string> }

const LOOK = {
  name: "who has the shares",
  text: `SELECT a.application_name AS who, bool_or(l.classid = ${TAKES_PART}) AS part, coalesce(array_agg(l.objid::int8::int4) FILTER (WHERE l.classid = ${SHARE}), '{}') AS shares
    FROM pg_lock_status() l JOIN pg_stat_get_activity(NULL) a USING (pid)
    WHERE l.locktype = 'advisory' AND l.granted AND l.objsubid = 2 AND l.classid IN (${SHARE}, ${TAKES_PART}) AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND a.application_name LIKE '${NAME}%' GROUP BY 1`,
};

export async function look(client: PoolClient): Promise<Look> {
  const { rows } = await client.query<{ who: string; part: boolean; shares: number[] }>(LOOK);
  const seen: Look = { holders: new Array(SHARES).fill(undefined), parts: new Map(), there: new Set() };
  for (const { who, part, shares } of rows) {
    const copy = who.slice(NAME.length);
    seen.there.add(copy);
    for (const n of shares) seen.holders[n] = copy;
    if (part) seen.parts.set(copy, shares.length);
  }
  return seen;
}

export const comeIn = (client: PoolClient, me: string) => client.query(`SET application_name = '${NAME}${me}'; SELECT pg_advisory_lock_shared(${TAKES_PART}, 0)`);
/** Takes no more shares, and keeps those it has. */
export const takeNoMore = (client: PoolClient) => client.query(`SELECT pg_advisory_unlock_shared(${TAKES_PART}, 0)`);
/** Those of them that nobody else has. */
export const lock = async (client: PoolClient, shares: number[]) => (await client.query<{ n: number }>(`SELECT n FROM unnest($1::int4[]) AS n WHERE pg_try_advisory_lock(${SHARE}, n)`, [shares])).rows.map(({ n }) => n);
export const unlock = (client: PoolClient, shares: number[]) => client.query(`SELECT pg_advisory_unlock(${SHARE}, n) FROM unnest($1::int4[]) AS n`, [shares]);
