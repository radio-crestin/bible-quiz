import { type BattleView, type Country, DECIDED, type Deeds, FREE, type Fight, HELD, type Land, MOST_SIDES, type News, type Said, type Stage, WORTH, worthOf } from "../shared/battle";
import { NARROW, NEAR } from "../shared/near";
import type { Team } from "../shared/teams";
import type { Player } from "./game";
import { attackFor, baseFor, conquer, emptyLand, fill, forAttack, forBase, forFree, freeFor, settleAt, take, turnsFor } from "./land";

export const PICK_MS = 10_000; // how long a side has to choose a region
const ROBOT_MS = [1100, 2400] as const; // and a robot, or a side that nobody is in now
/** How long what just happened on the map stays, for all to see. */
export const NEWS_MS = { start: 3200, base: 1500, marked: 800, won: 2500, none: 2200, attack: 2400, took: 2900, held: 2500, tower: 2400, fell: 4800, rebuilt: 2200, war: 3200, last: 3200, decided: 2600 } as const;
const CLAIMS = 6; // rounds in which free land is won by right answers; then the rest is shared out
const ROUNDS = (sides: number) => (sides > 3 ? 4 : 6); // of the war
/** A battle that lasts longer than this, as where somebody paused it for long, is in its last round with the next one. */
const LONG_MS = 30 * 60_000;
const MANY = 4; // regions left: then the closest to a number takes two, and the second one
const QUIET = 2; // questions in a row that nobody answered, and what is left of the land is dealt out

/** A battle for a map, as it is kept. Its sides are the game's teams, by their numbers. */
export interface BattleState {
  country: Country;
  heads?: string[]; // each side is one person or a robot: whose it is
  dealt?: boolean; // the game made the teams by itself, and they go when it ends
  began?: number;
  land?: Land; // from the start, as all that follows
  stage?: Stage;
  order?: number[]; // the sides, in the order in which they chose their bases
  turns?: number[][];
  round?: number;
  turn?: number;
  marks?: Record<number, number>;
  queue?: number[]; // who may still take a region for the number that was asked
  quiet?: number;
  pick?: { side: number; from: number[]; since: number; until: number; votes: Record<string, number> };
  fight?: Fight; // the question that comes, is on or has just closed
  asked?: boolean; // and it was asked already
  tries?: number; // while there is none to ask yet: how often it was looked for
  news?: News[];
  gains?: number[]; // what the news brought each side, or cost it
  bonus?: number[]; // by side, as the four below: for what it kept, and at the very end
  out?: number[]; // the sides whose base fell, the first one first
  foes?: Record<number, { side: number; region: number }>; // who took a region of theirs last
  deeds?: Deeds[];
  plans?: Record<string, number>; // after how many ms each robot answers the question that is on, by its id
  over?: true; // it was fought to its end
}

/** Into how many teams people are dealt who chose no number themselves: a few people each for themselves, then teams of three or more. */
export const sidesFor = (people: number) => (people <= MOST_SIDES ? people : people < 6 ? 2 : people < 40 ? 3 : MOST_SIDES);

/** A side that is one person is called as they are; online, where they hide their name, only by its colour. */
export const shownName = ({ name, hidden }: Player) => (hidden ? "" : name);

const shuffled = (some: number[]) => some.map((one) => [Math.random(), one] as const).sort(([a], [b]) => a - b).map(([, one]) => one);
const middle = <T>(some: T[]): T | undefined => some[Math.floor((some.length - 1) / 2)];
/** The best first: who knew it, or came closest, and of those alike who was faster. Whoever said nothing is in no place. */
const placed = (said: readonly Said[]) => said.filter((one) => one.ms !== undefined).sort((a, b) => (a.off ?? 0) - (b.off ?? 0) || b.right - a.right || a.ms! - b.ms!);
const knew = (one?: Said) => (one?.right ?? 0) >= 0.5;

/** What comes after this moment: another one on the map, a question for `fight`, or nothing, as it is over. */
export type Step = "map" | "ask" | "over";

