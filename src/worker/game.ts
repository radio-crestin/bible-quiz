import type { Question, Slide } from "../shared/quiz";
import type { Shown } from "../shared/media";
import type { Country, Fight, Why } from "../shared/battle";
import type { Chosen, Paused, Phase, Phone, Places, Ranked, Result, Role, SlideView, Some, Suggestion, View, Way } from "../shared/protocol";
import { WORDY } from "../shared/limits";
import type { Asked, Counted, Note } from "./plays";
import { isOurs } from "../shared/memory";
import type { NewResult } from "./results";
import type { Finished } from "./solo";
import { Battle, type BattleState, type Step, saidBy, shownName, sidesFor } from "./battle";
import { robotAnswer, someRobots } from "./robots";
import { likeRobot, sameName, small } from "../shared/names";
import { isRandom } from "../shared/random";
import { readingMs, secondsFor } from "../shared/reading";
import { BOARD_AFTER_MS, leaderboardsAfter, pointsFor, sameChoice, LEAD_MS } from "../shared/score";
import type { Lang, Text } from "../shared/text";
import { KINDS_OF, canSay, goodness, kindOf, numberIn, numberOf, pointsClose } from "../shared/typed";
import { AT_END, NAMED, OFFERED, SHOWN, type Team, type Unmet, teamNamesOf } from "../shared/teams";
import { Teams, type TeamsState } from "./teams";
import type { Supply } from "./supply";
import { isOwnNumber } from "../shared/numbers";

export { LEAD_MS };
export const READY_MS = 4000; // the question alone, before its options
export const ALONE_READY_MS = 2000; // and when one person plays alone: nobody looks up from another screen
const KEPT_MS = 60_000; // in a full room, how long a place waits for a phone that let go
const AWAY_MS = 10_000; // someone gone for longer than this before a question opens is not waited for
/** A picture is looked at before the answers come. */
const LOOK_MS = 3000;
/** How much longer than a video its place is kept, for a slow line; then the game goes on without whoever has not seen all of it. */
export const WATCH_MORE_MS = 20_000;
const AFTER_VERSE_MS = 3000; // once whoever leads closes a verse that everyone saw: a last look at the answer
const REVEAL_MS = 7000; // the right answer, and the leaderboard: how long each stays in a game that moves by itself
const BOARD_MS = 6000;
/** In a battle: the question alone is shorter, as who fights whom was told on the map already, and so is its answer. Explanations are read up to here, and a number is asked for no longer than this many seconds. */
export const DUEL_READY_MS = 2600, DUEL_REVEAL_MS = 4800;
const DUEL_READ_MS = 9000, NUMBER_S = 22, ROBOTS_READY_MS = 1900, ROBOTS_REVEAL_MS = 3000;
/** A robot knows the exact number so much more seldom than the right answer among some, as a person does: mostly it is only near. */
const ROBOT_KNOWS = 0.3;
/** With nobody but robots to answer, they take no longer than this. */
const ROBOTS_MS = 4500;
const TRIES = 20; // while the next question of a battle has not come yet
/** With fewer left than this, more questions are brought for a battle; and so many of each kind. */
const LOW = { choice: 12, number: 7 }, MORE = { choice: 24, number: 16 };
const READ_MS = 4000; // before and after what there is to read
const AT_MOST_MS = 60_000; // and no reading takes longer than this
/** Alone, the answer stays for its own moment: the right one is marked, then the points come. After a mistake there is more to look at. */
export const ALONE_RIGHT_MS = 4000, ALONE_WRONG_MS = 5000;
// One room counts so many games as fast as they are played, and then one for each of these: each writes to the database, and a game begun and ended in a loop never stops.
const PLAYS_AT_ONCE = 20;
const PLAY_MS = 60_000;
const BACK_MS = 5000; // the longest a phone waits before it tries again: src/client/live.ts
export const GRACE_MS = 350; // an answer sent at the last moment may still be on its way
export const MAX_PLAYERS = 500;
export const MAX_IN: Record<Way, number> = { hall: MAX_PLAYERS, friends: MAX_PLAYERS, online: 50, alone: 1 };
const SUGGESTED = 8; // of what the players would like next, as many as a phone is told
const ON_WALL = 6; // and a big screen
const TO_CHOOSE = 50; // and whoever chooses
const WISHERS = 3; // and by name, for each
export const NAMES = 40; // of the players in a lobby, as many as a phone is told
const PAUSED = 3; // and of those who are away in the middle of a game
export const WAIT_MS = 60_000; // online: from when the first person came to the lobby until its game starts
const LOOKED_MS = 300_000; // whoever only looked away keeps their place in it, for longer than it lasts with somebody there
export const AGAIN_MS = 20_000; // and of a rematch
export const SOON_MS = 5000; // the lobby's last moments, when robots come or nobody else fits

/** What a game takes from a quiz. */
export interface Played {
  quizId?: string; // whose question it is, when a player reports one
  title: Text;
  bare?: Text; // and without how many questions it has, where the title says that: a battle has no number of them
  slides: Slide[]; // of a battle that is on, only those that were asked
  auto: boolean; // moves on by itself, from Start to the podium
  icons?: boolean; // each option carries its icon
  leaderboardEvery?: number; // see leaderboardsAfter
  ease?: Record<string, number>; // of drawn questions, by their ids: how many get them right, from 0 to 1
  files?: Record<string, Shown>; // the pictures and videos of its slides, by their ids: those that can be shown
  warmUp?: Question[]; // for the phones in the lobby, each at its own pace. The game itself never asks them, and hears no answer
}

export interface State extends Played {
  code: string;
  way: Way;
  phase: Phase;
  index: number;
  opensAt: number;
  closesAt: number;
  since: number;
  shown: number; // the last slide whose right answer everyone saw, -1 for none
  held: boolean; // a game that moves by itself waits, until the host lets it go on, or whoever paused it to read
  heldAt?: number; // since when a host holds it
  unledAt?: number; // among friends, where whoever leads takes each step: since when they are not there, or 0
  lentAt?: number; // and for which of these times the players were told that another one may press
  movesAt: number; // when it moves on by itself, or 0
  frozen?: number; // alone: when its player went away and the clock stopped, or 0
  robotsAt: number; // online: when robots come to whoever is still alone then, or 0. No page is told
  apart?: boolean; // by a link: whoever opened the game said that not everyone is in one room
  roomSaid?: boolean; // and that they said it in the lobby, or a television did
  muted?: boolean; // whether they silenced the players' pages; not said, as the room asks for
  hereToo?: boolean; // they want to hear it on their own page while a big screen sounds: it may be silent itself, or anybody's
  wall?: boolean; // a big screen was open when this answer came
  warmAll?: boolean; // in the lobby: whoever leads sent everybody to the warm-up
  teamNames?: string[]; // what the host wrote for the teams, the first one first; "": its ready name
  reading?: boolean; // a game that moves by itself waits, as whoever leads it shows everyone a verse
  lang?: Lang; // of whoever opened the game: everyone sees it in this one at first
  teams?: TeamsState; // none: everyone for themselves
  counted?: "played" | "ended"; // what the site has counted of this game: see `counts`
  countedTo?: number; // until when the games counted in this room would last, one for each PLAY_MS
  answered?: number; // how many of its questions a person answered
  started?: number; // when its first slide came
  note?: { id: string; began: number }; // the game in the site's history, from when it counts as played until it is over
  left?: boolean; // it ended because everyone went away
  timeUp?: boolean; // or because it had lasted as long as a game may
  hurry?: true; // online: a rematch, whose players are all at their phones
  again?: string[]; // online, at the end: who wants a rematch, by their ids
  battle?: BattleState; // the game is for the regions of a map
  supply?: Supply & { quiz?: Slide[] }; // what it asks next, and the quiz that it began with
  tally?: Record<string, Asked>; // by the site's own questions: how many people were asked and how many were right, until the site has counted it
  rated?: Record<string, [from: number, to: number, place: number]>; // online, at the end: what the game did to the rating of each player, by their ids
  suggested?: Record<string, { title: Text; questions: number }>; // the quizzes that players would like next, by their ids, the first one first
}

export interface Player {
  id: string;
  name: string;
  secret: string; // a hash: lets the same phone back in
  came: number;
  left: number; // when their phone last let go, 0 while it is here
  away?: number; // since when they look at something else, even if their phone still holds on
  gone?: number; // when they said that they leave, until they are back
  score: number;
  streak: number;
  rank: number;
  before: number; // their place when the leaderboard was last shown
  from?: number; // and their points then
  result: Result | null;
  hits: number; // right answers
  misses?: number; // and how many wrong ones in a row there are now
  asked?: number; // out of so many questions, while their phone was here
  plays?: boolean; // and has answered one: a phone that only lies there is not counted
  hidden: boolean; // online: did not agree to be shown to anybody
  account?: string; // online: whose result it is on the leaderboard
  rated?: string; // online: the account whose rating the game moves
  guest?: string; // or, without one, the hash of the browser's key that its points are kept by
  claimed?: string; // the one account that this finished game counts for
  ready?: true; // online: would rather not wait for more people
  wants?: string; // which quiz they would like next, once this game is over
  watches?: true; // came by the link once the game was on: sees it, answers nothing, and plays from the next one on
  calls?: Phone & { lang: Lang }; // the phone that tells them when the game starts: nobody is shown it, and it is forgotten with the lobby
  robot?: number; // the site plays this one, and it is right this often, from 0 to 1; a person has none
  team?: number; // which one, in a game played in teams
  moved?: number; // when the host last put them in another one
  asks?: number; // the team that they ask to be let into
  unmet?: Unmet; // and what came of the last one, if not a place
}

