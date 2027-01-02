import { describe, expect, test } from "bun:test";
import { FREE, type BattleView, sizeOf } from "../src/shared/battle";
import { NEAR } from "../src/shared/near";
import { type View, type Way, isRobot } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";
import { INTRO_MS, PICK_MS, sidesFor } from "../src/worker/battle";
import { GRACE_MS, Game } from "../src/worker/game";

/** A battle for a map: sides, what the winners of a question take, and what is told to whom. */
const t = (s: string) => ({ ro: s, en: s });
const ask = (n: number): Slide => ({ type: "question", text: t(`Question ${n}`), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] });
const make = (way: Way = "friends", questions = 12, auto = true) => Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: Array.from({ length: questions }, (_, i) => ask(i)), auto }, 0, way, false, "RO");
const people = (game: Game, ...names: string[]) => new Set(names.map((n) => (game.join(n, n, "secret", new Set(), 0), n)));
const ALL = ["ana", "dan", "eva", "ion"];
/** Its own clock alone, up to this phase. */
const until = (game: Game, phase: string) => {
  for (let steps = 0; steps < 200 && game.state.phase !== phase; steps++) {
    expect(game.due).toBeGreaterThan(0);
    game.tick(game.due!);
  }
  expect(game.state.phase).toBe(phase as never);
};
/** The next question: who is right, the first one the fastest. Up to the map after it. */
const play = (game: Game, ...right: string[]) => {
  until(game, "open");
  right.forEach((who, i) => expect(game.answer(who, game.state.index, [0], game.state.opensAt + 1000 + 2000 * i)).toBe(true));
  for (const p of game.players.values()) if (p.robot === undefined && !right.includes(p.id)) game.answer(p.id, game.state.index, [1], game.state.opensAt + 1000);
  until(game, "map");
};
const told = (game: Game, id?: string, role: "player" | "screen" | "host" = "player"): View => game.view(role, game.state.since, new Set(game.players.keys()), id);
const battle = (view: View): BattleView => view.battle!;

describe("the sides", () => {
  test("somebody alone plays against two robots, and the whole game goes by itself to its end", () => {
    for (let n = 0; n < 20; n++) {
      const game = make("alone");
      people(game, "me");
      game.next("lobby", -1, 0);
      expect(game.state.phase).toBe("map");
      expect(game.due).toBe(INTRO_MS);
      expect([...game.players.values()].map(isRobot)).toEqual([false, true, true]);
      expect([...game.players.values()].map((p) => p.team)).toEqual([0, 1, 2]);
      expect(battle(told(game, "me")).robots).toEqual([1, 2]); // the map shows the sign of one beside their names
      until(game, "podium");
      const { land } = battle(told(game, "me")), teams = told(game, "me").teams!;
      expect(teams.map((team) => team.score)).toEqual([0, 1, 2].map((side) => sizeOf(land!.owners, side)).sort((a, b) => b - a));
      expect(teams[0]!.rank).toBe(1);
    }
  });

  test("up to four people play each for themselves, and more in teams, as even as they go", () => {
    expect([1, 2, 3, 4, 5, 6, 12, 39, 40, 300].map(sidesFor)).toEqual([1, 2, 3, 4, 2, 3, 3, 3, 4, 4]);
    for (const names of [ALL.slice(0, 2), ALL]) {
      const game = make();
      people(game, ...names);
      game.next("lobby", -1, 0);
      expect(told(game, "ana").teamNames).toEqual(Object.fromEntries(names.map((name, side) => [side, name])));
      expect([battle(told(game, "ana")).alone, battle(told(game, "ana")).robots]).toEqual([true, undefined]);
    }
    const game = make();
    people(game, ...Array.from({ length: 8 }, (_, i) => `p${i}`));
    game.next("lobby", -1, 0);
    expect(told(game, "p0").teams!.map((team) => team.size).sort()).toEqual([2, 3, 3]);
    expect(battle(told(game, "p0")).alone).toBeUndefined();
  });

  test("the host's own teams stay, unless one of them has nobody", () => {
    const game = make("hall");
    people(game, ...ALL);
    game.setTeams(2, 0);
    const before = [...game.players.values()].map((p) => p.team);
    game.next("lobby", -1, 0);
    expect([...game.players.values()].map((p) => p.team)).toEqual(before);
    const few = make("hall");
    people(few, "ana", "dan");
    few.setTeams(4, 0);
    few.next("lobby", -1, 0);
    expect(told(few, "ana").teamNames).toEqual({ 0: "ana", 1: "dan" });
  });

  test("who comes later has no side and chooses nothing: the robots stay, and in the next game there is a side for each", () => {
    const game = make();
    people(game, "ana");
    game.next("lobby", -1, 0);
    play(game, "ana");
    const before = structuredClone(game.state.battle);
    people(game, "dan");
    expect([...game.players.values()].filter(isRobot)).toHaveLength(2);
    expect(game.state.battle).toEqual(before);
    const { pick } = game.state.battle!;
    expect([game.take("dan", pick!.from[0]!, pick!.since), game.allTook(new Set(["ana", "dan"]), pick!.since)]).toEqual([false, false]);
    expect(told(game, "dan").battle!.pick!.from).toBeUndefined(); // it shows what happens, as to whoever is not choosing
    expect(game.take("ana", pick!.from[0]!, pick!.since)).toBe(true);
    expect(game.allTook(new Set(["ana", "dan"]), pick!.since)).toBe(true); // nobody waits for who watches
    game.finish(0);
    game.again(0);
    game.next("lobby", -1, 0);
    expect(Object.values(told(game, "dan").teamNames!).sort()).toEqual(["ana", "dan"]);
  });
});

