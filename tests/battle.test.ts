import { describe, expect, test } from "bun:test";
import { COUNTRIES, type Country, FREE, type BattleView, worthOf } from "../src/shared/battle";
import { NARROW, NEAR } from "../src/shared/near";
import { type View, type Way, isRobot } from "../src/shared/protocol";
import type { Question } from "../src/shared/quiz";
import { PICK_MS, sidesFor } from "../src/worker/battle";
import { GRACE_MS, Game } from "../src/worker/game";

/** A battle for a map, as in ConQUIZtador: bases, free land, the war, towers, what is asked when, and what is told to whom. */
const t = (s: string) => ({ ro: s, en: s });
const ask = (id: string): Question => ({ type: "question", id, text: t(`Question ${id}`), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] });
const count = (id: string): Question => ({ ...ask(id), typed: "number", options: [{ text: t("40"), correct: true }] });
const some = (n: number, make: (id: string) => Question, name: string) => Array.from({ length: n }, (_, i) => make(`${name}-${i}`));
/** `quiz`: how many questions of its own it has. More are brought as it asks for them, as the room does. */
const make = (way: Way = "friends", { quiz = 2, auto = true, country = "RO" }: { quiz?: number; auto?: boolean; country?: Country } = {}) => brought(Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: some(quiz, ask, "own"), auto }, 0, way, false, country));
let made = 0;
const brought = (game: Game) => {
  const { needs } = game;
  if (needs) game.stock({ choice: some(needs.choice, ask, `more-${++made}`), number: some(needs.number, count, `number-${++made}`) });
  return game;
};
const people = (game: Game, ...names: string[]) => names.forEach((n) => void expect(game.join(n, n, "secret", new Set(), 0)).toHaveProperty("id", n));
const ALL = ["ana", "dan", "eva", "ion"];
const told = (game: Game, id?: string, role: "player" | "screen" | "host" = "player"): View => game.view(role, game.state.since, new Set(game.players.keys()), id);
const battle = (view: View): BattleView => view.battle!;
const its = (game: Game) => game.state.battle!;
const here = (game: Game) => new Set(game.players.keys());
const sideOf = (game: Game, id: string) => game.players.get(id)!.team!;
const points = (game: Game) => Object.fromEntries(told(game, undefined, "screen").teams!.map((team) => [team.n, team.score]));
/** One step, when it is due. Nobody presses, chooses or answers. */
const step = (game: Game) => {
  brought(game);
  expect(game.due).toBeGreaterThan(0);
  expect(game.tick(game.due!)).toBe(true);
};
const until = (game: Game, so: (game: Game) => unknown) => {
  for (let n = 0; n < 3000 && !so(game); n++) step(game);
  expect(Boolean(so(game))).toBe(true);
};
/** Whoever may choose now takes this region, or the first of them. */
const take = (game: Game, region = its(game).pick!.from[0]!) => {
  const { side, since } = its(game).pick!, now = since + 1000;
  for (const p of game.players.values()) if (p.team === side && p.robot === undefined) expect(game.take(p.id, region, now)).toBe(true);
  expect(game.allTook(here(game), now)).toBe(true);
  return region;
};
/** The question that is on: who knows it, or what number each says, one after another. The others are wrong, or far off. */
const answer = (game: Game, said: Record<string, boolean | number> = {}) => {
  until(game, ({ state }) => state.phase === "open");
  const { index, opensAt, battle } = game.state, { typed } = game.slide as Question, names = Object.keys(said);
  for (const p of game.players.values()) {
    if (p.robot !== undefined || !battle!.fight!.sides.includes(p.team!)) continue;
    const its = said[p.id] ?? false, at = opensAt + 1000 + 500 * (names.indexOf(p.id) + 1 || 9);
    expect(game.answer(p.id, index, typed ? String(typeof its === "number" ? its : its ? 40 : 1) : [its ? 0 : 1], at)).toBe(true);
  }
  game.close(opensAt + 8000);
  expect(game.state.phase).toBe("reveal");
};
const begins = (game: Game, ...names: string[]) => (people(game, ...names), game.next("lobby", -1, 0), game);
/** Everybody has a base, and the land is shared out without a question: the war begins. */
const war = (game: Game, ...names: string[]) => {
  begins(game, ...names);
  until(game, () => its(game).stage === "war" && its(game).pick);
  return game;
};
/** So that whoever's turn it is attacks this side's land, or its base: all of it lies beside them. */
const beside = (game: Game, whose: number, base = false) => {
  const { land, pick } = its(game), region = land!.owners.findIndex((owner, r) => owner === whose && (land!.bases[r] === whose) === base);
  if (!pick!.from.includes(region)) pick!.from.push(region);
  return region;
};

