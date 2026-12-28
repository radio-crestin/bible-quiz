import { describe, expect, test } from "bun:test";
import type { Question } from "../src/shared/quiz";
import type { Way } from "../src/shared/protocol";
import { MEMBERS } from "../src/shared/teams";
import { Game } from "../src/worker/game";

const t = (s: string) => ({ ro: s, en: s });
const ask: Question = { type: "question", text: t("Who built the ark?"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] };
const make = (players: number, teams: number, way: Way = "hall") => {
  const game = Game.create("123456", { title: t("Quiz"), slides: [ask, ask, ask], auto: false }, 0, way);
  const here = new Set<string>();
  const join = () => {
    const id = `p${here.size}`;
    here.add(id);
    game.join(id, id, "hash", here, 0);
    return id;
  };
  for (let i = 0; i < players; i++) join();
  if (teams) expect(game.setTeams(teams)).toBe(true);
  return { game, here, join };
};
const sizes = (game: Game) => game.view("host", 0, new Set()).teams!.map((team) => team.size);
/** Everyone is in one of the teams, and each team's points are its players'. */
const holds = (game: Game, teams: number) => {
  const people = [...game.players.values()];
  for (const p of people) expect(p.team).toBeWithin(0, teams);
  const shown = game.view("screen", 0, new Set()).teams!;
  expect(shown.map((team) => team.n).toSorted()).toEqual(Array.from({ length: teams }, (_, n) => n));
  for (const team of shown) {
    const its = people.filter((p) => p.team === team.n);
    expect(team).toMatchObject({ size: its.length, score: its.reduce((sum, p) => sum + p.score, 0), rank: 1 + shown.filter((other) => other.score > team.score).length });
  }
};
/** One question, from wherever the game is to its answer. `right`: who answers well, each a little later than the one before. */
const round = (game: Game, right: string[]) => {
  while (game.state.phase !== "open") game.next(game.state.phase, game.state.index, 1000);
  right.forEach((id, i) => expect(game.answer(id, game.state.index, [0], game.state.opensAt + 600 + i * 300)).toBe(true));
  game.next("open", game.state.index, game.state.opensAt + 20_000);
};