/** `said`: what the player wrote themselves, where the question asks for that; `choice` is then empty. `good`: how good that is (typed.ts), worked out once, as every view of the answer counts all of them. */
export interface Answer { choice: number[]; said?: string; good?: number; ms: number }
/** What is the same for everyone who is shown one moment of a game: worked out for the first of them, and used for all. With hundreds of players, each view would else go through all of them again. */
export interface Once { people?: Player[]; unnamed?: number; top?: Ranked[]; teams?: Team[]; paused?: Paused; suggested?: Suggestion[]; /** And as it is sent, but for `me`. */ sent?: string }

/** One live game: its rules, with no socket, clock or storage of its own. */
export class Game {
  constructor(
    readonly state: State,
    readonly players = new Map<string, Player>(),
    readonly answers = new Map<string, Answer>(),
  ) {
    for (const p of players.values()) if (p.watches) this.watching.add(p.id);
  }

  /** Those among the players who only watch this game, by their ids: counted one by one, as hundreds of phones ask how many play. */
  private readonly watching = new Set<string>();
  /** How many play in this game. */
  get playing(): number {
    return this.players.size - this.watching.size;
  }

  static create(code: string, quiz: Played, now: number, way: Way = "hall", apart = false, country?: Country, hurry = false): Game {
    return new Game({ ...quiz, code, way, apart, battle: country && { country }, ...(hurry && { hurry }), phase: "lobby", index: -1, opensAt: 0, closesAt: 0, since: now, held: false, movesAt: 0, robotsAt: 0, shown: -1 });
  }

  /** How many big screens show this game, as the room says: an extra, which may come and go. */
  screens = 0;

  /** The languages on the screens of this game, as the room says; not known, it counts with both. */
  langs?: readonly Lang[];

  /** Whoever opened the game just hosts it. */
  get led(): boolean {
    return this.state.way === "hall";
  }

  /** The leaderboard has a moment of its own, for the host to speak or on a big screen. Else the phones show it with the answer. Settled when the answer comes: a screen that opens or closes meanwhile takes it from nobody. */
  private get boards(): boolean {
    return this.led || this.waits || this.state.wall === true;
  }

  /** Nothing goes on by itself but the questions, each with its own clock: whoever leads takes the other steps, or whoever plays alone. Online there is nobody to do it, and a battle always moves on by itself. */
  private get steps(): boolean {
    return !this.state.auto && this.state.way !== "online" && !this.state.battle;
  }

  /** The same among friends, where whoever leads plays too. */
  get waits(): boolean {
    return this.steps && this.state.way === "friends";
  }

  /** Before the start: whoever opened the game just hosts it, or plays too. */
  setLed(led: boolean): boolean {
    if (!this.gathering || this.alone) return false;
    this.state.way = led ? "hall" : "friends";
    return true;
  }

  get battle(): Battle | null {
    return this.state.battle ? new Battle(this.state.battle, this.players) : null;
  }

  /** Before the start: the game is for this country's map, or for points. */
  setBattle(country: Country | null): boolean {
    const { battle, teams } = this.state;
    if (!this.gathering || (battle?.country ?? null) === country) return false;
    this.state.battle = country ? { country } : undefined;
    if (country && teams?.own) this.regroup(null); // as many teams as the players like are more than a map has room for
    return true;
  }

  /** Everybody has a side: the teams that the host dealt, or a few people each for themselves, or teams by how many came. Somebody alone plays against two robots. */
  private takeSides(now: number) {
    const { state } = this, battle = state.battle!;
    const all = [...this.players.values()], here = all.filter((p) => !p.left), people = here.length ? here : all;
    if (state.teams?.dealt && !battle.dealt && this.teams!.all.every((n) => people.some((p) => p.team === n))) return;
    const sides = sidesFor(people.length);
    battle.dealt = true;
    this.regroup(null);
    if (sides === people.length) {
      if (sides === 1) for (const robot of someRobots(2, this.langs, (name) => this.hasName(name))) people.push(this.seat({ ...robot, came: now, hidden: false }));
      this.regroup(Teams.dealt(people.length));
      people.forEach((p, side) => (p.team = side));
      battle.heads = people.map(shownName);
      for (const p of all) if (p.team === undefined) this.teams!.place(p);
    } else {
      this.regroup(Teams.dealt(sides));
      this.teams!.deal();
    }
  }

  /** What the game is called. */
  get title(): Text {
    const { battle, bare, title } = this.state;
    return battle && bare ? bare : title;
  }

  /** How many more questions should be brought for a battle now, of each kind: it asks for as long as it lasts. Null: it has enough, or there is none. */
  get needs(): { choice: number; number: number } | null {
    const { battle, phase, slides, supply = { choice: [], number: [] } } = this.state;
    if (!battle || phase === "podium") return null;
    const own = battle.land ? [] : slides.filter((s) => s.type === "question"), numbers = own.filter((q) => q.typed === "number").length;
    const few = (kind: keyof Supply, more: number) => (supply[kind].length + more < LOW[kind] ? MORE[kind] : 0), needs = { choice: few("choice", own.length - numbers), number: few("number", numbers) };
    return needs.choice || needs.number ? needs : null;
  }
  /** Every question that this game has asked or may still ask, by its id: none of them is brought again. */
  get known(): string[] {
    const { slides, supply } = this.state;
    return [...slides, ...(supply ? [...(supply.quiz ?? []), ...supply.choice, ...supply.number] : [])].flatMap((s) => (s.type === "question" && s.id ? [s.id] : []));
  }
  /** More questions have come. */
  stock({ choice, number, ease }: Supply & { ease?: Record<string, number> }) {
    const supply = (this.state.supply ??= { choice: [], number: [] }), known = new Set(this.known), anew = (q: Question) => !known.has(q.id!);
    supply.choice.push(...choice.filter(anew));
    supply.number.push(...number.filter(anew));
    this.state.ease = { ...this.state.ease, ...ease };
    this.turned = true;
  }

  /** As a battle begins: the questions of its quiz come first, each shown in words, as nobody reads one aloud and then presses on; then those that were brought. What was asked stands in `slides`, one by one. */
  private arms() {
    const { slides, supply } = this.state, own = slides.flatMap((s) => (s.type === "question" ? [{ ...s, showText: true }] : [])), of = new Set(own.map(keyOf)), others = (some: Question[] = []) => some.filter((q) => !of.has(keyOf(q)));
    this.state.supply = { quiz: slides, choice: [...own.filter((q) => q.typed !== "number"), ...others(supply?.choice)], number: [...own.filter((q) => q.typed === "number"), ...others(supply?.number)] };
    this.state.slides = [];
    this.turned = true;
  }
  /** The next question of a battle: one with a number where the closest is to win, else one that is right or wrong; of the other kind only where there is no such one. None was asked before. */
  private pull(why: Why): Question | undefined {
    const { slides, supply } = this.state, asked = new Set(slides.map((s) => s.type === "question" && keyOf(s))), from = (some: Question[] = []) => { for (let q; (q = some.shift()); ) if (!asked.has(keyOf(q))) return q; };
    return why === "share" || why === "tie" || why === "decide" ? from(supply?.number) ?? from(supply?.choice) : from(supply?.choice) ?? from(supply?.number);
  }
  /** A battle goes on: with another moment on the map, with a question, or to its end. */
  private goes(step: Step, now: number): true {
    const { state } = this, { state: battle } = this.battle!;
    if (step !== "ask") return this.go(step === "over" ? "podium" : "map", now), true;
    const q = this.pull(battle.fight!.why);
    if (!q) { // it has not come yet
      battle.tries = (battle.tries ?? 0) + 1;
      if (battle.tries <= TRIES) return this.go("map", now), true;
      this.battle!.stop();
      return this.goes(this.battle!.next(now), now);
    }
    Object.assign(battle, { asked: true, tries: 0 });
    state.slides.push(q);
    this.turned = true;
    this.show(state.slides.length - 1, now);
    return true;
  }

  /** In a battle, the side that chooses now: this player wants this region. */
  take(id: string, region: number, now: number): boolean {
    const player = this.players.get(id);
    return Boolean(player && this.state.phase === "map" && !this.state.frozen && this.battle!.vote(player, region, now, GRACE_MS));
  }

  /** Nobody is left to wait for: all those who choose now have done it. */
  allTook(here: ReadonlySet<string>, now: number): boolean {
    return this.state.phase === "map" && !this.state.frozen && this.battle!.chosen((p) => this.looks(p, here)) && this.settle(now);
  }

  private settle(now: number): boolean {
    this.battle!.settle();
    this.state.since = now;
    this.time(now);
    return true;
  }

  /** Whether somebody opened this game for others, and so decides what is heard. */
  private get hosted(): boolean {
    return this.state.way === "hall" || this.state.way === "friends";
  }