test("a robot that is called as the person who comes gets another name, on the map too", () => {
  for (const which of [0, 1]) {
    const game = make();
    people(game, "ana");
    game.next("lobby", -1, 0);
    const name = [...game.players.values()].filter(isRobot)[which]!.name;
    people(game, name);
    const now = Object.values(told(game, "ana").teamNames!), left = [...game.players.values()].filter(isRobot);
    expect([now.filter((one) => one === name).length, new Set(now).size, left.length, left.every((robot) => now.includes(robot.name))]).toEqual([0, 3, 2, true]); // who came late watches: both robots play on
    const { robots } = battle(told(game, "ana"));
    expect(robots!.map((n) => told(game, "ana").teamNames![n])).toEqual(left.map((robot) => robot.name)); // and no person has the sign of one
  }
});

describe("after a question", () => {
  test("the best one chooses a region beside theirs, and it is theirs at once", () => {
    const game = make();
    people(game, ...ALL.slice(0, 3));
    game.next("lobby", -1, 0);
    play(game, "dan", "ana");
    const mine = battle(told(game, "dan")), { owners } = mine.land!, { pick } = mine;
    expect(pick).toMatchObject({ side: 1, left: 1, until: game.state.since + PICK_MS });
    expect(pick!.from!.every((r) => owners[r] === FREE && NEAR.RO[r]!.some((x) => owners[x] === 1))).toBe(true);
    expect(battle(told(game, "ana")).pick).toEqual({ side: 1, left: 1, since: pick!.since, until: pick!.until });

    const [region] = pick!.from!, now = game.state.since + 1500, here = new Set(ALL);
    expect(game.take("ana", region!, now)).toBe(false); // not hers to choose
    expect(game.take("dan", owners.indexOf(0), now)).toBe(false); // nor any that he likes
    expect(game.next("map", 0, now)).toBe(false); // and nobody presses past him
    expect(game.allTook(here, now)).toBe(false);
    expect(game.take("dan", region!, now)).toBe(true);
    expect(game.allTook(here, now)).toBe(true);
    for (const who of ["ana", "dan"]) {
      expect(battle(told(game, who)).land!.owners[region!]).toBe(1);
      expect(battle(told(game, who)).took).toEqual([{ region: region!, side: 1, from: FREE }]);
    }
    until(game, "ready");
    expect(game.state.index).toBe(1);
  });

  test("who doesn't choose holds up nobody: after a few seconds the game does it for them", () => {
    const game = make();
    people(game, "ana", "dan");
    game.next("lobby", -1, 0);
    play(game, "ana");
    const at = game.state.since, { from } = battle(told(game, "ana")).pick!;
    expect(game.due).toBe(at + PICK_MS + GRACE_MS);
    game.tick(game.due!);
    const [taken] = battle(told(game, "dan")).took!;
    expect(taken!.side).toBe(0);
    expect(from).toContain(taken!.region);
  });

  test("in a team most of them decide, and it waits only for those who are there", () => {
    const game = make("hall");
    people(game, ...Array.from({ length: 9 }, (_, i) => `p${i}`));
    game.setTeams(3, 0);
    game.next("lobby", -1, 0);
    const [a, b, c] = [...game.players.values()].filter((p) => p.team === 0).map((p) => p.id) as [string, string, string];
    play(game, a, b, c);
    const [one, two] = battle(told(game, a)).pick!.from! as [number, number], here = new Set(game.players.keys());
    game.take(a, two, game.state.since + 10);
    game.take(b, one, game.state.since + 20);
    game.take(b, two, game.state.since + 30); // changed their mind
    expect(battle(told(game, b)).pick!.mine).toBe(two);
    game.take(c, one, game.state.since + 40);
    here.delete(c);
    expect(game.allTook(here, game.state.since + 50)).toBe(true);
    expect(battle(told(game, a)).took![0]!.region).toBe(two);
  });

  test("a big team wins nothing by its size: what counts is how well they did on average", () => {
    const game = make("hall");
    people(game, ...Array.from({ length: 6 }, (_, i) => `p${i}`));
    game.setTeams(2, 0);
    [...game.players.keys()].forEach((id, i) => game.move(id, i < 5 ? 0 : 1, 0));
    game.next("lobby", -1, 0);
    play(game, "p0", "p1", "p2", "p5");
    expect(battle(told(game, "p5")).pick!.side).toBe(1);
  });

  test("where a number is typed, the closest one wins the region, also when nobody knew it", () => {
    const game = make();
    game.state.slides.forEach((s) => Object.assign(s, { typed: "number", options: [{ text: t("40"), correct: true }] }));
    people(game, "ana", "dan");
    game.next("lobby", -1, 0);
    until(game, "open");
    expect(game.answer("ana", 0, "12", game.state.opensAt + 500)).toBe(true);
    expect(game.answer("dan", 0, "38", game.state.opensAt + 9000)).toBe(true);
    until(game, "map");
    expect(battle(told(game, "dan")).pick!.side).toBe(game.players.get("dan")!.team!);
  });

  test("nobody was right: the map stays as it is", () => {
    const game = make();
    people(game, "ana", "dan");
    game.next("lobby", -1, 0);
    const { owners } = battle(told(game, "ana")).land!;
    play(game);
    expect(battle(told(game, "ana"))).toMatchObject({ took: [], land: { owners } });
    expect(battle(told(game, "ana")).pick).toBeUndefined();
    until(game, "ready");
  });

  test("where the host takes each step the map waits for them, but not the choosing", () => {
    const game = make("hall", 12, false);
    people(game, "ana", "dan");
    game.next("lobby", -1, 0);
    expect([game.due, told(game, undefined, "host").next]).toEqual([null, "slide"]);
    game.next("map", -1, 10);
    game.tick(game.due!);
    game.answer("ana", 0, [0], game.state.opensAt + 10);
    game.tick(game.due!);
    expect(told(game, undefined, "host").next).toBe("map");
    game.next("reveal", 0, game.state.since + 10);
    expect(told(game, undefined, "host").next).toBeNull();
    game.tick(game.due!);
    expect([game.due, told(game, undefined, "host").next]).toEqual([null, "slide"]);
  });

  test("alone, the time to choose stands still with the game", () => {
    const game = make("alone");
    people(game, "me");
    game.next("lobby", -1, 0);
    do play(game, "me"); while (game.state.battle!.pick?.side !== 0 && game.state.index < 9);
    const { until: end } = game.state.battle!.pick!;
    game.pause(end - 1000);
    expect(game.due).toBeNull();
    expect(game.take("me", game.state.battle!.pick!.from[0]!, end)).toBe(false);
    game.resume(end + 60_000);
    expect(game.due).toBe(end + 61_000 + GRACE_MS);
  });
});