/** What happens on the map, once there are sides. It knows no phases and no questions: the game says when, and how they answered. */
export class Battle {
  constructor(readonly state: BattleState, private readonly players: ReadonlyMap<string, Player>) {}

  private get near(): number[][] {
    return NEAR[this.state.country];
  }
  private get land(): Land {
    return this.state.land!;
  }
  /** The sides that have a base. */
  private get standing(): number[] {
    return this.state.order!.filter((side) => !this.state.out!.includes(side));
  }
  private points(side: number): number {
    return worthOf(this.land, side) + this.state.bonus![side]!;
  }
  private get ahead(): number | undefined {
    const all = this.standing.toSorted((a, b) => this.points(b) - this.points(a));
    return all.length > 1 && this.points(all[0]!) > this.points(all[1]!) ? all[0] : undefined;
  }

  begin(sides: number, now: number) {
    const order = shuffled(Array.from({ length: sides }, (_, side) => side)), none = () => Array.from({ length: sides }, () => 0);
    Object.assign(this.state, {
      began: now, land: emptyLand(this.near, sides), stage: "base", order, turns: [order], round: 0, turn: 0, marks: {}, queue: [], quiet: 0, pick: undefined, fight: undefined, asked: false, news: [], gains: none(),
      bonus: none(), out: [], foes: {}, deeds: none().map((): Deeds => ({ took: 0, held: 0, towers: 0, lost: 0 })), plans: undefined, over: undefined,
    });
  }

  /** What is told on the map is over, and nobody chooses: what comes now. */
  next(now: number): Step {
    const s = this.state;
    s.news = [];
    s.gains = s.gains!.map(() => 0);
    if (s.fight && !s.asked) return "ask"; // it was announced, or there was none to ask yet
    s.fight = undefined;
    if (s.stage === "base") {
      if (s.turn! < s.order!.length) return this.offer(s.order![s.turn!]!, forBase(this.near, this.land, s.order!.length - s.turn! - 1, NARROW[s.country]), now);
      this.opens("claim", turnsFor(s.order!, CLAIMS));
    }
    if (s.stage === "claim") {
      const sides = this.standing, side = s.turns![s.round!]?.[s.turn!];
      if (s.turn || (s.round! < CLAIMS && this.free >= sides.length)) return side === undefined ? this.asks({ why: "claim", sides }) : this.offer(side, forFree(this.near, this.land, side, Object.values(s.marks!)), now);
      this.opens("share", []);
    }
    if (s.stage === "share") {
      const side = s.queue!.shift();
      if (this.free && side !== undefined) return this.offer(side, forFree(this.near, this.land, side), now);
      if (s.quiet! >= QUIET) fill(this.near, this.land, this.standing);
      if (this.free) return this.asks({ why: "share", sides: this.standing });
      const rounds = ROUNDS(this.standing.length);
      this.opens("war", [...turnsFor(s.order!, rounds).slice(0, -1), []]); // who comes when in the last one goes by the points that they have then
      return this.tell({ what: "war" });
    }
    return s.stage === "war" ? this.wars(now) : this.ends();
  }

  /** The war: each in their turn attacks somebody, for so many rounds; the last one begins with whoever is ahead, and everything may be attacked. */
  private wars(now: number): Step {
    const s = this.state, rounds = s.turns!.length, last = s.round === rounds - 1;
    if (this.standing.length < 2 || !this.standing.some((side) => this.hasPeople(side))) return this.ends();
    if (last && !s.turns![s.round!]!.length) {
      s.turns![s.round!] = this.standing.toSorted((a, b) => this.points(b) - this.points(a));
      return this.tell({ what: "last" });
    }
    const side = s.turns![s.round!]![s.turn!];
    if (side === undefined) {
      if (last) return this.ends();
      Object.assign(s, { round: now - s.began! > LONG_MS ? rounds - 1 : s.round! + 1, turn: 0 });
      return this.wars(now);
    }
    if (!s.out!.includes(side)) return this.offer(side, forAttack(this.near, this.land, side, last), now);
    s.turn!++;
    return this.wars(now);
  }