  /** Whether people are in different places: alone and online always, else as whoever opened the game says. Each page then plays the videos, with the game's sound or without; in one room only the big screen does, where there is one. */
  get spread(): boolean {
    return !this.hosted || this.state.apart === true;
  }

  /** Whether the players' pages are silent. In one room they are, as so many never sound together, unless whoever opened the game wants otherwise; they may silence them elsewhere too. */
  get muted(): boolean {
    return this.hosted && (this.state.muted ?? !this.state.apart);
  }

  /** Whether this page makes the game's sound. That of whoever opened the game always does, but for a big screen that sounds in its place, unless they want both. */
  private sounds(role: Role, leads: boolean): boolean {
    if (role === "screen" || this.beside(role)) return false;
    if (!this.hosted || (role === "player" && !this.muted)) return true;
    return (role === "host" || leads) && (!this.screens || this.state.hereToo === true);
  }

  /** Whoever opened the game may silence the players at any time, or let them hear it. */
  mute(on: boolean): boolean {
    if (!this.hosted || this.muted === on) return false;
    this.state.muted = on;
    return true;
  }

  /** Whether they hear it on their own page as well while a big screen is open. */
  hear(on: boolean): boolean {
    if (!this.hosted || Boolean(this.state.hereToo) === on) return false;
    this.state.hereToo = on;
    return true;
  }

  /** Whoever opened the game may say at any time that everyone is in one room, or that they are not. Who hears it then follows from that again. */
  setApart(apart: boolean): boolean {
    if (!this.hosted) return false;
    this.state.roomSaid = true;
    if (Boolean(this.state.apart) === apart) return false;
    this.state.apart = apart;
    delete this.state.muted;
    return true;
  }

  /** A big screen is open before an online game among friends: they are in one room after all, unless whoever opened the game has said where they are. */
  wallOpens(): boolean {
    const { phase, way, roomSaid, apart } = this.state;
    return phase === "lobby" && way === "friends" && apart === true && !roomSaid && this.setApart(false);
  }

  /** One person's own game: it goes on by itself, as fast as they like, and waits for them when they go away. */
  get alone(): boolean {
    return this.state.way === "alone";
  }

  get slide(): Slide | null {
    return this.state.slides[this.state.index] ?? null;
  }

  /** The picture or video of what is on now, or of the slide that is so many further. */
  private file(further = 0): Shown | undefined {
    const slide = this.state.slides[this.state.index + further];
    return slide && slide.type !== "info" && slide.media ? this.state.files?.[slide.media.id] : undefined;
  }

  /** When the game goes on by itself, or null while it waits for the host. */
  get due(): number | null {
    const { phase, opensAt, closesAt, movesAt, frozen } = this.state;
    if (frozen) return null;
    if (phase === "open") return closesAt + GRACE_MS;
    if (phase === "map" && this.state.battle?.pick) return this.state.battle.pick.until + GRACE_MS;
    return (phase === "ready" && opensAt) || movesAt || null;
  }

  /** The players' names in small letters: made anew for each of them whenever somebody joins, they would take most of the time of a full room's rush. */
  private readonly small = new WeakMap<Player, string>();
  hasName(name: string, robots = true): boolean {
    const asked = small(name);
    for (const p of this.players.values()) {
      if (!robots && p.robot !== undefined) continue;
      let known = this.small.get(p);
      if (known === undefined) this.small.set(p, (known = small(p.name)));
      if (known === asked) return true;
    }
    return false;
  }

  /** People come before robots: one that is called as somebody who is here now gets another name. */
  private giveWay(name: string) {
    const robot = [...this.players.values()].find((p) => p.robot !== undefined && sameName(p.name, name));
    if (!robot) return;
    const { heads } = this.state.battle ?? {}, other = someRobots(1, this.langs, (name) => this.hasName(name))[0]!.name;
    if (heads && robot.team !== undefined && heads[robot.team] === robot.name) heads[robot.team] = other;
    robot.name = other;
    this.small.delete(robot);
  }

  /** `name` is as nameOf (names.ts) gives it. `here`: who is connected now. In a full room, someone gone for a while without a point gives their place away. */
  join(id: string, name: string, secret: string, here: ReadonlySet<string>, now: number, account?: string, shown = account !== undefined, rated = account, guest?: string): Player | "taken" | "full" | "started" {
    const online = this.state.way === "online";
    if (online && this.state.phase !== "lobby") return "started";
    if (likeRobot(name) || this.hasName(name, false)) return "taken";
    if (this.players.size >= MAX_IN[this.state.way]) {
      const left = [...this.players.values()].find((p) => !here.has(p.id) && now - p.left > KEPT_MS && !p.score && !this.answers.has(p.id));
      if (!left) return "full";
      this.players.delete(left.id);
      this.watching.delete(left.id);
      this.teams?.gone(left);
    }
    return this.seat({ id, name, secret, came: now, hidden: online && !shown, account: online ? account : undefined, rated: online && ![...this.players.values()].some((p) => p.rated === rated) ? rated : undefined, guest: online && !rated && ![...this.players.values()].some((p) => p.guest === guest) ? guest : undefined });
  }

  private seat(who: Pick<Player, "id" | "name" | "secret" | "came" | "hidden" | "account" | "rated" | "guest" | "robot">): Player {
    const rank = this.players.size + 1;
    const player: Player = { ...who, left: 0, score: 0, streak: 0, rank, before: rank, result: null, hits: 0 };
    if (this.hosted && this.state.phase !== "lobby") {
      player.watches = true;
      this.watching.add(player.id);
    } else if (this.state.teams?.dealt) this.teams!.place(player); // where players make their own teams, they choose
    if (player.robot === undefined) this.giveWay(player.name);
    this.players.set(player.id, player);
    this.rank();
    player.before = player.rank;
    return player;
  }

  get teams(): Teams | null {
    return this.state.teams ? new Teams(this.state.teams, this.players, () => crypto.randomUUID().replaceAll("-", "").slice(0, 12), this.state.teamNames) : null;
  }

  /** Before the start: into how many teams everyone is dealt, 0 for none. They are dealt again, also when there are as many as before. */
  setTeams(count: number, now: number): boolean {
    const teams = Teams.dealt(count);
    if (!this.gathering || (count !== 0 && !teams)) return false;
    if (this.state.battle) this.state.battle.dealt = undefined; // the host's own choice
    const before = this.state.teams?.dealt && new Map([...this.players.values()].map((p) => [p, p.team]));
    this.regroup(teams);
    this.teams?.deal();
    if (teams && before) for (const [p, team] of before) if (p.team !== team) p.moved = now;
    return true;
  }

  /** Before the start: players make their own teams, of at most so many. When they do already, only the limit is another. */
  setLimit(limit: number): boolean {
    if (!this.gathering || this.state.battle) return false;
    if (this.state.teams?.own) return this.teams!.setLimit(limit);
    const teams = Teams.own(limit);
    if (teams) this.regroup(teams);
    return Boolean(teams);
  }

  /** Before the start: what the teams are called. `kept`: from the host's last game, and only for one where they wrote none. */
  setTeamNames(typed: unknown, kept = false): boolean {
    const names = teamNamesOf(typed);
    if (!this.gathering || !names || (kept && this.state.teamNames)) return false;
    this.state.teamNames = names;
    this.teams?.rename();
    return true;
  }

  private regroup(teams: TeamsState | null) {
    this.state.teams = teams ?? undefined;
    for (const p of this.players.values()) p.team = p.asks = p.unmet = p.moved = undefined;
  }

  /** Someone into another team, or into a new one (null), with the points they have. With a host, also in the middle of a game; never once it is over. */
  move(id: string, team: number | null, now: number, by?: string | null): boolean {
    const { phase } = this.state;
    const player = this.players.get(id), before = player?.team;
    if (!player || player.watches || phase === "podium" || this.state.battle?.heads || !(this.led || phase === "lobby") || !this.teams?.move(player, team)) return false;
    if (player.team !== before && id !== by) player.moved = now; // whoever moves themselves knows it
    return true;
  }

  /** What a player does about their own team: before the start alone. */
  choose(id: string, what: (teams: Teams, player: Player) => boolean): boolean {
    const player = this.players.get(id);
    return Boolean(this.gathering && player && this.teams && what(this.teams, player));
  }

  /** Teams can be made: someone leads this game, and it has not begun. */
  private get gathering(): boolean {
    return this.state.phase === "lobby" && this.state.way !== "online";
  }

  /** The room started again, as with each new version of the site, and every phone fell off: whoever was here has only just gone. */
  restarted(here: ReadonlySet<string>, now: number, away = 0) {
    for (const p of this.players.values()) if (!p.left && !here.has(p.id)) p.left = now;
    if (this.state.reading) this.showsVerse(false, now); // the page that opened it says it again, if it is still there
    // Alone it waits from when the site stopped. Where nobody knows when that was, what was on has its whole time again.
    if (!here.size) this.pause(this.due && this.due < now - away ? this.state.since : now - away);
    if (!away || this.state.frozen) return;
    // The clock stood still while the site was away, and until the phones are back: nobody loses a question to it.
    for (const time of ["opensAt", "closesAt", "movesAt"] as const) if (this.state[time]) this.state[time] += away + BACK_MS;
    this.battle?.shift(away + BACK_MS);
  }

