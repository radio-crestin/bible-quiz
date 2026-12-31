import { nameOf, sameName } from "./names";

/** The most teams that a host has the players dealt into. */
export const MAX_TEAMS = 4;
/** How many players a team made by the players may have: the host says, between these. */
export const LIMIT = { least: 2, most: 20, usual: 4 };
/** The teams that players make are numbered from here: they are called by places, and the dealt ones by their colours. */
export const OWN_FROM = 10;
/** How many of a team are named beside it, the best first; the rest are counted. */
export const MEMBERS = 12;
/** How many teams a leaderboard has; a phone has its own team too, wherever it is. */
export const SHOWN = 5;
/** And at the end, when every team is shown with who is in it. In a crowd that made hundreds of them, the others are counted. */
export const AT_END = 16;

/** Before the start, how many teams a phone is offered to ask, and how many of each are named: the rest are counted. */
export const OFFERED = 40;
export const NAMED = 4;

/** How many names for teams a host can write. */
export const MOST_NAMES = 24;
/** What a host wrote for the teams, the first team's first, as it is kept: "" where the team has its ready name, as it has when another one was given the same. null: this is no list of names. */
export function teamNamesOf(typed: unknown): string[] | null {
  if (!Array.isArray(typed) || typed.length > MOST_NAMES) return null;
  const names = typed.map((one) => nameOf(one) ?? "");
  return names.map((name, i) => (names.slice(0, i).some((other) => sameName(other, name)) ? "" : name));
}

/** What players have won on average, as it is shown and compared: whole, but for a quiz whose questions are worth few points. */
export function averageOf(points: number, players: number): number {
  const average = points / Math.max(1, players);
  return average < 100 ? Math.round(average * 10) / 10 : Math.round(average);
}

/** A team as everyone sees it: `n` says its colour and, where the host wrote none, its name. */
export interface Team {
  n: number;
  size: number;
  score: number; // its players' points on average: a bigger team wins nothing by that
  rank: number; // teams with the same points share a place
  gained: number; // since the leaderboard was last shown; less than 0 where the average fell, as when somebody was moved
  before: number; // the place then
  members?: { id: string; name: string; score: number }[]; // before the start, with the leaderboard, and at the end
}

/** Someone asked to be let into a team, and was not: it said no, or has no room any more. */
export interface Unmet { n: number; why: "no" | "full" }

/** What only somebody in a team made by the players is told, before the start. */
export interface OwnTeam {
  key: string; // whoever has it gets in at once: it is in the link they send
  asking: { id: string; name: string }[];
}
