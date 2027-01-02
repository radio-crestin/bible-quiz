import { afterAll, describe, expect, test } from "bun:test";
import type { Question } from "../src/shared/quiz";
import type { Way } from "../src/shared/protocol";
import { MEMBERS, averageOf } from "../src/shared/teams";
import { Game } from "../src/worker/game";

/** What the pages call them is asked with only as much of a browser as that needs. */
const nothing = () => {}, kept = { getItem: () => null, setItem: nothing, removeItem: nothing };
const played = { location: { pathname: "/", origin: "http://x", search: "" }, history: { state: null, replaceState: nothing, pushState: nothing }, document: { documentElement: {}, cookie: "", querySelector: () => ({}), addEventListener: nothing }, sessionStorage: kept, localStorage: kept, matchMedia: () => ({ matches: false, addEventListener: nothing }), addEventListener: nothing, navigator: { languages: ["en"], language: "en", userAgent: "" } };
const had = Object.keys(played).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries(played)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const { isLong, teamName, widths } = await import("../src/client/teams");
afterAll(() => { for (const [name, was] of had) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });

const t = (s: string) => ({ ro: s, en: s });
const ask: Question = { type: "question", text: t("Who built the ark?"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }] };
const make = (players: number, teams: number, way: Way = "hall") => {
  const game = Game.create("123456", { title: t("Quiz"), slides: [ask, ask, ask], auto: true }, 0, way);
  const here = new Set<string>();
  const join = () => {
    const id = `p${here.size}`;
    here.add(id);
    game.join(id, id, "hash", here, 0);
    return id;
  };
  for (let i = 0; i < players; i++) join();
  if (teams) expect(game.setTeams(teams, 0)).toBe(true);
  return { game, here, join };
};
const sizes = (game: Game) => game.view("host", 0, new Set()).teams!.map((team) => team.size);
/** Everyone is in one of the teams, and each team's score is what its players won on average: whoever has not been asked yet is not among them. */
const holds = (game: Game, teams: number) => {
  const people = [...game.players.values()];
  for (const p of people) expect(p.team).toBeWithin(0, teams);
  const shown = game.view("screen", 0, new Set()).teams!;
  expect(shown.map((team) => team.n).toSorted()).toEqual(Array.from({ length: teams }, (_, n) => n));
  for (const team of shown) {
    const its = people.filter((p) => p.team === team.n);
    expect(team).toMatchObject({ size: its.length, score: averageOf(its.reduce((sum, p) => sum + p.score, 0), its.filter((p) => p.result || p.score).length), rank: 1 + shown.filter((other) => other.score > team.score).length });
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
      game.setTeams(2, 0);
      seen.add([...game.players.values()].map((p) => p.team).join(""));
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  test("the host moves one player and nobody else, who takes their points along; whoever comes later evens it out in the next game", () => {
    const { game, join } = make(6, 3);
    round(game, ["p0", "p1"]);
    const before = new Map([...game.players.values()].map((p) => [p.id, p.team]));
    const to = (before.get("p0")! + 1) % 3;
    expect(game.move("p0", to, 0)).toBe(true);
    for (const p of game.players.values()) expect(p.team).toBe(p.id === "p0" ? to : before.get(p.id)!);
    holds(game, 3);
    const late = join();
    expect(game.players.get(late)!.team).toBeUndefined();
    for (const [id, team] of [["p0", 3], ["p0", -1], ["p0", 1.5], ["p0", "1"], ["nobody", 1], [late, 1]] as [string, number][]) expect(game.move(id, team, 0)).toBe(false);
    game.finish(0);
    game.again(0);
    expect(game.players.get(late)!.team).toBe(before.get("p0"));
    for (const p of game.players.values()) if (p.id !== late) expect(p.team).toBe(p.id === "p0" ? to : before.get(p.id)!);
  });

  test("whoever is put in another team is told so, and nobody else, nor whoever does it to themselves", () => {
    const { game, here } = make(6, 2);
    const told = () => [...game.players.keys()].flatMap((id) => { const { moved } = game.view("player", 0, here, id).me!; return moved ? [[id, moved]] : []; });
    const other = (id: string) => 1 - game.players.get(id)!.team!;
    expect(told()).toEqual([]); // their first team is no move
    expect(game.move("p0", game.players.get("p0")!.team!, 5)).toBe(true); // where they are already
    expect(game.move("p1", other("p1"), 6, "p1")).toBe(true);
    expect(told()).toEqual([]);
    game.move("p2", other("p2"), 7, "p1");
    expect(told()).toEqual([["p2", 7]]);
    const before = new Map([...game.players.values()].map((p) => [p.id, p.team]));
    game.setTeams(2, 9); // mixed again
    expect(told()).toEqual([...game.players.values()].filter((p) => p.team !== before.get(p.id)).map((p) => [p.id, 9]));
    round(game, []);
    game.move("p3", other("p3"), 2000); // also in the middle of a game
    expect(told()).toContainEqual(["p3", 2000]);
    game.finish(0);
    game.again(0);
    expect(told()).toEqual([]);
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
          teams.forEach((team, i) => game.move(`p${i}`, team, 0));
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
    expect(Math.abs(scores().get(team!)! - won.get(team!)! - result!.points / 3)).toBeLessThanOrEqual(1); // still a team of three, and each score is rounded
    expect(scores().get(1 - team!)).toBe(won.get(1 - team!)!);
    game.finish(0);
    game.again(0);
    expect([...scores().values()]).toEqual([0, 0]); // a new game owes nothing to who left the last one
  });

  test("whoever goes out and comes back watches the rest: what they won stays with their team, and they still count once in its average", () => {
    const { game, here } = make(4, 2);
    for (const [id, team] of [["p0", 0], ["p1", 0], ["p2", 1], ["p3", 1]] as const) game.move(id, team, 0);
    round(game, ["p0", "p2"]);
    const score = (n: number) => game.view("screen", 0, here).teams!.find((team) => team.n === n)!.score;
    const before = [score(0), score(1)];
    for (let time = 0; time < 2; time++) {
      game.remove("p0");
      game.remove("p2"); // the last team that somebody left is the other one
      game.join("p0", "P0", "hash", here, 0);
      game.join("p2", "p2", "hash", here, 0);
      expect([game.players.get("p0")!.team, game.players.get("p0")!.watches]).toEqual([undefined, true]);
      expect([score(0), score(1)]).toEqual(before);
    }
    round(game, []); // nobody wins a thing: two players in each, as before
    expect([score(0), score(1)]).toEqual(before);
  });

  test("a bigger team has no advantage: the score is the average, and the order follows it", () => {
    const { game, here, join } = make(5, 2);
    for (const [id, team] of [["p0", 0], ["p1", 0], ["p2", 0], ["p3", 0], ["p4", 1]] as const) game.move(id, team, 0);
    round(game, ["p0", "p1", "p4"]); // two of four are right, against one of one
    const points = (id: string) => game.players.get(id)!.score;
    const teams = game.view("screen", 0, here).teams!;
    expect(teams.map(({ n, rank, score }) => ({ n, rank, score }))).toEqual([{ n: 1, rank: 1, score: points("p4") }, { n: 0, rank: 2, score: Math.round((points("p0") + points("p1")) / 4) }]);
    // Whoever comes later only watches, and lowers nobody's average.
    join();
    expect(game.view("screen", 0, here).teams).toMatchObject(teams.map(({ n, score }) => ({ n, score })));
    round(game, []);
    expect(game.view("screen", 0, here).teams!.find((team) => team.n === 1)).toMatchObject({ size: 1, score: points("p4") });
    expect([averageOf(3, 4), averageOf(0, 0), averageOf(2001, 2)]).toEqual([0.8, 0, 1001]); // where questions are worth one point, a part of it counts
  });

  test("no two teams are called the same, also when the host gives one the ready name of another", () => {
    const ready = Array.from({ length: 40 }, (_, n) => teamName({}, n < 4 ? n : 10 + n - 4));
    expect(new Set(ready).size).toBe(40);
    for (const [n, name] of ready.entries()) {
      const numbers = n < 4 ? [0, 1, 2, 3] : Array.from({ length: 36 }, (_, i) => 10 + i), other = numbers.find((one) => teamName({}, one) !== name)!;
      const called = numbers.map((one) => teamName({ teamNames: { [other]: name.toLowerCase() } }, one).toLowerCase());
      expect(new Set(called).size).toBe(called.length);
    }
  });

  test("how wide a long name is: on two lines never wider than on one, nor less than half of it or its longest word", () => {
    for (const name of ["Verde", "Mărgăritarele Domnul", "TINERII DIN BUCUREȘT", "Leii din tribul Iuda", "W".repeat(20)]) {
      const { "--letters": one, "--half": two, "--word": word } = widths(name);
      expect(two).toBeWithin(Math.max(word, (one - 1) / 2), one + 0.001);
    }
    expect(widths("Leii din tribul Iuda")["--half"]).toBeLessThan(13); // "Leii din" and "tribul Iuda"
    expect(widths("MARE")["--letters"]).toBeGreaterThan(widths("mare")["--letters"]);
    expect([isLong("Vulturii"), isLong("Mărgăritarele Domnul")]).toEqual([false, true]);
  });

  test("the host's names are on every screen, stay for the next game, and an empty one leaves the ready name", () => {
    const { game, here } = make(4, 3);
    const names = () => (["host", "screen", "player"] as const).map((role) => game.view(role, 0, here, role === "player" ? "p0" : undefined).teamNames);
    expect(names()).toEqual([{}, {}, {}]);
    expect(game.setTeamNames(["  Leii  din Iuda ", "", "leii din iuda", "Vulturii"])).toBe(true); // two alike would be one: the second keeps its own
    expect(names()).toEqual(Array(3).fill({ 0: "Leii din Iuda" }));
    expect(game.view("player", 0, here).teamNames).toBeUndefined(); // only the code, no name yet
    game.setTeams(4, 0);
    expect(names()[0]).toEqual({ 0: "Leii din Iuda", 3: "Vulturii" });
    expect(game.setTeamNames(["Alții"], true)).toBe(false); // those of an earlier game don't replace what was written in this one
    expect(game.setTeamNames(["\u202eLeul".repeat(20)])).toBe(true);
    expect([...names()[0]![0]!].length).toBeLessThanOrEqual(20);
    for (const wrong of ["Leii", null, undefined, {}, Array(25).fill("a")]) expect(game.setTeamNames(wrong)).toBe(false);
    round(game, []);
    expect(game.setTeamNames(["Alții"])).toBe(false);
    const before = names();
    game.finish(0);
    game.again(0);
    expect(names()).toEqual(before);
  });

  test("how many there are is chosen only before the start, and only as 2, 3 or 4", () => {
    const { game } = make(4, 0);
    for (const n of [1, 5, -2, 2.5, NaN, "2", null, undefined]) expect(game.setTeams(n as number, 0)).toBe(false);
    expect(game.setTeams(4, 0)).toBe(true);
    expect(game.setTeams(0, 0)).toBe(true);
    expect([...game.players.values()].every((p) => p.team === undefined)).toBe(true);
    round(game, []);
    expect(game.setTeams(2, 0)).toBe(false);
  });

  test("a new game with the same people keeps their teams, from zero", () => {
    const { game } = make(5, 2);
    const before = [...game.players.values()].map((p) => p.team);
    round(game, ["p0"]);
    game.finish(0);
    expect(game.move("p0", 0, 0)).toBe(false); // it is over: who won stays so
    game.again(0);
    expect([...game.players.values()].map((p) => p.team)).toEqual(before);
    for (const team of game.view("screen", 0, new Set()).teams!) expect(team).toMatchObject({ score: 0, gained: 0, rank: 1 });
  });

  test("between two leaderboards a phone has every team's points without the names, and the next one counts from the last", () => {
    for (const way of ["hall", "friends"] as const) {
      const { game, here } = make(5, 2, way);
      game.setLeaderboard(2); // of the three questions, after the second only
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
    // As usual there is one after the first question too: the second then counts from it.
    const { game, here } = make(5, 2), teams = () => game.view("player", 0, here, "p0").teams!;
    round(game, ["p0"]);
    expect(game.next("reveal", 0, 0)).toBe(true);
    const before = new Map(teams().map((team) => [team.n, team.score]));
    expect(teams().map((team) => team.gained)).toEqual([...before.values()]);
    round(game, ["p0", "p1"]);
    expect(game.next("reveal", 1, 0)).toBe(true);
    for (const team of teams()) expect(team.gained).toBe(team.score - before.get(team.n)!);
    expect(teams().some((team) => team.gained > 0 && team.gained < team.score)).toBe(true);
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
    expect(game.move("p0", 1, 0)).toBe(true);
    round(game, ["p0"]);
    expect(game.move("p0", 0, 0)).toBe(false);
    expect(make(4, 0, "online").game.setTeams(2, 0)).toBe(false);
  });
});

describe("teams that players make", () => {
  const make = (players: number, limit: number, way: Way = "hall") => {
    const game = Game.create("123456", { title: t("Quiz"), slides: [ask, ask, ask], auto: true }, 0, way);
    let count = 0;
    const join = () => {
      const id = `p${count++}`;
      game.join(id, id, "hash", new Set(), 0);
      return id;
    };
    for (let i = 0; i < players; i++) join();
    expect(game.setLimit(limit)).toBe(true);
    const at = (id: string) => game.players.get(id)!.team;
    const create = (id: string) => (expect(game.choose(id, (teams, me) => teams.create(me))).toBe(true), at(id)!);
    const asks = (id: string, team: number | null) => game.choose(id, (teams, me) => teams.ask(me, team));
    const says = (by: string, id: string, yes: boolean) => game.choose(by, (teams, me) => teams.answer(me, game.players.get(id), yes));
    const enters = (id: string, key: string) => game.choose(id, (teams, me) => teams.enter(me, key));
    const quits = (id: string) => game.choose(id, (teams, me) => teams.quit(me));
    const phone = (id: string) => game.view("player", 0, new Set(), id);
    return { game, join, at, create, asks, says, enters, quits, phone, key: (id: string) => phone(id).me!.own!.key };
  };

  test("someone makes a team and invites; whoever has the invitation is in at once, up to the limit", () => {
    for (const way of ["hall", "friends"] as const) {
      const { at, create, enters, key, phone } = make(5, 3, way);
      const team = create("p0");
      const invitation = key("p0");
      expect(at("p1")).toBeUndefined();
      expect([enters("p1", invitation), enters("p2", invitation), enters("p3", invitation)]).toEqual([true, true, false]);
      expect([at("p1"), at("p2"), at("p3")]).toEqual([team, team, undefined]);
      expect(phone("p4").teams).toMatchObject([{ n: team, size: 3 }]);
      expect(phone("p4").teamLimit).toBe(3);
    }
  });

  test("whoever asks is let in only by somebody of that team, and the key to it is told to them alone", () => {
    const { game, at, create, asks, says, enters, phone, key } = make(6, 3);
    const [one, two] = [create("p0"), create("p1")];
    expect(asks("p2", one)).toBe(true);
    expect(at("p2")).toBeUndefined();
    expect(phone("p0").me!.own!.asking).toEqual([{ id: "p2", name: "p2" }]);
    expect(phone("p1").me!.own!.asking).toEqual([]);
    for (const other of ["p1", "p2", "p3"]) expect(says(other, "p2", true)).toBe(false);
    expect(enters("p3", "guess")).toBe(false);
    for (const role of ["host", "screen"] as const) expect(JSON.stringify(game.view(role, 0, new Set()))).not.toContain(key("p0"));
    for (const id of ["p1", "p2", "p3"]) expect(JSON.stringify(phone(id))).not.toContain(key("p0"));
    expect(says("p0", "p2", true)).toBe(true);
    expect(at("p2")).toBe(one);
    expect(asks("p3", two)).toBe(true);
    expect(says("p1", "p3", false)).toBe(true);
    expect([at("p3"), phone("p3").me!.asks]).toEqual([undefined, undefined]);
    expect(asks("p3", one)).toBe(true); // the last asked, and any of the team may answer
    expect(says("p2", "p3", true)).toBe(true);
    expect(at("p3")).toBe(one);
    expect(asks("p4", one)).toBe(false); // full
  });

  test("whatever players do, no team is over the limit or empty, nobody asks where there is no room, and all play in a team", () => {
    for (let run = 0; run < 150; run++) {
      const limit = 2 + (run % 4);
      const { game, join, asks, says, enters, quits, phone } = make(run % 14, limit, run % 2 ? "hall" : "friends");
      const some = <T,>(of: T[]) => of[Math.floor(Math.random() * of.length)]!;
      const keys: string[] = [];
      const holds = () => {
        const teams = game.view("host", 0, new Set()).teams!;
        const size = new Map(teams.map((team) => [team.n, team.size]));
        for (const team of teams) expect(team.size).toBeWithin(1, limit + 1);
        for (const p of game.players.values()) {
          if (p.team !== undefined) expect(size.get(p.team)).toBeGreaterThan(0);
          if (p.asks !== undefined) expect([p.team, size.get(p.asks)! < limit]).toEqual([undefined, true]);
        }
      };
      for (let step = 0; step < 60; step++) {
        const ids = [...game.players.keys()], teams = game.view("host", 0, new Set()).teams!.map((team) => team.n);
        if (!ids.length || Math.random() < 0.1) join();
        else if (Math.random() < 0.1) game.remove(some(ids));
        else {
          const id = some(ids);
          some([
            () => game.choose(id, (all, me) => all.create(me)), () => quits(id), () => asks(id, some([...teams, null, 9999])),
            () => says(id, some(ids), Math.random() < 0.7), () => enters(id, some([...keys, "none"])), () => game.move(id, some([...teams, null, 9999]), 0),
          ])();
          const own = phone(id).me!.own;
          if (own) keys.push(own.key);
        }
        holds();
      }
      join();
      expect(game.next("lobby", -1, 1000)).toBe(true);
      for (let i = 0; i < 3; i++) {
        for (const p of game.players.values()) expect([p.id, p.team === undefined]).toEqual([p.id, p.watches === true]);
        holds();
        join(); // someone who comes late
      }
    }
  });

  test("whoever asked in vain is told so, until they choose again, and who leads a friends' game is told of every team", () => {
    const { game, create, asks, says, enters, key, phone } = make(50, 2, "friends");
    const team = create("p0");
    asks("p1", team);
    says("p0", "p1", false);
    expect(phone("p1").me!.unmet).toEqual({ n: team, why: "no" });
    asks("p1", team);
    expect(phone("p1").me!.unmet).toBeUndefined();
    enters("p2", key("p0"));
    expect(phone("p1").me!).toMatchObject({ unmet: { n: team, why: "full" }, asks: undefined });
    create("p1");
    expect(phone("p1").me!.unmet).toBeUndefined();
    for (let i = 3; i < 50; i++) create(`p${i}`);
    expect(phone("p2").teams).toHaveLength(40);
    expect(phone("p2").teams![0]!.n).toBe(team);
    expect(game.view("player", 0, new Set(), "p2", true).teams).toHaveLength(phone("p2").teams!.length + phone("p2").moreTeams!);
  });

  test("those left without a team play together, and one alone joins the smallest", () => {
    const two = make(7, 4);
    const team = two.create("p0");
    two.game.next("lobby", -1, 1000);
    expect(two.game.view("host", 0, new Set()).teams!.find((x) => x.n === team)!.size).toBe(1); // the six are strangers to it
    expect(two.game.view("host", 0, new Set()).teams!.map((x) => x.size).toSorted()).toEqual([1, 3, 3]);
    const one = make(4, 3);
    const [a, b] = [one.create("p0"), one.create("p1")];
    one.enters("p2", one.key("p0"));
    one.game.next("lobby", -1, 1000);
    expect([one.at("p2"), one.at("p3")]).toEqual([a, b]);
  });

  test("once the game has begun only the host changes teams, and never over the limit", () => {
    const { game, at, create, asks, enters, quits, key } = make(4, 2);
    const [one, two] = [create("p0"), create("p1")];
    const invitation = key("p0");
    enters("p2", key("p1"));
    enters("p3", invitation);
    game.next("lobby", -1, 1000);
    expect([quits("p0"), asks("p0", two), enters("p1", invitation), game.setLimit(5), game.setTeams(2, 0)]).toEqual([false, false, false, false, false]);
    expect(game.move("p0", two, 0)).toBe(false);
    expect(game.move("p0", null, 0)).toBe(true);
    expect(game.move("p1", one, 0)).toBe(true);
    expect([at("p1"), at("p3")]).toEqual([one, one]);
  });

  test("once the game has begun nobody gets into another team by going out and in again, whatever the sizes: they watch, and choose again before the next one", () => {
    for (const set of [[3, 1], [4, 2], [1], [1, 1], [4, 4, 2], [3, 2], [2, 4, 1, 3]])
      for (const way of ["hall", "friends"] as const)
        for (const points of [false, true]) {
          const { game, join, at, create, enters, key } = make(set.reduce((a, b) => a + b), 4, way);
          let next = 0;
          for (const size of set) {
            const first = `p${next++}`;
            create(first);
            for (let i = 1; i < size; i++) enters(`p${next++}`, key(first));
          }
          round(game, points ? ["p0"] : []);
          for (let who = 0; who < next; who++) {
            const team = at(`p${who}`)!, size = game.view("host", 0, new Set()).teams!.find((x) => x.n === team)!.size;
            game.remove(`p${who}`);
            const back = join();
            expect([at(back), game.choose(back, (teams, me) => teams.enter(me, game.state.teams!.own!.made[0]!.key))]).toEqual([undefined, false]);
            expect(game.view("host", 0, new Set()).teams!.find((x) => x.n === team)!.size).toBe(size - 1);
          }
          game.finish(0);
          game.again(0);
          const last = [...game.players.keys()].at(-1)!;
          create(last);
        }
  });

  test("whoever asked for a place that a lower limit takes away waits no more", () => {
    const { game, create, enters, asks, phone, key } = make(3, 3);
    const team = create("p0");
    enters("p1", key("p0"));
    expect(asks("p2", team)).toBe(true);
    expect(game.setLimit(2)).toBe(true);
    expect(phone("p2").me!.asks).toBeUndefined();
    expect(phone("p0").me!.own!.asking).toEqual([]);
  });

  test("teams that players make get the host's names in turn, none twice, and then their ready ones", () => {
    const { game, create, quits, phone } = make(5, 2);
    const first = create("p0");
    expect(game.setTeamNames(["Leii", "", "Vulturii"])).toBe(true);
    const second = create("p1"), third = create("p2");
    expect(phone("p4").teamNames).toEqual({ [first]: "Leii", [second]: "Vulturii" });
    quits("p0");
    expect(phone("p4").teamNames).toEqual({ [second]: "Vulturii" });
    const again = create("p3"); // the name is free again
    expect(phone("p4").teamNames).toEqual({ [second]: "Vulturii", [again]: "Leii" });
    expect(phone("p4").teams!.map((team) => team.n)).toContain(third);
  });

  test("the limit may be changed as long as every team fits in it, and an old invitation never leads to another team", () => {
    const { game, create, enters, quits, key } = make(5, 4);
    create("p0");
    const old = key("p0");
    for (const id of ["p1", "p2"]) enters(id, old);
    expect([game.setLimit(2), game.setLimit(3), enters("p3", old), game.setLimit(4), enters("p3", old)]).toEqual([false, true, false, true, true]);
    for (const id of ["p0", "p1", "p2", "p3"]) quits(id);
    expect(game.view("host", 0, new Set()).teams).toEqual([]);
    create("p4");
    expect(enters("p0", old)).toBe(false);
    for (const limit of [1, 0, 21, 2.5, NaN, "4", null]) expect(game.setLimit(limit as number)).toBe(false);
    expect(make(0, 4).game.setTeams(0, 0)).toBe(true);
  });

  test("with many teams a leaderboard has the first five, a phone also its own, and the host all", () => {
    const { game, create, phone } = make(9, 2);
    for (let i = 0; i < 9; i++) create(`p${i}`);
    game.setLeaderboard(1);
    round(game, ["p0", "p1", "p2", "p3", "p4", "p5"]);
    game.next("reveal", 0, 0);
    expect(game.view("screen", 0, new Set()).teams!.map((team) => team.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(game.view("screen", 0, new Set(), undefined, true).teams).toHaveLength(5); // also the big screen that the host opened
    expect(game.view("host", 0, new Set()).teams).toHaveLength(9);
    expect(phone("p0").teams).toHaveLength(5);
    expect(phone("p8").teams!.map((team) => team.rank)).toEqual([1, 2, 3, 4, 5, 7]);
    expect(phone("p8").teams!.at(-1)!.n).toBe(game.players.get("p8")!.team!);
  });

  test("again with the same people, their teams stay and start from zero", () => {
    const { game, create, at } = make(3, 2);
    create("p0");
    round(game, ["p0"]);
    game.finish(0);
    const before = ["p0", "p1", "p2"].map(at);
    game.again(0);
    expect(["p0", "p1", "p2"].map(at)).toEqual(before);
    for (const team of game.view("host", 0, new Set()).teams!) expect(team.score).toBe(0);
    expect(Game.create("1", { title: t("Quiz"), slides: [ask], auto: true }, 0, "online").setLimit(4)).toBe(false);
  });
});