  /** Alone, the game and its clock stop when its player goes away. */
  pause(now: number) {
    const { phase, frozen } = this.state;
    if (this.alone && !frozen && phase !== "lobby" && phase !== "podium") this.state.frozen = now;
  }

  /** And they go on from the same place, with the same time left. */
  resume(now: number) {
    const s = this.state, gone = s.frozen ? Math.max(0, now - s.frozen) : 0;
    if (!this.alone) return;
    s.frozen = 0;
    for (const time of ["since", "opensAt", "closesAt", "movesAt"] as const) if (s[time]) s[time] += gone;
    this.battle?.shift(gone);
    // Paused by the site as it was until 2026-12-31, which kept no time left: a question is asked anew, and an answer has its whole moment.
    if (s.phase === "ready" && !s.opensAt) this.show(s.index, now);
    else if (!s.held && !this.due) this.time(now);
  }

  /** Whether this player has the game in front of them now. */
  private looks(p: Player, here: ReadonlySet<string>) {
    return here.has(p.id) && !p.away;
  }

  /** Who is away while the others play, the last to go first; not who said that they leave. Whoever did not agree to be shown is counted, never named. Nobody waits for who only watches. */
  paused(here: ReadonlySet<string>): Paused {
    const { phase } = this.state;
    if (this.alone || phase === "lobby" || phase === "podium") return { names: [], more: 0 };
    const since = (p: Player) => p.away || p.left;
    const away = [...this.players.values()].filter((p) => p.robot === undefined && !p.watches && p.gone === undefined && !this.looks(p, here));
    const names = away.filter((p) => !p.hidden).sort((a, b) => since(b) - since(a)).slice(0, PAUSED).map(({ id, name }) => ({ id, name }));
    return { names, more: away.length - names.length };
  }

  /**
   * An online lobby has one clock, from when the first of those who wait came: nobody starts later than it says, whoever else comes or goes, and at once where everyone here is ready.
   * Whoever left it is forgotten, but not whoever looked away before their line fell: a locked phone does that, and the game takes them along.
   * Somebody who is still alone shortly before the end gets robots to play with: true when they have just come. They go again as soon as another person is there, or nobody.
   */
  gather(here: ReadonlySet<string>, now: number): boolean {
    const s = this.state;
    if (s.way !== "online" || s.phase !== "lobby") return false;
    const waiting = [...this.players.values()].filter((p) => here.has(p.id));
    const kept = (p: Player) => here.has(p.id) || now - p.left <= (p.away ? LOOKED_MS : AWAY_MS);
    for (const p of this.players.values()) if (p.robot === undefined ? !kept(p) : waiting.length !== 1) this.players.delete(p.id);
    s.robotsAt = 0;
    if (!waiting.length) return (s.movesAt = 0), false;
    const start = Math.min(...waiting.map((p) => p.came)) + (s.hurry ? AGAIN_MS : WAIT_MS), robots = [...this.players.values()].some((p) => p.robot !== undefined), ready = waiting.every((p) => p.ready);
    const alone = waiting.length === 1 && !robots && !ready, come = alone && now >= start - SOON_MS;
    if (alone && !come) s.robotsAt = start - SOON_MS;
    // On a map two of them are enough: each has a side of its own.
    if (come) for (const robot of someRobots(s.battle ? 2 : undefined, this.langs, (name) => this.hasName(name))) this.seat({ ...robot, came: now, hidden: false });
    s.movesAt = ready ? now : come ? now + SOON_MS : robots ? s.movesAt : this.players.size >= MAX_IN.online ? Math.min(start, s.movesAt || Infinity, now + SOON_MS) : start;
    return come;
  }

  /** Before an online game: the others see them from now on, under this name, which they wrote beside those words. False: somebody has it. */
  rename(id: string, name: string): boolean {
    const player = this.players.get(id)!;
    if (!sameName(player.name, name) && (likeRobot(name) || this.hasName(name, false))) return false;
    this.giveWay(name);
    Object.assign(player, { name, hidden: false });
    this.small.delete(player);
    return true;
  }

  /** Everyone went away from a game that moves by itself: nobody is left to play it for. */
  deserted(here: ReadonlySet<string>, now: number): boolean {
    const { phase } = this.state;
    return !this.led && !this.alone && phase !== "lobby" && phase !== "podium" && !here.size && [...this.players.values()].every((p) => now - p.left > KEPT_MS);
  }

  /** For the leaderboard: those who play with an account and have something to show, best first. None of a battle: it is won by regions, not points. */
  results(): NewResult[] {
    if (this.state.battle) return [];
    return this.order().flatMap((p) => (p.account && p.score ? [{ userId: p.account, name: p.name, score: p.score, hits: p.hits, alone: false }] : []));
  }

  /**
   * Online, once every question was played: who finished where, for their ratings. On a map a side is one, however many are in it. Only who answered something, and the robots; also who left before the end.
   * Where everybody left before it, the robots that were winning have won: nobody gets out of losing by leaving. Null: there were none, or it was counted already.
   */
  ranked(): { place: number; who: Player[] }[] | null {
    const { way, phase, battle, rated, left } = this.state;
    if (way !== "online" || phase !== "podium" || rated) return null;
    const all = this.order().filter((p) => p.robot !== undefined || p.plays);
    if (!this.whole) return left && all.some((p) => p.robot !== undefined) ? all.map((p) => ({ place: p.robot !== undefined ? 1 : all.length, who: [p] })) : null;
    if (battle?.land) return this.battle!.standings(this.teams!.standings(this.order(), false)).flatMap(({ n, rank }) => { const who = all.filter((p) => p.team === n); return who.length ? [{ place: rank, who }] : []; });
    return all.map((p) => ({ place: all.filter((other) => other.score > p.score).length + 1, who: [p] })); // also behind whoever is hidden, who takes no place from the others on the leaderboard
  }

  /** Every question was played or, in a battle, it was fought to its end. */
  private get whole(): boolean {
    const { battle, index, slides } = this.state;
    return battle ? battle.over === true : index === slides.length - 1;
  }

  /** Which of the games that were played in this room this one is: the room's number is given again later. */
  get name(): string { return `${this.state.code}-${this.state.started ?? 0}`; }

  /** Alone or online, once every slide was played: how it went for this player. Null: it is not that far, was ended before, or is somebody else's. */
  finished(id: string): Finished | null {
    const { code, phase, slides, since, quizId, battle } = this.state, { title } = this, player = this.players.get(id);
    if (this.hosted || phase !== "podium" || !this.whole || !player) return null;
    // One room plays many games, and its number is given again later: only both together are this game.
    return { id: `${code}-${since}`, quizId, title, score: this.scoreOf(player), hits: player.hits, questions: battle ? player.asked ?? 0 : slides.filter((s) => s.type === "question").length, at: since };
  }

  /**
   * What the site is to count of this game now, or null: once that it is played, when a person has answered, and once how it went, after its last question.
   * Robots are not counted, nor how a game went that stopped early, whose first questions may be the easy ones, or that was skipped through:
   * people must have answered half of its questions.
   */
  counts(now: number): Counted | null {
    const { slides, shown, counted, countedTo = 0, answered = 0, battle, phase } = this.state;
    const people = [...this.players.values()].filter((p) => p.robot === undefined && p.plays);
    const asked = people.reduce((n, p) => n + (p.asked ?? 0), 0);
    if (!asked || counted === "ended") return null;
    const over = battle ? phase === "podium" : !slides.slice(shown + 1).some((s) => s.type === "question");
    if (counted && !over) return null;
    if (!counted) {
      if (countedTo - now > (PLAYS_AT_ONCE - 1) * PLAY_MS) return null; // a longer game may still count, at one of its next questions
      this.state.countedTo = Math.max(countedTo, now) + PLAY_MS;
      this.state.note = { id: crypto.randomUUID(), began: this.state.started ?? now };
    }
    this.state.counted = over ? "ended" : "played";
    const whole = over && (battle ? this.whole : 2 * answered >= slides.filter((s) => s.type === "question").length);
    if (counted && !whole) return null;
    return { games: counted ? 0 : 1, score: whole ? Math.round((1000 * people.reduce((n, p) => n + p.hits, 0)) / asked) : null };
  }

  /** What the history says of this game now, or null if it is not in it. `gone`: its room closes. Once it has ended, it says no more. */
  noted(now: number, gone = false): Note | null {
    const { note, quizId, way, slides, shown, phase, left, battle } = this.state;
    if (!note || !quizId) return null;
    const isAsked = (s: Slide) => s.type === "question";
    const people = [...this.players.values()].filter((p) => p.robot === undefined && p.plays);
    const asked = people.reduce((n, p) => n + (p.asked ?? 0), 0);
    const over = battle ? this.whole : !slides.slice(shown + 1).some(isAsked), ended = gone || phase === "podium";
    if (ended) this.state.note = undefined;
    return {
      ...note, quizId, way, players: people.length, seen: slides.slice(0, shown + 1).filter(isAsked).length, questions: slides.filter(isAsked).length,
      score: asked ? Math.round((1000 * people.reduce((n, p) => n + p.hits, 0)) / asked) : null,
      ...(ended && { end: { at: now, how: over ? "finished" as const : gone || left ? "left" as const : "stopped" as const } }),
    };
  }

