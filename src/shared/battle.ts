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
/** At most so many sides fight for a map: a team each, or a player each while there are no more. */
export const MOST_SIDES = 4;
export const TOWERS = 3;
/** What a region is worth to whoever has it: by how it was won. A base is worth the most, and its conqueror keeps that. */
export const WORTH = { base: 1000, claim: 200, share: 300, war: 400 } as const;
/** For a side that kept what another one attacked, as it knew more; and at the end for the first and the second of those with as many points, by one more question. */
export const HELD = 100, DECIDED = [100, 50] as const;

/**
 * The course of a battle, as in ConQUIZtador: everybody chooses a `base` on an empty map; each marks a free region and keeps it with a right answer (`claim`);
 * what is left goes to whoever is closest to a number (`share`); then they attack each other (`war`); and if the best have the same points, a last number is to `decide`.
 */
export type Stage = "base" | "claim" | "share" | "war" | "decide";

/** By region: `owners`, the side that has it, or FREE; `bases`, the side whose base stands there, or FREE; and its `worth`. By side: how many `towers` of its base stand. */
export interface Land { owners: number[]; bases: number[]; worth: number[]; towers: number[] }

/** What a question is for. `duel`: an attack; `tie`: both knew it, so a number is to decide; `rebuild`: a side puts up a tower of its own base again. */
export type Why = "claim" | "share" | "duel" | "tie" | "rebuild" | "decide";
/** How a side did at a question. `right`: which part of its people were, from 0 to 1. Where a number was asked: what it `said` (in a team, the one in the middle), how far `off` that was, and after how many `ms`. */
export interface Said { side: number; right: number; said?: string; off?: number; ms?: number; won?: true }
/** A question, for those on the map: which `sides` answer it, and in an attack who attacks (`from`) what of whom (`to`). */
export interface Fight {
  why: Why;
  sides: number[];
  from?: number;
  to?: number;
  region?: number;
  base?: true; // it is their base
  done?: { side: number; at: number }[]; // while it is open, and each side is one person: who has answered, and since when (server time)
  result?: Said[]; // once it closed: the best one first
}

/** What just happened on the map. `of`: whose it was, or who attacked. */
export interface News { what: "base" | "marked" | "won" | "none" | "attack" | "took" | "held" | "tower" | "fell" | "rebuilt" | "war" | "last" | "decided"; side?: number; of?: number; region?: number }
/** What a side did in the whole battle, for its end. */
export interface Deeds { took: number; held: number; towers: number; lost: number }

/** What a page is told of a battle. */
export interface BattleView {
  country: Country;
  alone?: true; // each side is one person, or a robot, and has their name
  robots?: number[]; // the sides that are robots
  stage?: Stage; // from the start
  land?: Land;
  /** Who chooses or attacks when: by round, the sides in the order of their turns (none for a round whose order goes by the points, before it comes), and where it is now. */
  turns?: { all: number[][]; round: number; turn: number };
  marks?: Record<number, number>; // by side: the free region that it would like
  out?: number[]; // the sides whose base fell
  pick?: {
    side: number; // who chooses a region now
    from?: number[]; // to its own players: which ones they may
    mine?: number; // and what this one chose
    since: number;
    until: number; // server time
  };
  fight?: Fight;
  news?: News[];
  revenge?: { side: number; region: number }; // to a player who chooses whom to attack: who took something of theirs last, and has it still
  deeds?: Deeds[]; // at the end, by side
}

export const sizeOf = (owners: readonly number[], side: number) => owners.filter((owner) => owner === side).length;
/** What a side's land is worth. */
export const worthOf = ({ owners, worth }: Land, side: number) => owners.reduce((sum, owner, r) => (owner === side ? sum + worth[r]! : sum), 0);