describe("the sides", () => {
  test("up to four people play each for themselves, somebody alone against two robots, and more in teams, as even as they go", () => {
    expect([1, 2, 3, 4, 5, 6, 12, 39, 40, 300].map(sidesFor)).toEqual([1, 2, 3, 4, 2, 3, 3, 3, 4, 4]);
    const alone = begins(make("alone"), "me");
    expect([...alone.players.values()].map((p) => [isRobot(p), p.team])).toEqual([[false, 0], [true, 1], [true, 2]]);
    expect(battle(told(alone, "me")).robots).toEqual([1, 2]); // the map shows the sign of one beside their names
    for (const names of [ALL.slice(0, 2), ALL]) {
      const game = begins(make(), ...names);
      expect(told(game, "ana").teamNames).toEqual(Object.fromEntries(names.map((name, side) => [side, name])));
      expect([battle(told(game, "ana")).alone, battle(told(game, "ana")).robots]).toEqual([true, undefined]);
    }
    const game = begins(make(), ...Array.from({ length: 8 }, (_, i) => `p${i}`));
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
    const game = begins(make(), "ana");
    until(game, () => its(game).pick?.side === game.players.get("ana")!.team);
    const before = structuredClone(its(game));
    people(game, "dan");
    expect([...game.players.values()].filter(isRobot)).toHaveLength(2);
    expect([its(game), game.players.get("dan")!.team]).toEqual([before, undefined]);
    const { from, since } = its(game).pick!;
    expect([game.take("dan", from[0]!, since + 100), game.allTook(new Set(["ana", "dan"]), since + 100)]).toEqual([false, false]);
    expect(battle(told(game, "dan")).pick!.from).toBeUndefined(); // it shows what happens, as to whoever is not choosing
    expect(game.take("ana", from[0]!, since + 100)).toBe(true);
    expect(game.allTook(new Set(["ana", "dan"]), since + 100)).toBe(true); // nobody waits for who watches
    until(game, () => game.state.phase === "open");
    expect([game.answer("dan", game.state.index, [0], game.state.opensAt + 500), told(game, "dan").me!.watches]).toEqual([false, true]);
    until(game, () => game.state.phase === "reveal"); // and it comes to its end with somebody who answers nothing
    until(game, () => game.state.phase === "podium");
    expect(told(game, "dan").me).toMatchObject({ watches: true, score: 0, team: undefined });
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

describe("the bases", () => {
  test("none is offered where its towers would be too small to see, and all four sides still find a place", () => {
    for (const country of COUNTRIES) {
      const game = begins(make("friends", { country }), ...ALL.slice(0, 4)), offered: number[] = [];
      for (let i = 0; i < 4; i++) { until(game, () => its(game).pick); offered.push(...its(game).pick!.from); take(game); }
      expect([country, offered.filter((r) => NARROW[country]?.includes(r)), its(game).land!.bases.filter((base) => base !== FREE).length]).toEqual([country, [], 4]);
    }
  });
  test("the map is empty at first; each in turn chooses where theirs stands, never beside another, and it has three towers", () => {
    const game = begins(make(), ...ALL.slice(0, 3)), { order } = its(game);
    expect(game.state.phase).toBe("map");
    expect(battle(told(game, "ana")).land!.owners.every((owner) => owner === FREE)).toBe(true);
    expect(points(game)).toEqual({ 0: 0, 1: 0, 2: 0 });
    const bases: number[] = [];
    for (const side of order!) {
      until(game, () => its(game).pick);
      expect(its(game).pick).toMatchObject({ side, until: game.state.since + PICK_MS });
      expect(its(game).pick!.from.some((r) => bases.includes(r) || NEAR.RO[r]!.some((x) => bases.includes(x)))).toBe(false);
      bases.push(take(game));
      const { land } = battle(told(game, "ana"));
      expect([land!.bases[bases.at(-1)!], land!.towers[side], points(game)[side]]).toEqual([side, 3, 1000]);
    }
  });

  test("only whose turn it is may choose, only what they may, and is told what that is; nobody presses past them", () => {
    const game = begins(make(), "ana", "dan");
    until(game, () => its(game).pick);
    const { side, from, since } = its(game).pick!, [mine, other] = sideOf(game, "ana") === side ? ["ana", "dan"] as const : ["dan", "ana"] as const, now = since + 500;
    expect(battle(told(game, mine)).pick!.from).toEqual(from);
    for (const view of [told(game, other), told(game, undefined, "screen"), told(game, undefined, "host")]) expect(battle(view).pick).toEqual({ side, since, until: since + PICK_MS });
    expect([game.take(other, from[0]!, now), game.take(mine, -1, now), game.take(mine, 99, now), game.next("map", -1, now)]).toEqual([false, false, false, false]);
    expect(game.take(mine, from[0]!, now)).toBe(true);
    expect(game.allTook(here(game), now)).toBe(true);
    expect(battle(told(game, other)).news).toEqual([{ what: "base", side, region: from[0]! }]);
  });

  test("who doesn't choose holds up nobody: after ten seconds the game does it for them", () => {
    const game = begins(make(), "ana", "dan");
    until(game, () => its(game).pick);
    const { side, from } = its(game).pick!;
    expect(game.due).toBe(game.state.since + PICK_MS + GRACE_MS);
    step(game);
    expect(from).toContain(its(game).land!.bases.indexOf(side));
  });
});

describe("free land", () => {
  const claims = (...names: string[]) => {
    const game = begins(make(), ...names);
    until(game, () => its(game).stage === "claim" && its(game).pick);
    return game;
  };

  test("each marks a region beside their own, no two the same; all get one question, and whoever is right has it, for 200", () => {
    const game = claims("ana", "dan", "eva"), marks: Record<number, number> = {};
    for (let n = 0; n < 3; n++) {
      until(game, () => its(game).pick);
      const { side, from } = its(game).pick!;
      expect(from.some((r) => Object.values(marks).includes(r) || its(game).land!.owners[r] !== FREE)).toBe(false);
      marks[side] = take(game);
    }
    expect(battle(told(game, "eva")).marks).toEqual(marks);
    answer(game, { ana: true, eva: true });
    expect(battle(told(game, "dan")).fight!.why).toBe("claim");
    expect(game.slide).toMatchObject({ options: [{}, {}] }); // one of those to choose from
    const was = points(game);
    step(game);
    const [ana, dan, eva] = ["ana", "dan", "eva"].map((id) => sideOf(game, id)) as [number, number, number], now = its(game).land!;
    expect([now.owners[marks[ana]!], now.owners[marks[dan]!], now.owners[marks[eva]!]]).toEqual([ana, FREE, eva]);
    expect(points(game)).toEqual({ [ana]: was[ana]! + 200, [dan]: was[dan]!, [eva]: was[eva]! + 200 });
    expect(battle(told(game, "dan")).marks).toBeUndefined();
  });

  test("what another one has marked already is nobody else's to choose, also beside their own base", () => {
    const game = claims("ana", "dan"), { side } = its(game).pick!, other = 1 - side, { owners, bases } = its(game).land!, wanted = NEAR.RO[bases.indexOf(other)]!.find((r) => owners[r] === FREE)!;
    its(game).pick!.from.push(wanted);
    take(game, wanted);
    until(game, () => its(game).pick?.side === other);
    expect([its(game).pick!.from.length > 0, its(game).pick!.from.includes(wanted)]).toEqual([true, false]);
  });

  test("what is left goes by a number: the closest takes two while much is left, and the second one; who was as close but faster comes first", () => {
    const game = claims("ana", "dan", "eva");
    until(game, () => its(game).stage === "share" && its(game).fight);
    const was = points(game), free = () => its(game).land!.owners.filter((owner) => owner === FREE).length, before = free();
    expect(before).toBeGreaterThanOrEqual(4);
    answer(game, { dan: 42, ana: 38, eva: 90 }); // both two away, and dan sooner
    expect((game.slide as Question).typed).toBe("number");
    const [ana, dan] = [sideOf(game, "ana"), sideOf(game, "dan")];
    expect(its(game).fight!.result!.map(({ side, off }) => [side, off])).toEqual([[dan, 2], [ana, 2], [sideOf(game, "eva"), 50]]);
    for (const side of [dan, dan, ana]) {
      until(game, () => its(game).pick);
      expect(its(game).pick!.side).toBe(side);
      take(game);
    }
    expect([free(), points(game)[dan], points(game)[ana]]).toEqual([before - 3, was[dan]! + 600, was[ana]! + 300]);
  });

  test("where nobody answers any more, the rest of the land is dealt out, and the war begins on a full map", () => {
    const game = claims("ana", "dan");
    until(game, () => its(game).stage === "war");
    expect(its(game).land!.owners).not.toContain(FREE);
  });
});

describe("the war", () => {
  const duel = (names = ["ana", "dan", "eva"]) => {
    const game = war(make(), ...names), attacker = its(game).pick!.side, [whose] = [0, 1, 2].filter((side) => side !== attacker && side < names.length) as [number], id = (side: number) => [...game.players.values()].find((p) => p.team === side)!.id;
    return { game, attacker, whose, a: id(attacker), d: id(whose), other: names.find((name) => name !== id(attacker) && name !== id(whose))!, was: points(game) };
  };

  test("only the two of them answer, and the third one looks on; whoever alone is right wins: a region for 400, or 100 for keeping it", () => {
    for (const won of [true, false]) {
      const { game, attacker, whose, a, d, other, was } = duel(), region = take(game, beside(game, whose)), worth = its(game).land!.worth[region]!;
      expect(battle(told(game, other)).news).toEqual([{ what: "attack", side: attacker, of: whose, region }]);
      until(game, ({ state }) => state.phase === "open");
      expect(game.answer(other, game.state.index, [0], game.state.opensAt + 100)).toBe(false);
      answer(game, { [won ? a : d]: true });
      expect([told(game, other).me!.result, told(game, other).me!.hits]).toMatchObject([{ watched: true, answered: false }, 0]);
      step(game);
      const now = points(game);
      expect([now[attacker]! - was[attacker]!, now[whose]! - was[whose]!]).toEqual(won ? [400, -worth] : [0, 100]);
      expect([its(game).land!.owners[region], its(game).land!.worth[region]]).toEqual(won ? [attacker, 400] : [whose, worth]);
    }
  });

  test("nobody right: all stays as it is. Both right: a number decides, and who is closer wins", () => {
    const none = duel();
    take(none.game, beside(none.game, none.whose));
    answer(none.game);
    step(none.game);
    expect(points(none.game)).toEqual(none.was);
    for (const [attack, defence] of [[41, 50], [50, 41], [39, 41], [41, 39]] as const) {
      const { game, attacker, whose, a, d, was } = duel();
      take(game, beside(game, whose));
      answer(game, { [a]: true, [d]: true });
      until(game, ({ state }) => state.phase === "open");
      expect([(game.slide as Question).typed, its(game).fight!.why, points(game)]).toEqual(["number", "tie", was]);
      answer(game, { [a]: attack, [d]: defence }); // as far off, and the attacker sooner: theirs
      step(game);
      const won = Math.abs(attack - 40) <= Math.abs(defence - 40);
      expect(points(game)[attacker]! - was[attacker]!).toBe(won ? 400 : 0);
      expect(won ? points(game)[whose]! < was[whose]! : points(game)[whose]! === was[whose]! + 100).toBe(true);
    }
  });

  test("a base falls tower by tower, in one attack or in more; with the last one all its land goes over, and its side is out", () => {
    const { game, attacker, whose, a, d } = duel(), base = take(game, beside(game, whose, true));
    its(game).bonus![whose] = 100; // for something that they kept before: it goes with the rest
    const was = points(game);
    for (const towers of [2, 1]) {
      answer(game, { [a]: true });
      step(game);
      expect([its(game).land!.towers[whose], its(game).news![0]!.what, points(game)]).toEqual([towers, "tower", was]);
    }
    answer(game, { [a]: true });
    step(game);
    expect(its(game).news).toEqual([{ what: "fell", side: attacker, of: whose, region: base }]);
    expect([its(game).land!.owners.includes(whose), its(game).land!.bases.includes(whose), its(game).out]).toEqual([false, false, [whose]]);
    expect(points(game)).toMatchObject({ [attacker]: was[attacker]! + worthOf({ ...its(game).land!, owners: its(game).land!.owners }, attacker) - was[attacker]!, [whose]: 0 });
    until(game, ({ state }) => state.phase === "podium" || its(game).pick);
    for (let n = 0; n < 40 && game.state.phase !== "podium"; n++) (expect(its(game).pick?.side).not.toBe(whose), step(game));
    expect(told(game, d).teams!.at(-1)).toMatchObject({ n: whose, score: 0 });
  });

  test("an attack on a base that is held ends, but the tower stays down, until its side takes a turn to put it up", () => {
    const { game, whose, a, d } = duel();
    const base = take(game, beside(game, whose, true));
    answer(game, { [a]: true });
    step(game);
    answer(game, { [d]: true });
    step(game);
    expect([its(game).land!.towers[whose], its(game).news![0]!.what]).toEqual([2, "held"]);
    until(game, () => its(game).pick?.side === whose);
    expect(its(game).pick!.from).toContain(base);
    expect(take(game, base)).toBe(base);
    until(game, ({ state }) => state.phase === "open");
    expect(its(game).fight).toMatchObject({ why: "rebuild", sides: [whose] });
    answer(game, { [d]: true });
    step(game);
    expect(its(game).land!.towers[whose]).toBe(3);
  });

  test("whoever lost a region is told who has it, as their own turn comes, and nobody else is", () => {
    const { game, attacker, whose, a, d, other } = duel(), region = take(game, beside(game, whose));
    answer(game, { [a]: true });
    until(game, () => its(game).pick?.side === whose);
    its(game).pick!.from.push(region);
    expect(battle(told(game, d)).revenge).toEqual({ side: attacker, region });
    for (const view of [told(game, a), told(game, other), told(game, undefined, "screen")]) expect(battle(view).revenge).toBeUndefined();
  });

  test("in the last round whoever has the most points begins, and everything on the map may be attacked", () => {
    const { game } = duel();
    its(game).bonus = [100, 300, 200];
    until(game, () => its(game).news!.some(({ what }) => what === "last"));
    const order = its(game).turns!.at(-1)!, now = points(game);
    expect(new Set(Object.values(now)).size).toBeGreaterThan(1); // or any order would do
    expect(order.map((side) => now[side])).toEqual(order.map((side) => now[side]!).sort((a, b) => b! - a!));
    until(game, () => its(game).pick);
    expect(its(game).pick!.from.length).toBeGreaterThanOrEqual(its(game).land!.owners.filter((owner) => owner !== order[0]).length);
  });

  test("the best with as many points get one more question: a number, for 100 and 50", () => {
    const { game } = duel(["ana", "dan"]);
    until(game, () => its(game).round === its(game).turns!.length - 1 && its(game).pick);
    const [ana, dan] = [sideOf(game, "ana"), sideOf(game, "dan")], level = Math.max(...Object.values(points(game)));
    until(game, () => its(game).turn === its(game).turns!.at(-1)!.length && !its(game).pick);
    answer(game); // the last attack: nobody knew it
    step(game);
    for (const side of [ana, dan]) its(game).bonus![side]! += level - points(game)[side]!;
    answer(game, { dan: 44, ana: 90 });
    expect([its(game).fight!.why, its(game).fight!.sides.toSorted()]).toEqual(["decide", [ana, dan].sort()]);
    until(game, ({ state }) => state.phase === "podium");
    expect(told(game, "ana").teams).toMatchObject([{ n: dan, rank: 1, score: level + 100 }, { n: ana, rank: 2, score: level + 50 }]);
  });
});

describe("a team", () => {
  const teams = (...sizes: number[]) => {
    const game = make("hall");
    people(game, ...Array.from({ length: sizes.reduce((a, b) => a + b) }, (_, i) => `p${i}`));
    game.setTeams(sizes.length, 0);
    let next = 0;
    sizes.forEach((size, side) => { for (let i = 0; i < size; i++) game.move(`p${next++}`, side, 0); });
    game.next("lobby", -1, 0);
    return game;
  };

  test("most of them decide where they go, and it waits only for those who are there", () => {
    const game = teams(3, 3);
    until(game, () => its(game).pick?.side === 0);
    const [one, two] = its(game).pick!.from as [number, number], { since } = its(game).pick!, there = here(game);
    game.take("p0", two, since + 10);
    game.take("p1", one, since + 20);
    game.take("p1", two, since + 30); // changed their mind
    expect(battle(told(game, "p1")).pick!.mine).toBe(two);
    there.delete("p2");
    expect(game.allTook(there, since + 50)).toBe(true);
    expect(its(game).land!.bases.indexOf(0)).toBe(two);
  });

  test("its size wins nothing: half of them must be right for free land, and the larger part of them wins an attack", () => {
    const game = teams(5, 1);
    until(game, () => its(game).stage === "claim" && its(game).fight);
    answer(game, { p0: true, p1: true, p5: true }); // two of five, and the only one
    expect(its(game).fight!.result!.map(({ side, right, won }) => [side, right, won]).sort()).toEqual([[0, 0.4, undefined], [1, 1, true]]);
  });

  test("its number is the one in the middle, so nobody spoils it by a joke", () => {
    const game = teams(3, 2);
    until(game, () => its(game).stage === "share" && its(game).fight);
    answer(game, { p0: 39, p1: 41, p2: 999_999, p3: 45, p4: 30 });
    expect(its(game).fight!.result).toMatchObject([{ side: 0, said: "41", off: 1, won: true }, { side: 1, said: "30", off: 10 }]);
  });
});

describe("its questions", () => {
  test("whole battles on every map, of any size, end by themselves in good time: none comes twice, and more are brought before they run out", () => {
    let most = 0, least = Infinity;
    COUNTRIES.forEach((country, i) => {
      const game = make(i % 5 ? "friends" : "alone", { country, quiz: i % 3 }), names = i % 5 ? ALL.slice(0, 2 + (i % 3)) : ["me"];
      begins(game, ...names);
      for (let n = 0; n < 3000 && game.state.phase !== "podium"; n++) {
        if (game.state.phase === "open") answer(game, Object.fromEntries(names.map((name) => [name, (game.slide as Question).typed ? 30 + Math.floor(Math.random() * 20) : Math.random() < 0.6])));
        else if (its(game).pick && [...game.players.values()].some((p) => p.team === its(game).pick!.side && p.robot === undefined)) (brought(game), take(game, its(game).pick!.from[Math.floor(Math.random() * its(game).pick!.from.length)]));
        else step(game);
      }
      const asked = game.state.slides.map((s) => (s as Question).id);
      expect([country, its(game).over, new Set(asked).size, its(game).land!.owners.includes(FREE)]).toEqual([country, true, asked.length, false]);
      expect(game.state.since).toBeLessThan(30 * 60_000);
      [most, least] = [Math.max(most, asked.length), Math.min(least, asked.length)];
    });
    expect([least < 30, most > 20]).toEqual([true, true]); // short ones and long ones
  });

  test("those of the quiz come first, then others; no page is told how many there are, nor what comes next", () => {
    const game = make("hall", { quiz: 3 });
    game.state.slides.splice(1, 0, ask("own-0")); // its maker has put one in twice
    begins(game, "ana", "dan");
    for (let n = 0; n < 5; n++) { until(game, ({ state }) => state.phase === "open"); answer(game, { ana: true }); step(game); }
    expect(game.state.slides.slice(0, 3).map((s) => (s as Question).id)).toEqual(["own-0", "own-1", "own-2"]);
    for (const view of [told(game, "ana"), told(game, undefined, "screen"), told(game, undefined, "host")]) {
      expect([view.total, view.questions]).toEqual([0, 0]);
      expect(JSON.stringify(view)).not.toMatch(/more-\d|"supply"|"plans"/);
    }
    const lobby = make("hall", { quiz: 12 });
    expect([told(lobby, undefined, "host").questions, lobby.setBattle(null), told(lobby, undefined, "host").questions]).toEqual([0, true, 12]); // for points, they are counted
  });

  test("where none has come yet the map waits a little; where none comes at all, whoever is ahead has won", () => {
    const game = Game.create("123456", { title: t("Quiz"), slides: [ask("only")], auto: true }, 0, "friends", false, "RO");
    people(game, "ana", "dan");
    game.next("lobby", -1, 0);
    for (let n = 0; n < 400 && game.state.phase !== "podium"; n++) game.tick(game.due!);
    expect([game.state.phase, game.state.slides.length, its(game).over]).toEqual(["podium", 1, true]);
  });

  test("everybody sees at once that a rival has answered, never what; a robot's time is told like a person's", () => {
    const game = begins(make("alone"), "me");
    until(game, ({ state }) => state.phase === "open");
    const { done } = battle(told(game, "me")).fight!;
    expect(done!.map(({ side }) => side).sort()).toEqual([1, 2]);
    expect(done!.every(({ at }) => at > game.state.opensAt && at < game.state.closesAt)).toBe(true);
    expect(battle(told(game, "me")).fight!.result).toBeUndefined();
    game.answer("me", game.state.index, [0], game.state.opensAt + 900);
    expect(battle(told(game, "me")).fight!.done).toContainEqual({ side: 0, at: game.state.opensAt + 900 });
  });
});

describe("its clock", () => {
  test("it goes on by itself from its first moment to its last, alone, among friends and with a host, also where the quiz waits for one: there is nothing to press, and nobody can", () => {
    for (const way of ["alone", "friends", "hall"] as const) {
      const game = make(way, { auto: false });
      (game.state.slides[0] as Question).showText = false; // one that a host would read aloud, and then go on
      begins(game, ...(way === "alone" ? ["me"] : ["ana", "dan"]));
      for (let n = 0; n < 3000 && game.state.phase !== "podium"; n++) {
        const { phase, index, since, opensAt } = game.state;
        for (const view of [told(game, undefined, "host"), told(game, undefined, "screen")]) expect([phase, view.next]).toEqual([phase, null]);
        expect([phase, game.next(phase, index, since + 1)]).toEqual([phase, false]);
        expect([phase, game.due! - Math.max(since, phase === "open" ? opensAt : 0) <= 31_000, told(game, [...game.players.keys()][0]!).slide?.text]).toEqual([phase, true, phase === "map" ? undefined : expect.anything()]);
        step(game);
      }
      expect([way, its(game).over]).toEqual([way, true]);
    }
  });

  test("whoever hosts it may hold it for a moment, and it goes on as soon as they let it", () => {
    const game = begins(make("hall"), "ana", "dan");
    until(game, ({ state }) => state.phase === "open");
    answer(game, { ana: true });
    game.setAuto(false, game.state.since + 10);
    expect(game.due).toBeNull();
    game.setAuto(true, game.state.since + 60_000);
    expect(game.due! <= game.state.since + 60_000).toBe(true);
    step(game);
    expect(game.state.phase).toBe("map");
  });

  test("alone, the time to choose stands still with the game", () => {
    const game = begins(make("alone"), "me");
    until(game, () => its(game).pick?.side === 0);
    const { until: end, from } = its(game).pick!;
    game.pause(end - 1000);
    expect(game.due).toBeNull();
    expect(game.take("me", from[0]!, end)).toBe(false);
    game.resume(end + 60_000);
    expect(game.due).toBe(end + 61_000 + GRACE_MS);
  });

  test("robots among themselves take little time, and a side that everybody left holds up nobody", () => {
    const game = war(make("alone"), "me");
    for (let n = 0; n < 200 && game.state.phase !== "podium"; n++) {
      if (game.state.phase === "open" && !its(game).fight!.sides.includes(0)) expect(game.state.closesAt - game.state.opensAt).toBeLessThan(5500);
      step(game);
    }
    const two = begins(make(), "ana", "dan");
    two.players.get("dan")!.left = 5;
    until(two, () => its(two).pick?.side === sideOf(two, "dan"));
    expect(its(two).pick!.until - its(two).pick!.since).toBeLessThan(PICK_MS / 3);
  });
});

describe("the end", () => {
  test("the most points win; whoever's base fell comes after all the others, and each side is told what it did", () => {
    const game = begins(make(), "ana", "dan", "eva");
    until(game, ({ state }) => state.phase === "podium");
    const view = told(game, "ana"), { deeds, pick, news, fight } = battle(view);
    expect(view.teams!.map((team) => team.score)).toEqual(view.teams!.map((team) => team.score).sort((a, b) => b - a));
    expect([deeds!.length, pick, news, fight, view.top]).toEqual([3, undefined, undefined, undefined, undefined]);
    expect(view.me!.score).toBe(points(game)[sideOf(game, "ana")]!);
    its(game).out = [view.teams![0]!.n];
    expect(told(game, "ana").teams!.at(-1)!.n).toBe(view.teams![0]!.n);
  });

  test("a battle that its hour ends is over as it stands: its time counts from the first base, and whoever has the most wins", () => {
    const fresh = begins(make(), ...ALL.slice(0, 3)), { started } = fresh.state;
    expect([fresh.state.phase, started]).toEqual(["map", fresh.state.since]);
    const cut = war(make(), ...ALL.slice(0, 3));
    expect(cut.state.started).toBeLessThan(cut.state.since);
    cut.finish(cut.state.since, false, true);
    const view = told(cut, "ana"), { land, pick, fight, news } = battle(view);
    expect([view.phase, view.timeUp, pick, fight, news]).toEqual(["podium", true, undefined, undefined, undefined]);
    expect([view.teams!.map(({ n }) => points(cut)[n]), land!.owners.includes(FREE)]).toEqual([Object.values(points(cut)).sort((a, b) => b - a), false]);
  });

  test("alone it is kept for whoever played it once it was fought to its end, not where it stopped before, and is on no leaderboard", () => {
    const stopped = war(make("alone"), "me");
    stopped.finish(stopped.state.since);
    expect([stopped.finished("me"), stopped.counts(stopped.state.since)?.score ?? null]).toEqual([null, null]);
    const game = begins(make("alone"), "me");
    let right = 0;
    for (let n = 0; n < 3000 && game.state.phase !== "podium"; n++) {
      if (game.state.phase === "open" && its(game).fight!.sides.includes(0)) right += Number(!(game.slide as Question).typed), answer(game, { me: true });
      else step(game);
    }
    expect(game.finished("me")).toMatchObject({ quizId: "easy-start", score: points(game)[0]!, hits: right, questions: right }); // a number is no right answer and no wrong one
    expect([game.results(), game.finished("nobody")]).toEqual([[], null]);
  });

  test("the same people play again on an empty map, without the robots, and with questions that were not asked yet", () => {
    const game = begins(make(), "ana");
    until(game, ({ state }) => state.phase === "podium");
    const asked = new Set(game.state.slides.map((s) => (s as Question).id)), own = ["own-0", "own-1"];
    game.again(game.state.since);
    expect([game.players.size, game.state.teams, its(game), game.state.slides.map((s) => (s as Question).id)]).toEqual([1, undefined, { country: "RO" }, own]);
    people(game, "dan");
    game.next("lobby", -1, game.state.since);
    expect(Object.values(told(game, "ana").teamNames!)).toEqual(["ana", "dan"]);
    until(game, ({ state }) => state.phase === "podium");
    expect(game.state.slides.map((s) => (s as Question).id!).filter((id) => asked.has(id) && !own.includes(id))).toEqual([]);
  });
});

test("before the start the host may change the country, or play for points; any quiz will do for a map", () => {
  const game = make("hall", { quiz: 1 });
  expect(game.setBattle("HU")).toBe(true);
  expect(battle(told(game, undefined, "host"))).toEqual({ country: "HU" });
  expect(game.setLimit(3)).toBe(false); // teams that the players make are too many for a map
  expect(game.setBattle(null)).toBe(true);
  expect([told(game, undefined, "host").battle, game.needs]).toEqual([undefined, null]);
  expect(game.setBattle("RO")).toBe(true);
  begins(game, "ana");
  expect(game.setBattle(null)).toBe(false);
});