  /** The host's button. `phase` and `index` are what they saw: a second press in a hurry changes nothing. */
  next(phase: Phase, index: number, now: number): boolean {
    return phase === this.state.phase && index === this.state.index && !(this.flows && phase !== "watch") && this.step(now);
  }

  /** A battle is on: each of its steps comes by itself, and nobody presses for it or past it. */
  private get flows(): boolean {
    return Boolean(this.state.battle?.land) && this.state.phase !== "podium";
  }

  /** Somebody is choosing their region. */
  private get picks(): boolean {
    return this.state.phase === "map" && this.state.battle?.pick !== undefined;
  }

  private step(now: number): boolean {
    const s = this.state;
    if (s.phase === "watch" && this.slide?.type === "question") this.ask(now);
    else if (s.phase === "ready") this.open(now);
    else if (s.phase === "open") this.close(now);
    else if (this.picks) return this.settle(now);
    else if (s.battle?.land && s.phase === "map") return this.goes(this.battle!.next(now), now);
    else if (s.battle?.land && s.phase === "reveal") {
      const step = this.battle!.after();
      return this.goes(step === "map" && !s.battle.news!.length ? this.battle!.next(now) : step, now);
    } else if (s.phase === "reveal" && this.ranks && this.boards) this.go("board", now);
    else if (s.phase === "podium") return false;
    else if (s.phase === "lobby" && s.battle) {
      this.takeSides(now);
      this.arms();
      this.battle!.begin(s.teams!.dealt!.count, now);
      s.started ??= now;
      this.go("map", now);
    } else {
      if (s.phase === "lobby") this.teams?.settle();
      this.show(s.index + 1, now);
    }
    return true;
  }

  /** Time passed: takes the next step when it is due. */
  tick(now: number): boolean {
    return this.due !== null && now >= this.due && this.step(now);
  }

  /** `given`: the options they chose, or what they wrote. It comes from a phone as it is, so it may be anything. */
  answer(id: string, index: number, given: unknown, now: number): boolean {
    const { phase, opensAt, closesAt } = this.state;
    const slide = this.slide;
    if (phase !== "open" || this.state.frozen || index !== this.state.index || slide?.type !== "question") return false;
    const player = this.players.get(id);
    if (!player || this.answers.has(id) || now < opensAt - 50 || now > closesAt + GRACE_MS || !this.isAsked(player)) return false;
    const ms = Math.max(0, now - opensAt);
    if (slide.typed) {
      if (typeof given !== "string" || !canSay(slide.typed, given)) return false;
      this.answers.set(id, { choice: [], said: given.trim(), good: goodness(slide, given), ms });
      return true;
    }
    if (!Array.isArray(given)) return false;
    const unique: number[] = [...new Set(given)].filter((n) => Number.isInteger(n) && n >= 0 && n < slide.options.length);
    if (!unique.length || unique.length !== given.length) return false;
    this.answers.set(id, { choice: unique, ms });
    return true;
  }

  /** Whether any person answers the question of a battle that is on, and not robots among themselves. */
  private get peopleAnswer(): boolean {
    return [...this.players.values()].some((p) => p.robot === undefined && this.isAsked(p));
  }

  /** Not who came once the game was on. And in a battle only the sides that a question is for answer it, as in an attack those two; the others look on. */
  private isAsked(player: Player): boolean {
    return !player.watches && (!this.state.battle?.land || !this.state.battle.fight || this.battle!.answers(player));
  }

  /** Nobody is left to wait for: robots answer when the question closes. Whoever went away during this question, or just before, may come back and answer. */
  allAnswered(here: ReadonlySet<string>): boolean {
    if (this.state.phase !== "open" || !this.answers.size) return false;
    const recent = this.state.opensAt - AWAY_MS;
    for (const p of this.players.values()) if (p.robot === undefined && !this.answers.has(p.id) && this.isAsked(p) && (this.looks(p, here) || (p.away || p.left) > recent)) return false;
    return true;
  }

  /** Everyone who had a video to watch has seen it, or could not: the game goes on, unless somebody holds it. A page with only a video waits for a host who leads each step, as any other page does. */
  watched(now: number): boolean {
    const { phase, held, frozen } = this.state;
    return phase === "watch" && !held && !frozen && (this.moves || this.slide?.type === "question") && this.step(now);
  }

  /** Stops early: whoever leads now wins. `left`: as nobody is there any more. `timeUp`: as it has lasted as long as a game may. */
  finish(now: number, left = false, timeUp = false) {
    Object.assign(this.state, { left, timeUp });
    this.answers.clear();
    if (this.state.battle) Object.assign(this.state.battle, { pick: undefined, fight: undefined, news: [] });
    this.go("podium", now);
  }

  /** The same people, from the start: with these slides, with others, or with another quiz. */
  again(now: number, other?: Partial<Played>) {
    const { battle, supply, quizId } = this.state;
    if (battle?.land && supply?.quiz) Object.assign(this.state, { slides: supply.quiz, supply: { choice: supply.choice, number: supply.number } }); // what was brought and not asked is for the next one
    if (other) Object.assign(this.state, { bare: undefined, ...(other.quizId && other.quizId !== quizId && { supply: undefined }), ...other });
    this.turned = true;
    this.answers.clear();
    if (battle) {
      for (const p of [...this.players.values()]) if (p.robot !== undefined) this.players.delete(p.id);
      if (battle.dealt) this.regroup(null);
      this.state.battle = { country: battle.country };
    }
    for (const p of this.players.values()) Object.assign(p, { score: 0, from: 0, streak: 0, result: null, hits: 0, misses: 0, asked: 0, plays: false, ready: false, moved: undefined, wants: undefined, claimed: undefined, watches: undefined });
    this.watching.clear();
    for (const p of this.rank()) p.before = p.rank;
    Object.assign(this.state, { index: -1, opensAt: 0, closesAt: 0, held: false, shown: -1, counted: undefined, answered: 0, started: undefined, note: undefined, left: false, timeUp: false, suggested: undefined });
    this.teams?.again();
    if (this.state.teams?.dealt) for (const p of this.players.values()) if (p.team === undefined) this.teams!.place(p); // who watched the last one
    this.go("lobby", now);
    if (this.alone) this.step(now); // nobody to wait for
  }

  /** Whether players may say now what they would like next: the game is over, and somebody chooses for all. */
  get suggesting(): boolean {
    return this.state.phase === "podium" && this.hosted;
  }

  /** What a player would like next, in place of what they wanted before; null for nothing. `quiz`: it, unless somebody else wants it already. */
  suggest(id: string, quizId: string | null, quiz?: { title: Text; questions: number }): boolean {
    const player = this.players.get(id), known = this.state.suggested ?? {};
    if (!this.suggesting || !player || (player.wants ?? null) === quizId) return false;
    if (quizId !== null && !Object.hasOwn(known, quizId)) {
      if (!quiz) return false;
      known[quizId] = quiz;
    }
    player.wants = quizId ?? undefined;
    const wanted = new Set([...this.players.values()].map((p) => p.wants));
    this.state.suggested = Object.fromEntries(Object.entries(known).filter(([one]) => wanted.has(one)));
    return true;
  }

  /** They stay in the order they came in, so that none moves under a finger as others are wanted more. */
  private suggestions(): Suggestion[] {
    const all = new Map(Object.entries(this.state.suggested ?? {}).map(([id, quiz]) => [id, { id, ...quiz, votes: 0, names: [] } as Suggestion]));
    for (const p of this.players.values()) {
      const one = all.get(p.wants ?? "");
      if (one && ++one.votes && one.names.length < WISHERS && !p.hidden) one.names.push(p.name);
    }
    return [...all.values()].filter((one) => one.votes); // whoever left the game wants nothing any more
  }

  remove(id: string): boolean {
    this.answers.delete(id);
    const player = this.players.get(id);
    if (!player) return false;
    this.players.delete(id);
    this.watching.delete(id);
    this.teams?.gone(player);
    this.battle?.gone(player);
    this.standings();
    return true;
  }