describe("the end", () => {
  /** Up to the last question, which ana wins. */
  const last = () => {
    const game = make("friends", 10);
    people(game, "ana", "dan");
    game.next("lobby", -1, 0);
    for (let n = 0; n < 9; n++) play(game, n % 2 ? "ana" : "dan"), until(game, "ready");
    const before = battle(told(game, "dan")).land!.owners;
    play(game, "ana");
    return { game, before };
  };

  test("the last question brings two regions, and the others are told only at the end by whom", () => {
    const { game, before } = last();
    for (const left of [2, 1]) {
      expect(battle(told(game, "ana")).pick).toMatchObject({ side: 0, left });
      for (const view of [told(game, "dan"), told(game, undefined, "screen"), told(game, undefined, "host")]) {
        expect(battle(view)).toMatchObject({ secret: true, took: [], land: { owners: before } });
        expect(battle(view).pick).not.toHaveProperty("side");
        expect(view.teams!.map((team) => [team.n, team.score]).sort()).toEqual([0, 1].map((side) => [side, sizeOf(before, side)]));
      }
      game.tick(game.due!);
    }
    expect(battle(told(game, "ana")).took!.length).toBe(2);
    expect(battle(told(game, "dan"))).toMatchObject({ secret: true, took: [], land: { owners: before } });
    until(game, "podium");
    const { land, took } = battle(told(game, "dan"));
    expect(took!.length).toBe(2);
    expect(took!.every(({ region, side }) => side === 0 && land!.owners[region] === 0)).toBe(true);
    expect(told(game, "dan").top).toBeUndefined();
  });

  test("the most regions win, whoever has more points; with as many, the points decide", () => {
    const { game } = last();
    until(game, "podium");
    const [ana, dan] = ["ana", "dan"].map((id) => game.players.get(id)!), { land } = game.state.battle!;
    dan!.score = 99_999;
    ana!.score = 10;
    land!.owners.fill(0);
    land!.owners.fill(1, 0, 9);
    expect(told(game, "dan").teams!.map((team) => [team.n, team.score, team.rank])).toEqual([[0, 11, 1], [1, 9, 2]]);
    land!.owners.fill(1, 0, 10);
    expect(told(game, "dan").teams!.map((team) => [team.n, team.rank])).toEqual([[1, 1], [0, 2]]);
  });

  test("the same people play again on a new map, without the robots; a short quiz is played for points", () => {
    const game = make();
    people(game, "ana");
    game.next("lobby", -1, 0);
    until(game, "podium");
    game.again(game.state.since);
    expect([game.players.size, game.state.teams, game.state.battle]).toEqual([1, undefined, { country: "RO" }]);
    people(game, "dan");
    game.next("lobby", -1, game.state.since);
    expect(Object.values(told(game, "ana").teamNames!)).toEqual(["ana", "dan"]);
    game.finish(game.state.since);
    game.again(game.state.since, { slides: [ask(1), ask(2)] });
    expect(game.state.battle).toBeUndefined();
  });
});

test("before the start the host may change the country, or play for points; never for a map with too few questions", () => {
  const game = make("hall");
  expect(game.setBattle("HU")).toBe(true);
  expect(battle(told(game, undefined, "host"))).toEqual({ country: "HU" });
  expect(game.setLimit(3)).toBe(false); // teams that the players make are too many for a map
  expect(game.setBattle(null)).toBe(true);
  expect(told(game, undefined, "host").battle).toBeUndefined();
  const short = make("hall", 9);
  short.setBattle(null);
  expect(short.setBattle("RO")).toBe(false);
  people(game, "ana");
  game.next("lobby", -1, 0);
  expect(game.setBattle("RO")).toBe(false);
});
