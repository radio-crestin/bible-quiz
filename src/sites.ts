import { createHmac } from "node:crypto";
import { z } from "zod";
import type { Database } from "./host/db";
import type { SETTINGS } from "./settings";

/** What another domain may say about itself; the rest is as at the main one. */
const own = z.strictObject({ MAIL_FROM: z.email(), CONTACT: z.email(), CONTROLLER: z.string().min(1) } satisfies Partial<Record<keyof typeof SETTINGS, unknown>>).partial();
/** As a browser says it in Host. PostgreSQL would cut a longer name short, and two domains could then share one part of the database. */
const host = z.string().max(63).regex(/^(?=[^:]*\.)[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/, "an address without https:// or capitals");

export interface Site { host: string; settings: z.output<typeof own> }

/**
 * The other domains, from SITES in src/settings.ts: {"quiz.example.org": {"MAIL_FROM": "quiz@example.org"}, "quiz.example.net": {}}.
 * Each is a site of its own, with its own people, quizzes, games and owners, in a part of the database named after it. `main`: the addresses of the main one.
 */
export function sitesIn(said: string, main: readonly string[]): Site[] {
  if (!said.trim()) return [];
  const sites = Object.entries(z.record(host, own).parse(JSON.parse(said))).map(([host, settings]) => ({ host, settings }));
  const twice = sites.find(({ host }) => main.includes(host));
  if (twice) throw new Error(`${twice.host} is in SITES, and is an address of the main site too: it can be only one of them`);
  return sites;
}

/** What signs a site's cookies and links. Each has another one, so that nothing signed at one domain is good at another. */
export const secretOf = ({ SITE, BETTER_AUTH_SECRET }: Pick<Env, "SITE" | "BETTER_AUTH_SECRET">) => (SITE ? createHmac("sha256", BETTER_AUTH_SECRET).update(`site ${SITE}`).digest("base64url") : BETTER_AUTH_SECRET);

/** Its part of the database, empty the first time. `db`: any connection to that database. */
export const makeRoomFor = (db: Database, { host }: Site) => db.pool.query(`CREATE SCHEMA IF NOT EXISTS "${host}"`);
