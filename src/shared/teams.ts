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

/** Before the start, how many teams a phone is offered to ask, and how many of each are named: the rest are counted. */
export const OFFERED = 40;
export const NAMED = 4;

/** A team as everyone sees it: `n` says its name and its colour. */
export interface Team {
  n: number;
  size: number;
  score: number;
  rank: number; // teams with the same points share a place
  gained: number; // since the leaderboard was last shown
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
