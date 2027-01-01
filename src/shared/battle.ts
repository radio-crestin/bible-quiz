import type { Lang } from "./text";

/** The countries whose map can be played for, and the world for everybody else: scripts/make/maps.ts draws them. */
export const COUNTRIES = ["RO", "MD", "HU", "BG", "RS", "UA", "PL", "CZ", "SK", "AT", "DE", "CH", "IT", "ES", "PT", "FR", "BE", "NL", "GB", "IE", "SE", "NO", "FI", "GR", "HR", "US", "CA", "AU", "NZ", "BR", "world"] as const;
export type Country = (typeof COUNTRIES)[number];
export const isCountry = (said: unknown): said is Country => COUNTRIES.includes(said as Country);

/**
 * Whose map a battle begins with: the one they `chose` last; in Romanian, Romania, or Moldova for whoever is there; else where Cloudflare `said` they are, or the `region` their browser names. A country without a map: the world.
 */
export function countryFor(chosen: string | null, language: Lang, said: string | null | undefined, region: string | undefined): Country {
  if (isCountry(chosen)) return chosen;
  if (language === "ro") return said === "MD" ? "MD" : "RO";
  const there = said ?? region;
  return isCountry(there) ? there : "world";
}

/** Nobody's yet, among the owners of a map's regions. */
export const FREE = -1;
/** `owners`: by region, the side that has it, or FREE. `castles`: by region too, the side whose first one it is, which nobody can take. */
export interface Land { owners: number[]; castles: number[] }
/** A region that a side won, and whose it was. */
export interface Taken { region: number; side: number; from: number }

export const sizeOf = (owners: readonly number[], side: number) => owners.filter((owner) => owner === side).length;

/** The fewest questions that a map can be played for. */
export const LEAST_QUESTIONS = 10;
/** How many are drawn for a map of so many regions, where nobody chose a quiz: about one for each, in a game that is not too long. */
export const asksFor = (regions: number) => Math.min(20, Math.max(12, regions));

/** At most so many sides fight for a map: a team each, or a player each while there are no more. */
export const MOST_SIDES = 4;

/** What a page is told of a battle. */
export interface BattleView {
  country: Country;
  alone?: true; // each side is one person, or a robot, and has their name
  robots?: number[]; // the sides that are robots
  land?: Land; // from the start
  /** The side that answered best chooses a region. */
  pick?: {
    side?: number; // not told to the others after the last question
    from?: number[]; // to its own players: what they may take
    mine?: number; // and what this one chose
    left: number; // how many regions they may still take, with this one
    since: number;
    until: number; // server time
  };
  took?: Taken[]; // since the last question. At the end: what the last one brought, which nobody was told before
  secret?: true; // the last question's regions are won, and it is told only at the end by whom
}
