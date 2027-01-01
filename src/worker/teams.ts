import { LIMIT, MAX_TEAMS, MEMBERS, OWN_FROM, type OwnTeam, type Team, averageOf } from "../shared/teams";
import { sameName, small } from "../shared/names";
import type { Player } from "./game";

/** The teams of a game, as they are kept. A player's own team is with the player. */
export interface TeamsState {
  left: Record<number, number>; // by team: the points of players who are not in the game any more
  leavers?: Record<number, string[]>; // and the names of those who won any: they still count in the average, and once if they come back
  seen?: Record<number, number>; // by team: its score when the leaderboard was last shown
  free: number[]; // the teams of those who went away, the last one at the end
  dealt?: {
    count: number;
    byHand: boolean; // the host moved somebody since they were dealt
  };
  own?: {
    limit: number; // the most players in one
    made: { n: number; key: string; name?: string }[]; // `name`: one of the host's
    begun: boolean; // the game is on: the teams stay as they are, also one that everybody went away from
    next: number; // the number of the next one: none is used twice, so that an old invitation never leads to strangers
  };
}

const pick = <T>(some: T[]): T => some[Math.floor(Math.random() * some.length)]!;
function shuffled<T>(some: Iterable<T>): T[] {
  const all = [...some];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all;
}

/** Who plays with whom. Either the host has everyone dealt into a few teams, or the players make their own, as many as they like, with a limit on the players in each. */
export class Teams {
  constructor(readonly state: TeamsState, private readonly players: ReadonlyMap<string, Player>, private readonly newKey: () => string, private readonly written: readonly string[] = []) {}

  /** Everyone into one of a few teams by chance, as evenly as they go. */
  static dealt(count: unknown): TeamsState | null {
    return Number.isInteger(count) && Number(count) >= 2 && Number(count) <= MAX_TEAMS ? { left: {}, free: [], dealt: { count: Number(count), byHand: false } } : null;
  }

  static own(limit: unknown): TeamsState | null {
    return isLimit(limit) ? { left: {}, free: [], own: { limit, made: [], begun: false, next: OWN_FROM } } : null;
  }

  deal() {
    const { count } = this.state.dealt!;
    // Which team gets one more is by chance too.
    const first = Math.floor(Math.random() * count);
    shuffled(this.players.values()).forEach((p, i) => (p.team = (first + i) % count));
  }

  /** What the host called them, by their numbers. */
  get names(): Record<number, string> {
    const { dealt, own } = this.state;
    const teams = dealt ? this.all.map((n) => ({ n, name: this.written[n] })) : own!.made;
    return Object.fromEntries(teams.flatMap(({ n, name }) => (name ? [[n, name]] : [])));
  }

  /** The host wrote other names: the teams that players made already have them too, in the order they were made. */
  rename() {
    const names = this.written.filter(Boolean);
    this.state.own?.made.forEach((team, i) => (team.name = names[i]));
  }

  /** The numbers of the teams there are. */
  get all(): number[] {
    const { dealt, own } = this.state;
    return dealt ? Array.from({ length: dealt.count }, (_, n) => n) : own!.made.map(({ n }) => n);
  }

  private get sizes(): Map<number, number> {
    const sizes = new Map(this.all.map((n) => [n, 0]));
    for (const p of this.players.values()) if (p.team !== undefined) sizes.set(p.team, sizes.get(p.team)! + 1);
    return sizes;
  }

  hasRoom(n: number): boolean {
    const size = this.sizes.get(n);
    return size !== undefined && (!this.state.own || size < this.state.own.limit);
  }

  /** A team for someone who has none and will not choose one: the smallest that has room. */
  place(p: Player) {
    const { dealt, leavers = {} } = this.state;
    const theirs = this.all.find((n) => leavers[n]?.some((name) => sameName(name, p.name)) && this.hasRoom(n));
    if (theirs !== undefined) { // back where they won something
      const at = this.state.free.lastIndexOf(theirs);
      if (at >= 0) this.state.free.splice(at, 1);
      return void (p.team = theirs);
    }
    const sizes = [...this.sizes].filter(([n]) => this.hasRoom(n));
    const least = Math.min(...sizes.map(([, size]) => size));
    const smallest = sizes.flatMap(([n, size]) => (size === least ? [n] : []));
    if (!smallest.length) return void this.make(p);
    // Of those alike, the one that somebody left last, so that going out and in again changes no team. Where people set them, even or not, a place left there is filled first.
    const asSet = !dealt || dealt.byHand;
    const left = this.state.free.findLastIndex((n) => (asSet ? this.hasRoom(n) : smallest.includes(n)));
    p.team = left >= 0 ? this.state.free.splice(left, 1)[0]! : pick(smallest);
  }

  /** The host puts someone in another team, with the points they have. null: in a new one, where players make them. */
  move(p: Player, to: number | null): boolean {
    if (to === null) {
      if (!this.state.own) return false;
      this.make(p);
    } else {
      if (p.team !== to && !this.hasRoom(to)) return false;
      p.team = to;
    }
    this.state.free = [];
    if (this.state.dealt) this.state.dealt.byHand = true;
    this.tidy();
    return true;
  }

  /** Someone went out of the game. What they won for the team stays with it. */
  gone(p: Player) {
    if (p.team === undefined) return;
    if (p.score) {
      this.state.left[p.team] = (this.state.left[p.team] ?? 0) + p.score;
      const names = ((this.state.leavers ??= {})[p.team] ??= []);
      if (!names.some((name) => sameName(name, p.name))) names.push(p.name);
    }
    this.state.free.push(p.team);
    this.tidy();
  }

  // Made by the players, before the start.

  setLimit(limit: number): boolean {
    if (!this.state.own || !isLimit(limit) || Math.max(0, ...this.sizes.values()) > limit) return false;
    this.state.own.limit = limit;
    this.tidy();
    return true;
  }