  /** Nobody has anything left to do. Where the best have as many points, one more question puts them in order. */
  private ends(): Step {
    const best = Math.max(...this.standing.map((side) => this.points(side))), alike = this.standing.filter((side) => this.points(side) === best);
    if (this.state.stage !== "decide" && alike.length > 1 && alike.some((side) => this.hasPeople(side))) {
      this.state.stage = "decide";
      return this.asks({ why: "decide", sides: alike });
    }
    this.state.over = true;
    return "over";
  }

  private opens(stage: Stage, turns: number[][]) {
    Object.assign(this.state, { stage, turns, round: 0, turn: 0, marks: {} });
  }
  private asks(fight: Fight): Step {
    Object.assign(this.state, { fight, asked: false, plans: undefined });
    return "ask";
  }
  private tell(news: News, gains: Record<number, number> = {}): Step {
    this.state.news!.push(news);
    for (const [side, by] of Object.entries(gains)) this.state.gains![Number(side)]! += by;
    return "map";
  }

  private get free(): number {
    return this.land.owners.filter((owner) => owner === FREE).length;
  }
  private of(side: number): Player[] {
    return [...this.players.values()].filter((p) => p.team === side);
  }
  /** Somebody plays for it, though they may be away for the moment. */
  private hasPeople(side: number): boolean {
    return this.of(side).some((p) => p.robot === undefined && p.gone === undefined);
  }

  private offer(side: number, from: number[], now: number): Step {
    const waits = this.of(side).some((p) => p.robot === undefined && p.gone === undefined && !p.left), [least, most] = ROBOT_MS;
    this.state.pick = { side, from, since: now, until: now + (waits ? PICK_MS : least + Math.random() * (most - least)), votes: {} };
    return "map";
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
    const those = this.of(pick.side).filter((p) => pick.votes[p.id] !== undefined || (p.robot === undefined && isHere(p)));
    return those.length > 0 && those.every((p) => pick.votes[p.id] !== undefined);
  }

  /** What most of them want, or what the game finds best when nobody chose: a base, a mark on free land, a region that was won, or whom to attack. */
  settle() {
    const s = this.state, { side, from, votes } = s.pick!, { land, near } = this;
    const count = (region: number) => Object.values(votes).filter((vote) => vote === region).length, most = Math.max(...from.map(count)), wanted = from.filter((region) => count(region) === most);
    const region = most ? wanted[Math.floor(Math.random() * wanted.length)]! : s.stage === "base" ? baseFor(near, land, from) : s.stage === "war" ? attackFor(land, side, from, this.ahead, s.foes![side]?.side) : freeFor(near, land, side, from);
    s.pick = undefined;
    if (s.stage === "base") {
      settleAt(land, side, region);
      this.tell({ what: "base", side, region }, { [side]: WORTH.base });
    } else if (s.stage === "claim") {
      s.marks![side] = region;
      this.tell({ what: "marked", side, region });
    } else if (s.stage === "share") {
      take(land, side, region, WORTH.share);
      this.tell({ what: "won", side, region }, { [side]: WORTH.share });
    } else {
      const to = land.owners[region]!;
      this.asks(to === side ? { why: "rebuild", sides: [side], from: side, to, region, base: true } : { why: "duel", sides: [side, to], from: side, to, region, ...(land.bases[region] === to && { base: true as const }) });
      this.tell({ what: "attack", side, of: to, region });
    }
    if (s.stage !== "share") s.turn!++;
  }

  /** The question is closed. Shown with its answer: who knew it, or came closest. What it changes on the map comes with `after`. */
  judge(said: Said[]) {
    const fight = this.state.fight!, { why } = fight, best = placed(said);
    const wins = why === "claim" || why === "rebuild" ? said.filter(knew) : why === "duel" ? said.filter((one) => one.right > 0 && one.right > (said.find((other) => other !== one)?.right ?? 0)) : best.slice(0, 1).filter((one) => one.right > 0 || one.off !== undefined);
    for (const one of wins) one.won = true;
    fight.result = [...best, ...said.filter((one) => !best.includes(one))];
  }

