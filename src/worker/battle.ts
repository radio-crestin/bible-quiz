import { type BattleView, type Country, type Land, MOST_SIDES, type Taken, sizeOf } from "../shared/battle";
import { NEAR } from "../shared/near";
import type { Team } from "../shared/teams";
import type { Player } from "./game";
import { dealLand, pickFor, take, within } from "./land";

export const INTRO_MS = 5500; // the whole map before the first question: who starts where
export const PICK_MS = 6000; // how long the winners have to choose a region
export const ROBOT_MS = 1600; // and a robot
export const TOOK_MS = 2800; // what was won, for all to see
export const SECRET_MS = 3600; // or that it stays a secret until the end
export const NOBODY_MS = 2400; // nobody was right
const LAST = 2; // regions for the last question, so that it can still turn the game

/** A battle for a map, as it is kept. Its sides are the game's teams, by their numbers. */
export interface BattleState {
  country: Country;
  heads?: string[]; // each side is one person or a robot: whose it is
  dealt?: boolean; // the game made the teams by itself, and they go when it ends
  land?: Land; // from the start
  won?: number; // the side that was the best at the question that is over
  pick?: { side: number; from: number[]; left: number; since: number; until: number; votes: Record<string, number> };
  took?: Taken[]; // for the question that is over
  secret?: Taken[]; // and what the last one brought, which is told at the end
}

/** Into how many teams people are dealt who chose no number themselves: a few people each for themselves, then teams of three or more. */
export const sidesFor = (people: number) => (people <= MOST_SIDES ? people : people < 6 ? 2 : people < 40 ? 3 : MOST_SIDES);

/** A side that is one person is called as they are; online, where they hide their name, only by its colour. */
export const shownName = ({ name, hidden }: Player) => (hidden ? "" : name);

/** What happens on the map, once there are sides. It knows no phases: the game says when. */
export class Battle {
  constructor(readonly state: BattleState, private readonly players: ReadonlyMap<string, Player>) {}

  private get near(): number[][] {
    return NEAR[this.state.country];
  }

  begin(sides: number, questions: number) {
    Object.assign(this.state, { land: dealLand(this.near, sides, questions), took: undefined, secret: undefined, won: undefined, pick: undefined });
  }

  /** The side whose players did best on average, by the part that each got of the question's points: of those who were here. The same: the one with less land, and then by chance. */
  judge(parts: ReadonlyMap<number, number[]>) {
    const averages = [...parts].map(([side, some]) => ({ side, part: some.reduce((sum, part) => sum + part, 0) / some.length })), most = Math.max(0, ...averages.map(({ part }) => part));
    const size = (side: number) => sizeOf(this.state.land!.owners, side), best = averages.filter(({ part }) => part > 0 && part === most).map(({ side }) => side);
    const smallest = best.filter((side) => size(side) === Math.min(...best.map(size)));
    this.state.won = smallest[Math.floor(Math.random() * smallest.length)];
  }

  /** The question is over: the best side takes a region, or after the last question two, which nobody else is told. */
  reward(last: boolean, now: number) {
    const { won } = this.state;
    Object.assign(this.state, { won: undefined, took: [], secret: last && won !== undefined ? [] : undefined });
    if (won !== undefined) this.offer(won, last ? LAST : 1, now);
  }

  private offer(side: number, left: number, now: number) {
    const from = within(this.near, this.state.land!, side);
    this.state.pick = from.length ? { side, from, left, since: now, until: now + (this.isRobots(side) ? ROBOT_MS : PICK_MS), votes: {} } : undefined;
  }

  private isRobots(side: number) {
    return [...this.players.values()].filter((p) => p.team === side).every((p) => p.robot !== undefined);
  }

  vote(player: Player, region: number, now: number, grace: number): boolean {
    const { pick } = this.state;
    if (!pick || player.team !== pick.side || !pick.from.includes(region) || pick.votes[player.id] === region || now > pick.until + grace) return false;
    pick.votes[player.id] = region;
    return true;
  }

  /** Whether everybody who may choose now has done it. */
  chosen(isHere: (p: Player) => boolean): boolean {
    const { pick } = this.state;
    if (!pick) return false;
    const those = [...this.players.values()].filter((p) => p.team === pick.side && (pick.votes[p.id] !== undefined || (p.robot === undefined && isHere(p))));
    return those.length > 0 && those.every((p) => pick.votes[p.id] !== undefined);
  }