  /** A new team, with this player in it. */
  make(p: Player) {
    const own = this.state.own!;
    own.made.push({ n: own.next, key: this.newKey(), name: this.written.find((name) => name && !own.made.some((team) => team.name === name)) });
    p.team = own.next++;
    p.asks = p.unmet = undefined;
  }

  create(p: Player): boolean {
    if (!this.state.own || p.team !== undefined) return false;
    this.make(p);
    return true;
  }

  /** Asks to be let into a team; null: not any more. */
  ask(p: Player, n: number | null): boolean {
    if (!this.state.own || p.team !== undefined || (n !== null && !this.hasRoom(n))) return false;
    p.asks = n ?? undefined;
    p.unmet = undefined;
    return true;
  }

  /** Someone in a team answers whoever asked to be let in. */
  answer(by: Player, asker: Player | undefined, yes: boolean): boolean {
    if (!this.state.own || !asker || by.team === undefined || asker.asks !== by.team || asker.team !== undefined) return false;
    if (yes && this.hasRoom(by.team)) asker.team = by.team;
    else asker.unmet = { n: by.team, why: yes ? "full" : "no" };
    asker.asks = undefined;
    this.tidy();
    return true;
  }

  /** By an invitation: in at once, also from another team. */
  enter(p: Player, key: string): boolean {
    const team = this.state.own?.made.find((one) => one.key === key);
    if (!team) return false;
    if (p.team === team.n) return true;
    if (!this.hasRoom(team.n)) return false;
    p.team = team.n;
    this.tidy();
    return true;
  }

  quit(p: Player): boolean {
    if (!this.state.own || p.team === undefined) return false;
    p.team = undefined;
    this.tidy();
    return true;
  }

  /** The game starts. Those left without a team play together, in as few and as even teams as fit; one alone joins the smallest that has room. */
  settle() {
    const own = this.state.own;
    if (!own) return;
    this.state.free = []; // who went away before now had all the time to choose again
    const alone = shuffled([...this.players.values()].filter((p) => p.team === undefined));
    if (alone.length === 1) this.place(alone[0]!);
    else {
      const first = own.next, teams = Math.ceil(alone.length / own.limit);
      alone.forEach((p, i) => (i < teams ? this.make(p) : (p.team = first + (i % teams))));
    }
    this.tidy();
    own.begun = true;
  }

  /** A new game with the same people: nobody has points, and a team that nobody is in is gone. */
  again() {
    Object.assign(this.state, { left: {}, leavers: {}, seen: {}, free: [] });
    if (this.state.own) this.state.own.begun = false;
    this.tidy();
  }

  /** What somebody in a team that players made is told of it. */
  ownOf(p: Player): OwnTeam | undefined {
    const team = this.state.own?.made.find(({ n }) => n === p.team);
    return team && { key: team.key, asking: [...this.players.values()].filter((other) => other.asks === team.n).map(({ id, name }) => ({ id, name })) };
  }

  /** Teams made by players go when nobody is in them any more and nothing was won there; and nobody asks for a place where there is none. */
  private tidy() {
    const { own, left } = this.state;
    if (!own) return;
    const { sizes } = this;
    if (!own.begun) own.made = own.made.filter(({ n }) => sizes.get(n) || left[n]);
    for (const p of this.players.values()) {
      if (p.team !== undefined) p.asks = p.unmet = undefined;
      else if (p.asks !== undefined && !this.hasRoom(p.asks)) {
        p.unmet = { n: p.asks, why: "full" };
        p.asks = undefined;
      }
    }
  }

  /** The leaderboard was just seen: the next one tells what changed since. */
  remember() {
    this.state.seen = Object.fromEntries(this.standings([...this.players.values()], false).map(({ n, score }) => [n, score]));
  }

  /**
   * Every team and its score: what its players have won on average, with those who went away and had won something. Whoever came too
   * late for any question counts from their first one. The best first; with the same score, the same place. `order`: the players, the best first.
   */
  standings(order: readonly Player[], members: boolean): Team[] {
    const { left, leavers, seen } = this.state;
    const went = new Map(this.all.map((n) => [n, new Set(leavers?.[n]?.map(small))]));
    const counted = new Map(this.all.map((n) => [n, went.get(n)!.size]));
    const teams = new Map(this.all.map((n) => [n, { n, size: 0, score: left[n] ?? 0, gained: 0, rank: 1, before: 1, members: members ? [] : undefined } as Team]));
    for (const p of order) {
      const team = p.team === undefined ? undefined : teams.get(p.team);
      if (!team) continue;
      team.size++;
      team.score += p.score;
      if ((p.result || p.score) && !went.get(team.n)!.has(small(p.name))) counted.set(team.n, counted.get(team.n)! + 1);
      if (team.members && !p.hidden && team.members.length < MEMBERS) team.members.push({ id: p.id, name: p.name, score: p.score });
    }
    const all = [...teams.values()];
    for (const team of all) {
      team.score = averageOf(team.score, counted.get(team.n)!);
      team.gained = team.score - (seen?.[team.n] ?? 0);
    }
    const place = (points: (team: Team) => number, set: (team: Team, place: number) => void) => {
      all.sort((a, b) => points(b) - points(a) || a.n - b.n);
      let at = 1;
      all.forEach((team, i) => set(team, (at = i && points(all[i - 1]!) === points(team) ? at : i + 1)));
    };
    place((team) => team.score - team.gained, (team, at) => (team.before = at));
    place((team) => team.score, (team, at) => (team.rank = at));
    return all;
  }
}

const isLimit = (n: unknown): n is number => Number.isInteger(n) && Number(n) >= LIMIT.least && Number(n) <= LIMIT.most;