describe("teams", () => {
  test("without them a game says nothing of teams", () => {
    const { game, here } = make(3, 0);
    round(game, ["p0"]);
    for (const role of ["host", "screen", "player"] as const) expect(JSON.stringify(game.view(role, 0, here, "p0"))).not.toMatch(/team/);
  });

  test("however many players and teams, all are dealt evenly, and so are those who come later", () => {
    for (const teams of [2, 3, 4])
      for (let players = 0; players <= 13; players++) {
        const { game, join } = make(players, teams);
        for (let i = 0; i < 5; i++) {
          holds(game, teams);
          expect(Math.max(...sizes(game)) - Math.min(...sizes(game))).toBeLessThanOrEqual(1);
          join();
        }
      }
  });

  test("who is with whom is by chance", () => {
    const { game } = make(8, 2);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      game.setTeams(2);
      seen.add([...game.players.values()].map((p) => p.team).join(""));
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  test("the host moves one player and nobody else, who takes their points along; whoever comes next evens it out", () => {
    const { game, join } = make(6, 3);
    round(game, ["p0", "p1"]);
    const before = new Map([...game.players.values()].map((p) => [p.id, p.team]));
    const to = (before.get("p0")! + 1) % 3;
    expect(game.move("p0", to)).toBe(true);
    for (const p of game.players.values()) expect(p.team).toBe(p.id === "p0" ? to : before.get(p.id)!);
    holds(game, 3);
    expect(game.players.get(join())!.team).toBe(before.get("p0"));
    for (const [id, team] of [["p0", 3], ["p0", -1], ["p0", 1.5], ["p0", "1"], ["nobody", 1]] as [string, number][]) expect(game.move(id, team)).toBe(false);
  });

  test("going out and in again changes nobody's team, whatever the sizes, and leaves no team short", () => {
    for (let players = 1; players <= 9; players++)
      for (const teams of [2, 3, 4])
        for (let who = 0; who < players; who++) {
          const { game, join } = make(players, teams);
          const { team } = game.players.get(`p${who}`)!;
          game.remove(`p${who}`);
          expect(game.players.get(join())!.team).toBe(team);
          expect(Math.max(...sizes(game)) - Math.min(...sizes(game))).toBeLessThanOrEqual(1);
        }
  });

  test("nobody undoes the teams that the host set by hand by going out and in again, however uneven", () => {
    for (const set of [[3, 1], [1, 4], [5, 2], [3, 3, 1], [6, 0], [1, 1, 5, 2]])
      for (const way of ["hall", "friends"] as const) {
        const teams = set.flatMap((size, n) => Array.from({ length: size }, () => n));
        for (let who = 0; who < teams.length; who++) {
          const { game, join } = make(teams.length, set.length, way);
          teams.forEach((team, i) => game.move(`p${i}`, team));
          game.remove(`p${who}`);
          expect(game.players.get(join())!.team).toBe(teams[who]!);
          expect(set[game.players.get(join())!.team!]).toBe(Math.min(...set)); // no place is free any more: a new one goes to a smallest team
        }
      }
  });

  test("whoever comes next evens the teams out, however many went away before", () => {
    for (let run = 0; run < 300; run++) {
      const teams = 2 + (run % 3);
      const { game, join } = make(9, teams);
      for (let step = 0; step < 25; step++) {
        const people = [...game.players.keys()];
        if (people.length && Math.random() < 0.55) game.remove(people[Math.floor(Math.random() * people.length)]!);
        else {
          const before = new Map(game.view("host", 0, new Set()).teams!.map((team) => [team.n, team.size]));
          expect(before.get(game.players.get(join())!.team!)).toBe(Math.min(...before.values()));
        }
      }
    }
  });

  test("points add up after every question, and what changed since the last leaderboard is known", () => {
    const { game, here } = make(7, 3);
    game.setLeaderboard(1);
    for (const right of [["p0", "p3"], ["p1", "p2", "p5"], []]) {
      const was = new Map(game.view("screen", 0, here).teams!.map((team) => [team.n, team]));
      round(game, right);
      holds(game, 3);
      for (const team of game.view("screen", 0, here).teams!) {
        expect(team.score - team.gained).toBe(was.get(team.n)!.score);
        expect(team.before).toBe(was.get(team.n)!.rank);
      }
    }
    game.next("reveal", 2, 0);
    expect(game.state.phase).toBe("podium");
    expect(game.view("player", 0, here, "p0").teams!.map((team) => team.rank)).toEqual(game.view("screen", 0, here).teams!.map((team) => team.rank).toSorted());
  });

  test("whoever leaves in the middle, or is taken out, leaves the team what they won for it", () => {
    const { game, here } = make(6, 2);
    round(game, ["p0", "p1", "p2", "p3"]);
    const scores = () => new Map(game.view("screen", 0, here).teams!.map((team) => [team.n, team.score]));
    const won = scores();
    for (const id of ["p0", "p1"]) {
      expect(game.players.get(id)!.score).toBeGreaterThan(0);
      expect(game.remove(id)).toBe(true);
      expect(scores()).toEqual(won);
    }
    expect(sizes(game).reduce((a, b) => a + b)).toBe(4);
    round(game, ["p2"]);
    const { team, result } = game.players.get("p2")!;
    expect(scores()).toEqual(new Map(won).set(team!, won.get(team!)! + result!.points));
    game.finish(0);
    game.again(0);
    expect([...scores().values()]).toEqual([0, 0]); // a new game owes nothing to who left the last one
  });

  test("how many there are is chosen only before the start, and only as 2, 3 or 4", () => {
    const { game } = make(4, 0);
    for (const n of [1, 5, -2, 2.5, NaN, "2", null, undefined]) expect(game.setTeams(n as number)).toBe(false);
    expect(game.setTeams(4)).toBe(true);
    expect(game.setTeams(0)).toBe(true);
    expect([...game.players.values()].every((p) => p.team === undefined)).toBe(true);
    round(game, []);
    expect(game.setTeams(2)).toBe(false);
  });

  test("a new game with the same people keeps their teams, from zero", () => {
    const { game } = make(5, 2);
    const before = [...game.players.values()].map((p) => p.team);
    round(game, ["p0"]);
    game.finish(0);
    expect(game.move("p0", 0)).toBe(false); // it is over: who won stays so
    game.again(0);
    expect([...game.players.values()].map((p) => p.team)).toEqual(before);
    for (const team of game.view("screen", 0, new Set()).teams!) expect(team).toMatchObject({ score: 0, gained: 0, rank: 1 });
  });

  test("between two leaderboards a phone has every team's points without the names, and the next one counts from the last", () => {
    for (const way of ["hall", "friends"] as const) {
      const { game, here } = make(5, 2, way); // three questions: the leaderboard comes after the second
      round(game, ["p0"]);
      const first = game.view("player", 0, here, "p0").teams!;
      expect(first.some((team) => team.score > 0)).toBe(true);
      expect(first.every((team) => team.members === undefined)).toBe(true);
      round(game, ["p0", "p1"]);
      if (way === "hall") expect(game.next("reveal", 1, 0)).toBe(true);
      for (const team of game.view("player", 0, here, "p0").teams!) {
        expect(team.members).toHaveLength(team.size);
        expect(team.gained).toBe(team.score); // both questions
      }
    }
  });

  test("a phone is told who is in each team, the best first, but not every name of a crowd", () => {
    const { game, here } = make(60, 2);
    game.setLeaderboard(1);
    round(game, ["p7", "p9"]);
    game.next("reveal", 0, 0);
    const mine = game.view("player", 0, here, "p7");
    expect(mine.me!.team).toBe(game.players.get("p7")!.team);
    for (const team of mine.teams!) {
      expect(team.members).toHaveLength(MEMBERS);
      expect(team.members!.map((m) => m.score)).toEqual(team.members!.map((m) => m.score).toSorted((a, b) => b - a));
      for (const m of team.members!) expect(game.players.get(m.id)!.team).toBe(team.n);
    }
  });

  test("with friends the same, before the start; online there is nobody to choose", () => {
    const { game } = make(4, 2, "friends");
    holds(game, 2);
    expect(game.move("p0", 1)).toBe(true);
    round(game, ["p0"]);
    expect(game.move("p0", 0)).toBe(false);
    expect(make(4, 0, "online").game.setTeams(2)).toBe(false);
  });
});
