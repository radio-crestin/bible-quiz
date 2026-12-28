import { MAX_TEAMS, MEMBERS, type Team } from "../shared/teams";
import type { Player } from "./game";

/** How many a game may be played in; 0: everyone for themselves. */
export const isTeams = (n: unknown): n is number => n === 0 || (Number.isInteger(n) && Number(n) >= 2 && Number(n) <= MAX_TEAMS);

/** Everyone into a team by chance, as evenly as they go. */
export function deal(players: Iterable<Player>, teams: number) {
  const all = [...players];
  if (!teams) return all.forEach((p) => (p.team = undefined));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  // Which team gets one more is by chance too.
  const first = Math.floor(Math.random() * teams);
  all.forEach((p, i) => (p.team = (first + i) % teams));
}

/** The team for someone new: the smallest. Of those alike, the one that somebody left last (`free`, which loses that place), so that going out and in again changes no team; or else by chance. `byHand`: the host set the teams, even or not, so a place that somebody left there is filled first. */
export function placeFor(players: Iterable<Player>, teams: number, free: number[] = [], byHand = false): number {
  const sizes = Array.from({ length: teams }, () => 0);
  for (const p of players) sizes[p.team!]!++;
  const least = sizes.flatMap((size, n) => (size === Math.min(...sizes) ? [n] : []));
  const left = free.findLastIndex((n) => byHand || least.includes(n));
  if (left >= 0) return free.splice(left, 1)[0]!;
  return least[Math.floor(Math.random() * least.length)]!;
}

/** Each team's points: its players' together, and in `left` what those who went away had won for it. The best first; with the same points, the same place. `order`: the players, the best first. */
export function standings(order: Player[], teams: number, left: number[] = [], members = false): Team[] {
  const all = Array.from({ length: teams }, (_, n) => {
    const of = order.filter((p) => p.team === n);
    const gained = of.reduce((sum, p) => sum + (p.result?.points ?? 0), 0);
    const score = of.reduce((sum, p) => sum + p.score, left[n] ?? 0);
    return { n, size: of.length, score, gained, members: members ? of.slice(0, MEMBERS).map(({ id, name, score }) => ({ id, name, score })) : undefined };
  });
  const place = (points: number, of: (team: (typeof all)[number]) => number) => 1 + all.filter((team) => of(team) > points).length;
  const was = (team: (typeof all)[number]) => team.score - team.gained;
  return all.map((team) => ({ ...team, rank: place(team.score, (x) => x.score), before: place(was(team), was) })).sort((a, b) => a.rank - b.rank || a.n - b.n);
}