  close(now: number) {
    const slide = this.slide;
    if (slide?.type !== "question") return;
    const right = correct(slide), seconds = (this.state.closesAt - this.state.opensAt) / 1000; // as the clock on the screens had it
    const { battle } = this, fight = battle?.state.fight, answers = new Map<number, Parameters<typeof saidBy>[1][number][]>(), could = new Map<number, number>(); // in a battle: by side
    if ([...this.answers.keys()].some((id) => this.players.get(id)?.robot === undefined)) this.state.answered = (this.state.answered ?? 0) + 1;
    for (const p of this.players.values()) {
      if (p.watches) continue;
      if (!this.isAsked(p)) { // they looked on
        p.result = { right: false, answered: false, points: 0, streak: p.streak, behind: null, watched: true };
        continue;
      }
      if (p.robot !== undefined) this.answers.set(p.id, { ...robotAnswer(battle && slide.typed === "number" ? p.robot * ROBOT_KNOWS : p.robot, slide, seconds), ...(battle?.state.plans?.[p.id] !== undefined && { ms: battle.state.plans[p.id]! }) });
      const a = this.answers.get(p.id);
      const good = !a ? 0 : slide.typed ? a.good ?? 0 : Number(sameChoice(a.choice, right));
      const hit = good === 1, close = good > 0 && !hit;
      const closest = battle && slide.typed === "number"; // nobody is meant to know that number: it is no right answer, and no wrong one
      const earned = (full: number) => (slide.typed === "number" ? pointsClose(full, good) : hit ? pointsFor(full, a!.ms, seconds) : 0), points = battle ? 0 : earned(slide.points); // a battle has the points of the map
      if (battle && (a || !(p.left || p.away))) could.set(p.team!, (could.get(p.team!) ?? 0) + 1);
      if (battle && a) answers.set(p.team!, [...(answers.get(p.team!) ?? []), { right: hit, ms: a.ms, ...(slide.typed === "number" && { number: numberIn(a.said!)!, said: a.said }) }]);
      p.score += points;
      if (!closest) p.streak = hit ? p.streak + 1 : close ? p.streak : 0; // one that was close is no mistake, and is not right either
      if (a) p.plays = true;
      if (hit && !closest) p.hits++;
      if (!closest && (a || !(p.left || p.away))) p.asked = (p.asked ?? 0) + 1;
      p.misses = hit || close ? 0 : (p.misses ?? 0) + 1;
      p.result = { right: hit, ...(close && { close }), answered: Boolean(a), points, streak: p.streak, behind: null };
    }
    const people = [...this.players.values()].filter((p) => p.robot === undefined && p.result?.answered);
    if (slide.id && !slide.typed && isOurs(slide.id) && people.length) (this.state.tally ??= {})[slide.id] = { asked: people.length, hits: people.filter((p) => p.result!.right).length };
    this.standings();
    if (fight) battle!.judge(fight.sides.map((side) => saidBy(side, answers.get(side) ?? [], could.get(side) ?? 0, slide.typed === "number" ? numberOf(slide) ?? 0 : undefined)));
    if (fight && slide.typed === "number") for (const p of this.players.values()) if (p.result && !p.result.watched) Object.assign(p.result, { right: fight.result!.some((one) => one.won && one.side === p.team), close: undefined }); // right is whoever was closer
    this.state.shown = this.state.index;
    this.state.wall = this.screens > 0;
    this.go("reveal", now);
  }

  /** What somebody has: in a battle, what their side has on the map. */
  private scoreOf({ score, team }: Player): number {
    return this.state.battle?.land && team !== undefined ? this.battle!.scoreOf(team) : score;
  }

  /** In a battle where each side is one person: which of them have answered the question that is on, and since when. A rival who was faster makes the heart beat. */
  private get done(): Fight["done"] {
    const { battle, opensAt } = this.state;
    if (!battle?.heads || !battle.fight) return;
    return battle.fight.sides.flatMap((side) => {
      const people = [...this.players.values()].filter((p) => p.team === side), all = people.map((p) => this.answers.get(p.id)?.ms ?? battle.plans?.[p.id]);
      return people.length && all.every((ms) => ms !== undefined) ? [{ side, at: opensAt + Math.max(...(all as number[])) }] : [];
    });
  }

  /** Everyone's place, and who is just ahead of them. */
  private standings() {
    const order = this.rank();
    order.forEach((p, i) => {
      const above = order.slice(0, i).findLast((o) => o.score > p.score && !o.hidden);
      if (p.result) p.result.behind = above ? { name: above.name, gap: above.score - p.score, ...(above.robot !== undefined && { robot: true }) } : null;
    });
  }

  private everyone(here: ReadonlySet<string>) {
    return [...this.players.values()].filter((p) => p.robot === undefined).map((p) => ({ id: p.id, name: p.name, here: this.looks(p, here), gone: p.gone !== undefined || undefined, score: this.scoreOf(p), team: p.team, watches: p.watches }));
  }

  /** The controls of whoever opened the game and plays in it, on another device than the one they play on: all that a host has, but no question or option before the players see it. */
  private beside(role: Role): boolean {
    return role === "host" && !this.led;
  }

  view(role: Role, now: number, here: ReadonlySet<string>, id?: string, leads = false, once: Once = {}): View {
    const s = this.state;
    const me = id ? this.players.get(id) : undefined;
    const view: View = {
      t: "view", role, code: s.code, way: s.way, title: this.title, phase: s.phase, index: s.index, total: s.battle ? 0 : s.slides.length, questions: s.battle ? 0 : questionsOf(s.slides),
      opensAt: s.opensAt, closesAt: s.closesAt, since: s.since, now,
      players: this.playing, answered: this.answers.size, screens: this.screens,
      slide: this.slideFor(this.beside(role) ? "screen" : role), icons: s.icons, next: role === "player" ? null : this.nextStep,
    };
    if (this.sounds(role, leads)) view.sounds = true;
    if (s.timeUp) view.timeUp = true;
    if (this.hosted && (role === "host" || (me && leads))) Object.assign(view, { apart: Boolean(s.apart), muted: this.muted, hereToo: Boolean(s.hereToo), namesWritten: s.phase === "lobby" && s.teams ? s.teamNames : undefined });
    if (!me && role !== "player" && this.solo(now)) view.solo = true;
    if (s.phase === "lobby" && s.warmUp?.length) view.warmUp = Boolean(s.warmAll);
    if (s.phase === "watch") view.stopped = s.held || Boolean(s.frozen);
    if (role !== "host" && this.reads) view.soon = this.file(1);
    if (this.spread && (s.phase === "watch" || view.soon)) view.spread = true;
    if (role === "host") Object.assign(view, { auto: Boolean(this.moves), movesAt: s.movesAt ?? 0, ...(s.phase === "podium" && { quizId: s.quizId }) });
    if (this.beside(role)) view.held = s.held;
    if (s.phase === "lobby" && (role === "host" || (me && s.way === "friends"))) view.leaderboardEvery = s.leaderboardEvery;
    if (role !== "player" || me) {
      const paused = (once.paused ??= this.paused(here));
      if (paused.names.length || paused.more) view.paused = paused;
    }
    if (role === "player") {
      view.movesAt = s.movesAt;
      if (s.frozen) view.frozen = s.frozen;
      if (!this.led) view.held = s.held;
      view.boardNext = s.phase === "reveal" && (Boolean(s.battle) || (this.ranks && this.boards));
      if (s.way === "online" || s.phase === "podium" || isRandom(s.quizId ?? "")) view.quizId = s.quizId; // among friends only once it is over, as until then nobody looks it up; questions at random are nowhere to be looked up
      const inLobby = s.phase === "lobby";
      const shownTo = (once.people ??= [...this.players.values()].filter((p) => !inLobby || here.has(p.id) || p.robot !== undefined));
      if (me) view.unnamed = once.unnamed ??= shownTo.filter((p) => p.hidden).length;
      if (me && inLobby) {
        const named = shownTo.filter((p) => !p.hidden);
        const told = leads ? named : named.slice(0, NAMES);
        view.names = told.map((p) => ({ id: p.id, name: p.name, here: !p.away, score: 0, ready: p.ready, team: p.team }));
        view.moreNames = named.length - told.length;
      } else if (me && leads && s.way === "friends") view.names = this.everyone(here);
    } else {
      if (s.phase === "lobby" || role === "host")
        view.names = this.everyone(here);
    }
    const board = s.phase === "board" || (s.phase === "reveal" && this.ranks && !this.boards);
    const ranked = s.battle ? 0 : role === "player" ? (me && (board || s.phase === "podium") ? 5 : 0) : s.phase === "podium" ? 3 : board ? 5 : 0;
    if (ranked) {
      once.top ??= this.order().filter((p) => !p.hidden && !p.watches).slice(0, 5).map(rankedOf);
      view.top = once.top.slice(0, ranked);
    }
    if (this.suggesting && (me || role !== "player")) {
      const every = (once.suggested ??= this.suggestions()), most = role === "host" || leads ? TO_CHOOSE : role === "screen" ? ON_WALL : SUGGESTED;
      const told = every.length > most ? new Set(every.toSorted((a, b) => b.votes - a.votes).slice(0, most)) : null;
      if (every.length) view.suggested = told ? every.filter((one) => told.has(one)) : every;
      if (told) view.moreSuggested = every.length - most;
    }
    if (me) {
      const seen = s.phase === "reveal" || s.phase === "board" || s.phase === "podium";
      view.me = { id: me.id, name: me.name, score: this.scoreOf(me), rank: me.rank, choice: this.answers.get(me.id)?.choice ?? null, said: this.answers.get(me.id)?.said, result: seen ? me.result : null, hits: seen ? me.hits : 0, shown: !me.hidden, ready: me.ready === true, leads: false, watches: me.watches, team: me.team, moved: me.moved, asks: me.asks, unmet: me.unmet };
      const moved = s.phase === "podium" && s.rated?.[me.id];
      if (moved) view.me.rating = { from: moved[0], to: moved[1], place: moved[2], ...(me.rated && { kept: true as const }) };
      const others = s.phase === "podium" ? (s.again ?? []).flatMap((id) => (id === me.id ? [] : this.players.get(id) ?? [])) : [];
      if (others.length) {
        const names = others.filter((p) => !p.hidden).slice(0, WISHERS).map((p) => p.name);
        view.me.again = { names, more: others.length - names.length };
      }
      if (this.solo(now, me)) view.me.solo = true;
      if (this.suggesting) view.me.wants = me.wants;
      if (s.phase === "lobby") view.me.own = this.teams?.ownOf(me);
      if (s.phase === "lobby" && me.calls) view.me.called = true;
    }
    if (this.battle && (me || role !== "player")) view.battle = this.battle.view(s.phase === "podium", me, s.phase === "open" ? this.done : undefined);
    else if (s.battle && s.way === "online") view.battle = { country: s.battle.country }; // whoever came too late goes on to the next one for the same map
    // Who is in which team is told while they gather, with the leaderboard, and at the end.
    const named = s.phase === "lobby" || board || s.phase === "podium";
    if (this.teams) view.teamLimit = s.teams!.own?.limit; // an invitation to a team needs it before there is a name
    if (this.teams && (me || role !== "player")) { // a phone that has only the code yet is told nobody's name
      const averages = (once.teams ??= this.teams.standings(this.order(), named));
      const all = s.battle?.land ? this.battle!.standings(averages) : averages;
      view.teamNames = s.battle?.heads ? this.battle!.names : this.teams.names;
      // The host's page has them all, to move anyone; a friend who leads, before the start alone. And before the start the big screen too. A leaderboard has the best, and a phone also its own.
      if (s.phase === "lobby" && me && s.teams!.own && !leads) this.offer(view, all, me);
      else {
        const shown = s.phase === "podium" ? AT_END : SHOWN;
        view.teams = role === "host" || s.phase === "lobby" ? all : all.filter((team, i) => i < shown || team.n === me?.team);
        if (s.phase === "podium" && view.teams.length < all.length) view.moreTeams = all.length - view.teams.length;
      }
    }
    return view;
  }