  /** Everybody has seen the answer: what it does to the map. */
  after(): Step {
    const s = this.state, fight = s.fight!, { why, from = 0, to = 0, region = 0, result = [] } = fight, won = (side: number) => result.some((one) => one.side === side && one.won);
    Object.assign(s, { news: [], gains: s.gains!.map(() => 0), fight: undefined });
    if (why === "claim") {
      for (const side of fight.sides) {
        if (!won(side)) continue;
        take(this.land, side, s.marks![side]!, WORTH.claim);
        this.tell({ what: "won", side, region: s.marks![side]! }, { [side]: WORTH.claim });
      }
      Object.assign(s, { marks: {}, round: s.round! + 1, turn: 0 });
    } else if (why === "share") {
      const places = result.filter((one) => one.ms !== undefined).map((one) => one.side);
      s.quiet = places.length ? 0 : s.quiet! + 1;
      s.queue = !places.length || !result[0]!.won ? [] : this.free >= MANY ? [places[0]!, places[0]!, ...places.slice(1, 2)] : [places[0]!];
      if (s.queue.length) return "map"; // the closest one chooses at once
    } else if (why === "rebuild") {
      if (won(from)) this.land.towers[from]!++;
      this.tell({ what: won(from) ? "rebuilt" : "none", side: from, region });
    } else if (why === "decide") result.slice(0, DECIDED.length).forEach(({ side }, i) => {
      s.bonus![side]! += DECIDED[i]!;
      this.tell({ what: "decided", side }, { [side]: DECIDED[i]! });
    });
    else if (won(from)) return this.falls(from, to, region);
    else if (why === "duel" && result.every((one) => one.right > 0)) return this.asks({ ...fight, why: "tie", result: undefined, done: undefined }); // both knew it
    else {
      const points = won(to) ? HELD : 0; // where nobody knew it, it is theirs still, and no more
      s.bonus![to]! += points;
      this.deeds(to).held += Number(points > 0);
      this.tell({ what: "held", side: to, of: from, region }, { [to]: points });
    }
    if (!s.news!.length) this.tell({ what: "none" });
    return "map";
  }

  private deeds(side: number): Deeds {
    return this.state.deeds![side]!;
  }

  /** The attack was won: a region changes hands; or a tower of a base falls, and they attack on, until the last one brings them all that the other side had. */
  private falls(side: number, from: number, region: number): Step {
    const s = this.state, { land } = this;
    if (land.bases[region] !== from) {
      const was = land.worth[region]!;
      take(land, side, region, WORTH.war);
      s.foes![from] = { side, region };
      if (s.foes![side]?.region === region) delete s.foes![side]; // it is theirs again
      this.deeds(side).took++;
      this.deeds(from).lost++;
      return this.tell({ what: "took", side, of: from, region }, { [side]: WORTH.war, [from]: -was });
    }
    this.deeds(side).towers++;
    if (--land.towers[from]!) {
      this.asks({ why: "duel", sides: [side, from], from: side, to: from, region, base: true });
      return this.tell({ what: "tower", side, of: from, region });
    }
    const all = worthOf(land, from), many = land.owners.filter((owner) => owner === from).length, lost = this.points(from);
    conquer(land, side, from);
    this.deeds(side).took += many;
    this.deeds(from).lost += many;
    s.bonus![from] = 0;
    s.out!.push(from);
    return this.tell({ what: "fell", side, of: from, region }, { [side]: all, [from]: -lost });
  }

  /** There is no question left to ask, as where the database has not answered for long: whoever is ahead now has won. */
  stop() {
    Object.assign(this.state, { fight: undefined, stage: "decide" });
  }

  /** Whoever comes later takes a robot's place, or fills a side that nobody is in any more. True: they have a side. */
  letIn(player: Player, remove: (robot: Player) => void): boolean {
    const robot = [...this.players.values()].find((p) => p.robot !== undefined && !this.state.out?.includes(p.team!));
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
    const { pick, news, stage, turn } = this.state, [first] = news!;
    return pick ? 0 : first ? NEWS_MS[first.what] : stage === "base" && !turn ? NEWS_MS.start : NEWS_MS.marked;
  }

