export const MAX_TEAMS = 4;
/** How many of a team are named beside it, the best first; the rest are counted. */
export const MEMBERS = 12;

/** A team as everyone sees it: `n`, from 0, is its colour and its name. */
export interface Team {
  n: number;
  size: number;
  score: number;
  rank: number; // teams with the same points share a place
  gained: number; // since the leaderboard was last shown
  before: number; // the place then
  members?: { id: string; name: string; score: number }[]; // before the start, with the leaderboard, and at the end
}