  /** There may be hundreds of teams, and a phone for each of their players: each is told of its own team, and of some others, those with room first. */
  private offer(view: View, all: Team[], me: Player) {
    const { limit } = this.state.teams!.own!;
    const first = (team: Team) => (team.n === me.team || team.n === me.asks ? 0 : team.size < limit ? 1 : 2);
    view.teams = [...all].sort((a, b) => first(a) - first(b) || a.n - b.n).slice(0, OFFERED)
      .map((team) => (team.n === me.team ? team : { ...team, members: team.members!.slice(0, NAMED) }));
    view.moreTeams = all.length - view.teams.length;
  }

  /** What the host's button does now. */
  get nextStep(): View["next"] {
    const { phase } = this.state;
    if (phase === "lobby") return "start";
    if (phase === "watch" && this.slide?.type === "question") return "skip";
    if (this.flows) return null;
    if (phase === "ready") return "options";
    if (phase === "open") return "close";
    if (phase === "podium") return null;
    if (this.last) return "podium";
    return phase === "reveal" && this.ranks ? "board" : "slide";
  }

  /** Whether the leaderboard is shown after the question that is on now. */
  private get ranks(): boolean {
    const { slides, index, leaderboardEvery, battle } = this.state;
    return !battle && this.slide?.type === "question" && leaderboardsAfter(questionsOf(slides), leaderboardEvery).includes(questionsOf(slides.slice(0, index + 1)));
  }

  private get last() {
    return this.state.index >= this.state.slides.length - 1;
  }

  private slideFor(role: Role): SlideView | null {
    const { phase } = this.state;
    const slide = this.slide;
    if (!slide || phase === "podium" || phase === "lobby" || phase === "map") return null;
    if (slide.type === "info") return { type: "info", text: slide.text, body: slide.body };
    const media = this.file();
    if (slide.type === "video") return { type: "video", text: slide.text, media };
    const closed = phase === "reveal" || phase === "board";
    const host = role === "host";
    const right = correct(slide);
    const view: SlideView = {
      type: "question", text: slide.showText || host || !this.led ? slide.text : null,
      points: slide.points, many: !slide.typed && right.length > 1, typed: slide.typed,
    };
    if (slide.explanation && role === "player") view.explains = true;
    const letters = slide.typed ? 0 : Math.max(...(["ro", "en"] as const).map((lang) => slide.options.reduce((sum, o) => sum + o.text[lang].length, 0)));
    if (letters > WORDY && role === "player") view.wordy = letters;
    if (media && (media.kind === "picture" || phase === "watch")) view.media = media;
    // Where players write the answer the options are the right ones, which nobody is told before it closes.
    if (slide.typed ? closed : host || (phase !== "ready" && phase !== "watch")) view.options = slide.options.map((o) => o.text);
    else if (phase === "open") view.options = [];
    if (closed) { // before that not even the host is told: they may play too, or their screen be seen
      view.correct = right;
      view.reference = slide.reference;
      view.explanation = slide.explanation;
    } else if (host) view.correct = []; // none told yet: a host's page that was open before this rule came reads it all the same
    if ((host || closed || (role === "player" && phase === "open")) && !isOwnNumber(slide.id ?? "")) view.id = slide.id;
    if (host) view.aloud = !slide.showText;
    if (closed && !(role === "player" && this.alone)) {
      view.counts = (slide.typed ? KINDS_OF[slide.typed] : slide.options).map(() => 0);
      for (const a of this.answers.values()) for (const n of columnsOf(slide, a)) view.counts[n]!++;
    }
    return view;
  }

  /** Whether there is nobody to compare with: `me`, or the only one there is for a host or a big screen, plays against no other player, or no other team. Whoever said that they leave, or has been away for longer than a while, is not one, unless the game had ended. */
  private solo(now: number, me?: Player): boolean {
    if (this.alone) return true;
    const { phase, since } = this.state, end = phase === "podium" ? Math.min(now, since) : now;
    const there = (p: Player) => p.robot !== undefined || (!(p.gone! <= end) && (!p.left || end - p.left < KEPT_MS));
    // The first two that are found are enough: in a full game each of hundreds of phones asks.
    if (me?.watches) me = undefined; // who watches has no place to tell, and is nobody's rival
    const teams = new Set<number | undefined>(me && this.state.teams ? [me.team] : []);
    let shown = 0;
    for (const p of this.players.values()) {
      if (p === me || p.watches || !there(p)) continue;
      if (this.state.teams) teams.add(p.team);
      else if (!p.hidden) shown++;
      if (teams.size > 1 || shown > (me ? 0 : 1)) return false;
    }
    return true;
  }

  /** The leaderboard as it stands, whenever a player asks in the middle of a game. The points of a question are in it only once it is over. */
  places(id: string, now: number): Places | null {
    const { phase, teams } = this.state, me = this.players.get(id);
    if (phase === "lobby" || phase === "podium" || teams || !me || this.solo(now, me)) return null;
    const order = this.order().filter((p) => !p.hidden && !p.watches);
    return { t: "places", top: order.slice(0, NAMES).map(rankedOf), more: Math.max(0, order.length - NAMES) };
  }

  /** Who chose what, once the question is over: to `id`, one of the players, who comes first wherever they are. With hundreds of them each option names only some. */
  chosen(id: string, here: ReadonlySet<string>): Chosen | null {
    const { phase, index } = this.state, slide = this.slide;
    if ((phase !== "reveal" && phase !== "board") || slide?.type !== "question" || this.alone || !this.players.has(id)) return null;
    const order = this.order().filter((p) => p.result && (p.result.answered || here.has(p.id) || p.robot !== undefined));
    const some = (all: Player[]): Some => {
      const mine = all.filter((p) => p.id === id), others = all.filter((p) => p.id !== id && !p.hidden), told = others.slice(0, NAMES);
      return { names: [...mine, ...told].map(({ id, name }) => ({ id, name })), more: others.length - told.length, unnamed: all.length - mine.length - others.length };
    };
    return { t: "chosen", index, options: (slide.typed ? KINDS_OF[slide.typed] : slide.options).map((_, n) => some(order.filter((p) => { const a = this.answers.get(p.id); return a && columnsOf(slide, a).includes(n); }))), none: some(order.filter((p) => !p.result!.answered)) };
  }

  /** The questions stand in another order now than the one that was kept. */
  turned = false;
  /** Alone, after two misses in a row, the easiest of those that are left comes next: nobody likes to lose three times. */
  private easier(index: number) {
    const { slides, ease } = this.state, [player] = this.players.values(), next = slides[index];
    if (!this.alone || !ease || !isRandom(this.state.quizId ?? "") || (player?.misses ?? 0) < 2 || next?.type !== "question") return;
    player!.misses = 0;
    const of = (s: Slide) => (s.type === "question" && s.id && ease[s.id]) || 0, at = slides.reduce((best, s, i) => (i > index && s.type === "question" && of(s) > of(slides[best]!) ? i : best), index);
    if (at === index) return;
    slides.splice(index, 0, ...slides.splice(at, 1));
    this.turned = true;
  }

  private show(index: number, now: number): void {
    // The leaderboard was just seen: the next one tells what changed since.
    if (this.state.phase === "board") {
      for (const p of this.players.values()) Object.assign(p, { before: p.rank, from: p.score });
      this.teams?.remember();
    }
    this.easier(index);
    const slide = this.state.slides[index];
    this.answers.clear();
    if (!slide) return this.go("podium", now);
    this.state.index = index;
    this.state.started ??= now;
    this.state.closesAt = this.state.opensAt = 0;
    if (slide.type === "info") return this.go("info", now);
    if (this.file()?.kind === "video") return this.go("watch", now);
    if (slide.type === "video") return this.show(index + 1, now); // nothing to show
    this.ask(now);
  }