  /** The clock stood still for so long. */
  shift(by: number) {
    const { pick } = this.state;
    if (pick) Object.assign(pick, { since: pick.since + by, until: pick.until + by });
  }

  /** Whether this player's side answers the question that is on. */
  answers(player: Player): boolean {
    return player.team !== undefined && this.state.fight!.sides.includes(player.team);
  }

  /** `me`: the player who is told, if any; `over`: the game has ended. `done`: who has answered what is on. */
  view(over: boolean, me?: Player, done?: Fight["done"]): BattleView {
    const { country, heads, land, stage, turns, round, turn, marks, pick, fight, news, out, foes, deeds } = this.state;
    if (!land) return { country };
    const robots = heads ? [...this.players.values()].flatMap(({ robot, team }) => (robot !== undefined && team !== undefined ? [team] : [])) : [];
    const own = pick !== undefined && me?.team === pick.side, foe = own && stage === "war" ? foes![pick.side] : undefined;
    return {
      country, ...(heads && { alone: true }), ...(robots.length > 0 && { robots }), stage, land, ...(out!.length > 0 && { out }),
      ...(over ? { deeds } : {
        turns: { all: turns!, round: round!, turn: turn! }, ...(Object.keys(marks!).length > 0 && { marks }), ...(news!.length > 0 && { news }),
        ...(pick && { pick: { side: pick.side, since: pick.since, until: pick.until, ...(own && { from: pick.from, mine: pick.votes[me!.id] }) } }),
        ...(fight && { fight: done ? { ...fight, done } : fight }),
        ...(foe && pick!.from.includes(foe.region) && land.owners[foe.region] === foe.side && { revenge: foe }),
      }),
    };
  }

  /** The sides, the one with the most points first; whoever lost its base comes after all the others, and who lost it first last. */
  standings(teams: readonly Team[]): Team[] {
    const { out, gains } = this.state, fell = (side: number) => out!.indexOf(side) + 1 || Infinity;
    const all = teams.map((team) => ({ ...team, score: this.points(team.n), gained: gains![team.n]! })).sort((a, b) => fell(b.n) - fell(a.n) || b.score - a.score || a.n - b.n);
    let at = 1;
    return all.map((team, i) => {
      if (i && (all[i - 1]!.score !== team.score || fell(all[i - 1]!.n) !== fell(team.n))) at = i + 1;
      return { ...team, rank: at, before: at };
    });
  }
  /** What this side has now. */
  scoreOf = (side: number) => (this.state.land ? this.points(side) : 0);

  /** Each for themselves, the sides are called as their people: and how many came to them later. */
  get names(): Record<number, string> {
    const { heads = [] } = this.state;
    const sizes = heads.map((_, side) => this.of(side).length);
    return Object.fromEntries(heads.flatMap((name, side) => (name ? [[side, sizes[side]! > 1 ? `${name} +${sizes[side]! - 1}` : name]] : [])));
  }
}

/** How a side did, from its people's answers. `here`: how many of it could answer. A team's number is the one in the middle of theirs, so that nobody spoils it by a joke. */
export function saidBy(side: number, answers: readonly { right: boolean; number?: number; said?: string; ms: number }[], here: number, number?: number): Said {
  const quick = (some: readonly { ms: number }[]) => middle(some.map(({ ms }) => ms).sort((a, b) => a - b));
  if (number === undefined) { const good = answers.filter((one) => one.right); return { side, right: good.length / Math.max(1, here, answers.length), ms: quick(good) ?? quick(answers) }; }
  const one = middle(answers.toSorted((a, b) => a.number! - b.number! || a.ms - b.ms));
  return one ? { side, right: Number(one.number === number), said: one.said, off: Math.abs(one.number! - number), ms: one.ms } : { side, right: 0 };
}