  /** What most of them want is taken, or what the game finds best when nobody chose. */
  settle(now: number) {
    const { pick, land, took, secret } = this.state, { side, from, left, votes } = pick!;
    const count = (region: number) => Object.values(votes).filter((vote) => vote === region).length, most = Math.max(...from.map(count));
    const wanted = most ? from.filter((region) => count(region) === most) : [pickFor(this.near, land!, side, from)];
    const taken = take(land!, side, wanted[Math.floor(Math.random() * wanted.length)]!);
    took!.push(taken);
    secret?.push(taken);
    this.state.pick = undefined;
    if (left > 1) this.offer(side, left - 1, now);
  }

  /** Whoever comes later takes a robot's place, or fills a side that nobody is in any more. True: they have a side. */
  letIn(player: Player, remove: (robot: Player) => void): boolean {
    const robot = [...this.players.values()].find((p) => p.robot !== undefined);
    if (!robot) return false;
    remove(robot);
    player.team = robot.team;
    this.state.heads![robot.team!] = shownName(player);
    return true;
  }

  /** Whose side it was has left: it is called as somebody who is still in it. */
  gone(player: Player) {
    const { heads } = this.state, { team } = player, other = [...this.players.values()].find((p) => p.team === team);
    if (heads && team !== undefined && heads[team] === shownName(player) && other) heads[team] = shownName(other);
  }

  /** How long what the map shows now stays; 0 while a region is chosen, which has a clock of its own. */
  get stay(): number {
    const { pick, took, secret } = this.state;
    return pick ? 0 : !took ? INTRO_MS : secret ? SECRET_MS : took.length ? TOOK_MS : NOBODY_MS;
  }

  /** The clock stood still for so long. */
  shift(by: number) {
    const { pick } = this.state;
    if (pick) Object.assign(pick, { since: pick.since + by, until: pick.until + by });
  }

  /** Who has which region as this side may know it: what the last question brought is a secret until the end. */
  private owners(over: boolean, side?: number): number[] {
    const { land, secret = [], pick } = this.state, owners = [...land!.owners];
    if (!over && side !== (pick?.side ?? secret[0]?.side)) for (const { region, from } of secret.toReversed()) owners[region] = from;
    return owners;
  }

  /** `me`: the player who is told, if any; `over`: the game has ended. */
  view(over: boolean, me?: Player): BattleView {
    const { country, heads, land, pick, took, secret } = this.state;
    if (!land) return { country };
    const robots = heads ? [...this.players.values()].flatMap(({ robot, team }) => (robot !== undefined && team !== undefined ? [team] : [])) : [];
    const own = pick !== undefined && me?.team === pick.side, knows = over || !secret || own || (me?.team !== undefined && me.team === secret[0]?.side);
    return {
      country, ...(heads && { alone: true }), ...(robots.length > 0 && { robots }), land: { owners: this.owners(over, me?.team), castles: land.castles }, ...(secret && !over && { secret: true }),
      took: over ? secret : knows ? took : [],
      ...(pick && !over && { pick: { left: pick.left, since: pick.since, until: pick.until, ...(knows && { side: pick.side }), ...(own && { from: pick.from, mine: pick.votes[me!.id] }) } }),
    };
  }

  /** The sides, the one with the most regions first; with as many, the one with more points on average. `teams`: with those averages as their scores. */
  standings(teams: readonly Team[], over: boolean, side?: number): Team[] {
    const owners = this.owners(over, side);
    const all = teams.map((team) => ({ ...team, points: team.score, score: sizeOf(owners, team.n), gained: 0 })).sort((a, b) => b.score - a.score || b.points - a.points || a.n - b.n);
    let at = 1;
    return all.map(({ points, ...team }, i) => {
      if (i && (all[i - 1]!.score !== team.score || all[i - 1]!.points !== points)) at = i + 1;
      return { ...team, rank: at, before: at };
    });
  }

  /** Each for themselves, the sides are called as their people: and how many came to them later. */
  get names(): Record<number, string> {
    const { heads = [] } = this.state;
    const sizes = heads.map((_, side) => [...this.players.values()].filter((p) => p.team === side).length);
    return Object.fromEntries(heads.flatMap((name, side) => (name ? [[side, sizes[side]! > 1 ? `${name} +${sizes[side]! - 1}` : name]] : [])));
  }
}