  /** The question alone, before its answers. */
  private ask(now: number) {
    const slide = this.slide;
    if (slide?.type !== "question") return;
    // A question read aloud waits for the host; one that is shown opens by itself.
    this.state.opensAt = slide.showText || !this.led || this.flows ? now + this.readyMs : 0;
    this.go("ready", now);
  }

  private get readyMs() {
    return (this.state.battle ? (this.peopleAnswer ? DUEL_READY_MS : ROBOTS_READY_MS) : this.alone ? ALONE_READY_MS : READY_MS) + (this.file()?.kind === "picture" ? LOOK_MS : 0);
  }

  private open(now: number) {
    const slide = this.slide;
    if (slide?.type !== "question") return;
    const { battle } = this, whole = secondsFor(slide, this.langs, slide.id ? this.state.ease?.[slide.id] : undefined), seconds = battle && slide.typed === "number" && !slide.seconds ? Math.min(NUMBER_S, whole) : whole;
    this.state.opensAt = now + LEAD_MS;
    this.state.closesAt = this.state.opensAt + seconds * 1000;
    if (battle) {
      // When each robot will have answered: the others see that, as they see it of people. Where no person answers, nobody waits any longer.
      const those = [...this.players.values()].filter((p) => battle.answers(p)), robots = those.filter((p) => p.robot !== undefined), alone = those.every((p) => p.robot !== undefined || p.left || p.gone !== undefined);
      const most = alone ? Math.min(ROBOTS_MS, seconds * 1000) : seconds * 650, plans = robots.map((p) => [p.id, Math.round(most * (0.3 + 0.7 * Math.random()))] as const);
      battle.state.plans = Object.fromEntries(plans);
      if (alone) this.state.closesAt = this.state.opensAt + Math.max(ROBOTS_MS / 2, ...plans.map(([, ms]) => ms)) + 400;
    }
    this.go("open", now);
  }

  private go(phase: Phase, now: number) {
    if (!this.led || this.state.reading) this.state.held = false; // a pause there is for what is on now
    this.state.reading = undefined;
    // What a lobby waits for ends with it: a time left behind in the past would wake the room again and again.
    Object.assign(this.state, { phase, since: now, frozen: 0, robotsAt: 0, warmAll: false });
    this.time(now);
  }

  /** On: moves on by itself. Off waits for the host; in the middle of a game that is a pause, and the next one moves again. */
  setAuto(on: boolean, now: number, anew = false) {
    const { phase, opensAt } = this.state, slide = this.slide;
    const between = phase === "lobby" || phase === "podium";
    if (!this.led) {
      if (between && this.hosted) this.state.auto = on;
      return this.setHeld(!on, now, anew);
    }
    const { held, heldAt = 0, since } = this.state;
    const wasRead = on && held && heldAt >= since && this.reads; // paused at this very step, and not on the way from an earlier one
    if (on || between) this.state.auto = on;
    this.state.held = !on && !between;
    if (!held && this.state.held) this.state.heldAt = now;
    // A question already on the screen waits as well, and then has its whole moment again.
    if (phase === "ready" && slide?.type === "question" && slide.showText && on === !opensAt) Object.assign(this.state, on ? { opensAt: now + this.readyMs, since: now } : { opensAt: 0 });
    this.time(now);
    if (wasRead) this.state.movesAt = now;
  }

  /** While whoever leads shows everyone a verse a game that moves by itself waits, and goes on a moment after it is closed. Online nobody leads. */
  showsVerse(on: boolean, now: number) {
    const { state } = this;
    if (on === Boolean(state.reading) || (on && !(this.hosted && this.moves && state.movesAt))) return;
    state.reading = on || undefined;
    if (!on && !state.held) return; // let go on meanwhile
    state.held = on;
    if (on) Object.assign(state, { heldAt: now, movesAt: 0 });
    else if (state.phase === "reveal" || state.phase === "board") state.movesAt = this.moves ? now + AFTER_VERSE_MS : 0;
    else this.time(now); // the host went on with it open
  }

  /** What is on now is there to be read: whoever paused it goes on at once when they are done. */
  private get reads(): boolean {
    return ["reveal", "board", "map", "info"].includes(this.state.phase) && !this.picks;
  }

  /** With no host, a pause to read what is on now: the answer, the leaderboard or a slide. When it ends the game goes on at once, as they have read it; the phones only show the leaderboard first, where it is time for it. Online nobody stops the others. */
  private setHeld(held: boolean, now: number, anew: boolean) {
    const { phase, way } = this.state;
    if (way === "online" || this.steps || held === this.state.held || !this.reads) return; // it waits already
    this.state.held = held;
    if (!held && anew) return this.time(now); // it was no pause to read: a window lay over it
    this.state.movesAt = held ? 0 : now + (phase === "reveal" && this.ranks && !this.boards && !this.alone ? BOARD_AFTER_MS : 0);
  }

  /** In the lobby: everybody's phone goes to the warm-up, or back from it. */
  setWarmAll(on: boolean): boolean {
    if (this.state.phase !== "lobby" || !this.state.warmUp?.length || on === Boolean(this.state.warmAll)) return false;
    this.state.warmAll = on;
    return true;
  }

  /** After how many questions the leaderboard is shown, chosen in the lobby. Not a number: as often as usual. */
  setLeaderboard(every: number | undefined) {
    this.state.leaderboardEvery = every;
  }

  private get moves() {
    return !this.state.held && !this.steps;
  }

  private time(now: number) {
    // A question's own video is followed by the question, also where the host leads each step.
    const goes = this.moves || (this.state.phase === "watch" && this.slide?.type === "question" && !this.state.held);
    this.state.movesAt = goes && this.stay ? now + this.stay : 0;
  }

  /** How long what is shown now stays, before a game that moves by itself goes on; 0 where it does not, or has a clock of its own. */
  private get stay(): number {
    const { phase, opensAt } = this.state;
    const slide = this.slide;
    if (phase === "reveal" && this.state.battle) return (this.peopleAnswer ? DUEL_REVEAL_MS : ROBOTS_REVEAL_MS) + (slide?.type === "question" && slide.explanation ? Math.min(DUEL_READ_MS, readingMs([slide.explanation], this.langs)) : 0);
    if (phase === "reveal") return (this.alone ? this.aloneFor : REVEAL_MS) + (slide?.type === "question" && slide.explanation ? readingMs([slide.explanation], this.langs) : 0);
    if (phase === "board") return BOARD_MS;
    if (phase === "map") return this.battle!.stay;
    if (phase === "watch") return (this.file()?.seconds ?? 0) * 1000 + WATCH_MORE_MS;
    if (phase === "info" && slide?.type === "info") return Math.min(AT_MOST_MS, READ_MS + readingMs([slide.text, slide.body], this.langs));
    if (phase === "ready" && !opensAt && slide) return Math.min(AT_MOST_MS, READ_MS + 1.4 * readingMs([slide.text], this.langs)); // the host reads it aloud, which takes longer
    return 0;
  }

  private get aloneFor(): number {
    const slide = this.slide, [player] = this.players.values();
    if (player?.result?.right || slide?.type !== "question") return ALONE_RIGHT_MS;
    return ALONE_WRONG_MS + readingMs(slide.options.filter((o) => o.correct).map((o) => o.text), this.langs);
  }

  private sorted: Player[] | null = null;
  /** Kept until somebody's rank changes: hundreds may ask for a leaderboard in the same moment. */
  private order(): readonly Player[] {
    if (this.sorted?.length !== this.players.size) this.sorted = [...this.players.values()].sort((a, b) => a.rank - b.rank);
    return this.sorted!;
  }

  /** The same points, the same place; the next one down counts everyone ahead: 1, 2, 2, 4. Whoever is hidden takes no place from the others. */
  private rank() {
    this.sorted = null;
    const order = [...this.players.values()].sort((a, b) => Number(a.watches ?? 0) - Number(b.watches ?? 0) || b.score - a.score); // who only watches comes after them all, and takes no place
    let ahead = 0;
    order.forEach((p, i) => {
      p.rank = i && !p.watches && order[i - 1]!.score === p.score ? order[i - 1]!.rank : ahead + 1;
      if (!p.hidden && !p.watches) ahead++;
    });
    return order;
  }
}

const questionsOf = (some: readonly Slide[]) => some.filter((s) => s.type === "question").length;
const correct = (q: Extract<Slide, { type: "question" }>) => q.options.flatMap((o, i) => (o.correct ? [i] : []));
/** What makes a question the same one: its id or, where it has none, its words. */
const keyOf = (q: Question) => q.id ?? `${q.text.ro}|${q.text.en}`;
/** Where an answer is counted: at each option it chose or, for one they wrote, by how good it is. */
const columnsOf = (q: Question, a: Answer) => (q.typed ? [kindOf(q.typed, a.good ?? 0)] : a.choice);
const rankedOf = (p: Player): Ranked => ({ id: p.id, name: p.name, score: p.score, rank: p.rank, gained: p.score - (p.from ?? 0), before: p.before });
