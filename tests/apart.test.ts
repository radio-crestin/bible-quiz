import { describe, expect, test } from "bun:test";
import { ROBOTS, THINGS, likeRobot, nameOf, partsOfSigned, signed } from "../src/shared/names";
import { type Way, isRobot } from "../src/shared/protocol";
import type { Slide } from "../src/shared/quiz";
import { BOARD_AFTER_MS, sameChoice } from "../src/shared/score";
import { ALONE_RIGHT_MS, ALONE_WRONG_MS, Game, LEAD_MS, MAX_IN, NAMES, READY_MS, SOON_MS, WAIT_MS } from "../src/worker/game";
import { robotAnswer, someRobots } from "../src/worker/robots";

/** Games that move by themselves: with friends, online and alone. */
const t = (s: string) => ({ ro: s, en: s });
const ask = (text: string, showText = true): Slide => ({
  type: "question", text: t(text), showText, seconds: 20, points: 1000, reference: t("Genesis 6"),
  options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }],
});
const make = (way: "friends" | "online", slides = [ask("One"), ask("Two", false)]) => Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides, auto: true }, 0, way);
const KEY = "hash-of-";
/** Joins them; a name in capitals did not agree to be shown. */
const join = (game: Game, names: string[], now = 0) => {
  const here = new Set(game.players.keys());
  for (const n of names) {
    here.add(n);
    game.join(n, n, "secret", here, now, n === n.toUpperCase() ? undefined : KEY + n);
  }
  return here;
};
/** Moves the game by its own clock alone, up to this phase. */
const until = (game: Game, phase: string, index?: number) => {
  for (let steps = 0; steps < 50 && !(game.state.phase === phase && (index ?? game.state.index) === game.state.index); steps++) {
    expect(game.due).toBeGreaterThan(0); // never waits for a host
    game.tick(game.due!);
  }
  expect(game.state.phase).toBe(phase as never);
};
const answers = (game: Game, given: Record<string, [ok: boolean, ms: number]>) => {
  for (const [who, [ok, ms]] of Object.entries(given)) expect(game.answer(who, game.state.index, [ok ? 0 : 1], game.state.opensAt + ms)).toBe(true);
};

describe("an online lobby", () => {
  test("starts a minute after the first of those who wait came, whoever else comes or goes", () => {
    const game = make("online");
    let here = join(game, ["ana"], 1000);
    game.gather(here, 1000);
    expect(game.due).toBe(1000 + WAIT_MS);
    for (const [name, at] of [["dan", 5000], ["eva", 59_000]] as const) {
      here = join(game, [name], at);
      game.gather(here, at);
      expect(game.due).toBe(1000 + WAIT_MS); // nobody makes the others wait longer
    }
    for (const name of ["dan", "eva"]) game.players.get(name)!.left = 59_400;
    game.gather(new Set(["ana"]), 59_500);
    expect(game.due).toBe(59_500 + SOON_MS); // robots have just come to her
    game.gather(here, 59_900);
    expect(game.due).toBe(1000 + WAIT_MS);
    expect(game.tick(1000 + WAIT_MS - 1)).toBe(false);
    expect(game.tick(1000 + WAIT_MS)).toBe(true);
    expect([game.state.phase, game.players.size]).toEqual(["ready", 3]);
  });

  test("once the first one has left, whoever came later has a minute of their own", () => {
    const game = make("online"), here = join(game, ["ana"], 1000);
    join(game, ["dan"], 41_000);
    game.gather(here, 1000);
    game.gather(new Set(["dan"]), 50_000);
    expect(game.due).toBe(41_000 + WAIT_MS);
  });

  test("starts at once when everyone here is ready, even one alone", () => {
    const game = make("online");
    const here = join(game, ["ana", "dan"], 1000);
    game.players.get("ana")!.ready = true;
    game.gather(here, 1000);
    expect(game.due).toBe(1000 + WAIT_MS);
    game.gather(new Set(["ana"]), 2000);
    expect(game.tick(2000)).toBe(true);
  });

  test("another name may be written there, which the others then see, but none that somebody has", () => {
    const game = make("online"), here = join(game, ["ana", "DAN"]);
    const seen = () => game.view("player", 1000, here, "ana").names!.map((p) => p.name);
    expect(seen()).toEqual(["ana"]); // he did not want to be seen
    expect([game.rename("DAN", "Ana"), game.rename("DAN", "Robot 3"), game.rename("DAN", "Cortul Vesel")]).toEqual([false, false, true]);
    expect(seen()).toEqual(["ana", "Cortul Vesel"]);
    expect([game.rename("ana", "cortul vesel"), game.rename("ana", "Ana"), game.join("eva", "dan", "s", here, 0)]).toMatchObject([false, true, { name: "dan" }]); // the old name is free again
  });

  test("forgets who left it, and takes nobody once it began or is full", () => {
    const game = make("online");
    let here = join(game, ["ana", "dan"]);
    game.players.get("dan")!.left = 1000;
    game.gather(new Set(["ana"]), 5000);
    expect(game.players.has("dan")).toBe(true); // a phone that only blinked
    game.gather(new Set(["ana"]), 20_000);
    expect(game.players.has("dan")).toBe(false);

    here = join(game, Array.from({ length: MAX_IN.online - 1 }, (_, i) => `p${i}`));
    expect(game.join("one-more", "one-more", "s", here, 0)).toBe("full");
    game.gather(here, 21_000);
    expect(game.due).toBe(21_000 + SOON_MS); // nobody else fits: why wait
    game.tick(game.due!);
    expect(game.join("late", "late", "s", here, 60_000)).toBe("started");
  });
});

test("online, whoever looks away in the lobby keeps their place, also when the phone lets go of the line", () => {
  const game = make("online"), here = join(game, ["ana", "dan", "eva"]);
  game.gather(here, 1000);
  Object.assign(game.players.get("eva")!, { away: 2000, left: 3000 });
  here.delete("eva");
  game.gather(here, 16_000);
  expect([...game.players.keys()]).toEqual(["ana", "dan", "eva"]);
  expect(game.due).toBe(WAIT_MS); // the others don't wait for it
  game.tick(game.due!);
  expect(game.paused(here).more + game.paused(here).names.length).toBe(1);
});

test("online, whoever looked away and never came back is forgotten in the end, where nobody else came", () => {
  const game = make("online");
  join(game, ["ana"]);
  Object.assign(game.players.get("ana")!, { away: 2000, left: 3000 });
  game.gather(new Set(), 200_000);
  expect(game.players.size).toBe(1);
  game.gather(new Set(), 304_000);
  expect(game.players.size).toBe(0);
});

describe("robots", () => {
  const robots = (game: Game) => [...game.players.values()].filter(isRobot);
  const some = (n: number) => Math.floor(Math.random() * n);

  test("come only to one person who is still alone in the last seconds, and go as soon as that is not so, whoever comes and leaves", () => {
    const seen = { came: 0, went: 0, left: 0 }, rarest = () => Math.min(seen.came, seen.went, seen.left);
    for (let round = 0; round < 600 || (rarest() < 6 && round < 20_000); round++) { // until each of them has really happened
      const game = make("online"), here = new Set<string>();
      if (round % 2) game.state.battle = { country: "RO" };
      let now = 1e12;
      for (let step = 0; step < 25 && game.state.phase === "lobby"; step++) {
        now += some(15_000);
        const what = some(5); // else nothing happens but time
        if (what === 0 || !step) join(game, [`p${step}`], now), here.add(`p${step}`);
        if (what === 1) for (const id of [...here].slice(0, 1 + some(2))) here.delete(id), (game.players.get(id)!.left = now);
        const had = robots(game).length, due = game.state.movesAt, start = Math.min(...[...here].map((id) => game.players.get(id)!.came)) + WAIT_MS;
        const people = [...game.players.values()].filter((p) => !isRobot(p) && (here.has(p.id) || now <= p.left + 10_000));
        const came = game.gather(here, now), have = robots(game).length;
        expect([...game.players.keys()].filter((id) => !isRobot({ id }))).toEqual(people.map((p) => p.id));
        expect(came).toBe(here.size === 1 && !had && now >= start - SOON_MS);
        expect(have).toBe(here.size !== 1 ? 0 : came ? have : had);
        if (came) expect(have).toBeWithin(2, round % 2 ? 3 : 5); // a map has room for two
        expect(game.state.robotsAt).toBe(here.size === 1 && !have ? start - SOON_MS : 0);
        expect(game.state.movesAt).toBe(!here.size ? 0 : came ? now + SOON_MS : have ? due! : start);
        seen.came += Number(came);
        seen.went += Number(had && !have);
        seen.left += Number(had && !have && !here.size);
        game.tick(now);
      }
    }
    expect(rarest()).toBeGreaterThan(5);
  });

  test("have a first name that their players' language has, and none that is taken; no person says that they are a robot", () => {
    const is = (lang: "ro" | "en") => ({ name }: { name: string }) => ROBOTS[lang].includes(name);
    for (let i = 0; i < 50; i++) {
      const ro = someRobots(4), en = someRobots(4, ["en"]), both = someRobots(4, ["en", "ro"]);
      expect([ro.every(is("ro")), en.every(is("en")), both.every(is("ro"))]).toEqual([true, true, true]);
      expect(ro.every(isRobot)).toBe(true); // the pages put the sign of a robot beside these
      expect(someRobots(4, undefined, (name) => name.startsWith("C")).some(({ name }) => name.startsWith("C"))).toBe(false);
    }
    const names = [...ROBOTS.ro, ...ROBOTS.en], funny = new Set(THINGS.flatMap(([ro, , en]) => [ro, en]));
    expect(names.filter((name) => nameOf(name) !== name || likeRobot(name) || funny.has(name))).toEqual([]); // a person may be called so too
    expect(nameOf(signed("Ana"))).toBe("Ana"); // and cannot type what brings the sign
    expect(partsOfSigned(`1 point behind ${signed("Ana")}!`)).toEqual(["1 point behind ", "Ana", "!"]);
  });

  test("give their name to a person who is called the same, who is never refused for it", () => {
    for (let i = 0; i < 40; i++) {
      const game = make("online"), here = join(game, ["ana"], 1000);
      game.gather(here, 1000 + WAIT_MS - SOON_MS);
      const [robot, second] = robots(game), had = robot!.name;
      expect(typeof game.join("same", had.toUpperCase(), "h", here, 0)).toBe("object");
      expect(game.rename("ana", second!.name)).toBe(true);
      const names = [...game.players.values()].map((p) => p.name.toLowerCase());
      expect([new Set(names).size, game.players.get("same")!.name]).toEqual([names.length, had.toUpperCase()]);
    }
  });

  test("are two to four, each with another name", () => {
    const counts = new Set(Array.from({ length: 200 }, () => {
      const all = someRobots();
      expect(new Set(all.map((r) => r.name)).size).toBe(all.length);
      return all.length;
    }));
    expect([...counts].sort()).toEqual([2, 3, 4]);
  });

  test("give one that can be given, in time, and are right as often as they are good", () => {
    for (const rights of [[1, 0], [1, 0, 0, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1, 0]]) for (const seconds of [5, 20, 240]) {
      const slide = { ...ask("?"), seconds, options: rights.map((r, i) => ({ text: t(`${i}`), correct: Boolean(r) })) } as Extract<Slide, { type: "question" }>;
      const right = rights.flatMap((r, i) => (r ? [i] : []));
      for (const skill of [0, 1]) for (let i = 0; i < 50; i++) {
        const { choice, ms } = robotAnswer(skill, slide, seconds);
        expect(sameChoice(choice, right)).toBe(skill === 1);
        expect(choice.length > 0 && choice.every((n) => n in rights)).toBe(true);
        expect(ms).toBeWithin(500, seconds * 1000);
      }
    }
  });

  test("answer every question, can be beaten and can win, and are on no leaderboard", () => {
    const places = new Set<number>();
    for (let round = 0; round < 60; round++) {
      const game = make("online", [ask("One"), ask("Two"), ask("Three")]);
      const here = join(game, ["ana"], 1e12);
      expect(game.gather(here, 1e12 + WAIT_MS)).toBe(true);
      for (const index of [0, 1, 2]) {
        until(game, "open", index);
        expect(game.allAnswered(here)).toBe(false);
        answers(game, { ana: [index !== 1, 6000] });
        expect(game.allAnswered(here)).toBe(true); // nobody waits for a robot
        until(game, "reveal", index);
        for (const r of robots(game)) expect(r.result).toMatchObject({ answered: true });
      }
      until(game, "podium");
      const view = game.view("player", 0, here, "ana");
      expect(view.top!.length).toBe(1 + robots(game).length);
      places.add(view.me!.rank);
      expect(game.results().map((r) => r.name)).toEqual(["ana"]);
    }
    expect(places.size).toBeGreaterThan(1);
  });
});

describe.each(["friends", "online"] as const)("a game %s", (way) => {
  test("goes from its start to the podium by itself, and shows every question and the scores on the phones", () => {
    const game = make(way);
    const here = join(game, ["ana", "dan"]);
    expect(game.next("lobby", -1, 1000)).toBe(true);
    for (const [index, text] of ["One", "Two"].entries()) { // the second one is read aloud in a hall
      until(game, "ready", index);
      expect(game.state.opensAt - game.state.since).toBe(READY_MS);
      expect(game.view("player", 0, here, "ana").slide).toMatchObject({ text: t(text) });
      until(game, "open", index);
      const open = game.view("player", 0, here, "ana");
      expect(JSON.stringify(open)).not.toMatch(/"correct"|"reference"|"counts"|"top"/);
      answers(game, { ana: [true, 1000], dan: [true, 3000] });
      until(game, "reveal", index);
      const closed = game.view("player", 0, here, "dan");
      expect(closed.top?.map((p) => p.name)).toEqual(index ? undefined : ["ana", "dan"]); // in the middle of the game; at its end, the podium has them
      expect(closed.me).toMatchObject({ rank: 2, result: { behind: { name: "ana" } } }); // each always sees their own place
      expect(closed.movesAt).toBeGreaterThan(0);
      game.tick(game.due!); // the leaderboard was with the answer: no board of its own
      expect(game.state.phase).toBe(index ? "podium" : "ready");
    }
    expect(game.view("player", 0, here, "dan").me).toMatchObject({ rank: 2, hits: 2 });
  });

  test("shows the leaderboard on the phones only as often as was set", () => {
    for (const [every, after] of [[undefined, [1, 2, 3]], [2, [2, 4]], [0, []]] as const) {
      const game = make(way, Array.from({ length: 6 }, (_, i) => ask(`Question ${i}`)));
      const here = join(game, ["ana", "dan"]);
      game.setLeaderboard(every);
      game.next("lobby", -1, 1000);
      const shown: number[] = [];
      for (let index = 0; index < 6; index++) {
        until(game, "reveal", index);
        if (game.view("player", 0, here, "ana").top) shown.push(index + 1);
      }
      expect(shown).toEqual([...after]);
      until(game, "podium");
      expect(game.view("player", 0, here, "ana").top).toHaveLength(2);
    }
  });

  test("ends when everyone has been away for a while, and not before", () => {
    const game = make(way);
    join(game, ["ana", "dan"]);
    expect(game.deserted(new Set(), 1e6)).toBe(false); // nothing began
    game.next("lobby", -1, 1000);
    game.players.get("ana")!.left = 10_000;
    game.players.get("dan")!.left = 30_000;
    expect(game.deserted(new Set(["ana"]), 200_000)).toBe(false);
    expect(game.deserted(new Set(), 80_000)).toBe(false);
    expect(game.deserted(new Set(), 100_000)).toBe(true);
  });

  test("goes on for the others while somebody looks away, who is told of by name only if they agreed to be shown", () => {
    const game = make(way), here = join(game, ["ana", "dan", "eva", "ion", "luca", "MIA"]);
    if (way === "friends") game.players.get("MIA")!.hidden = true; // there nobody is asked, but the rule is the same
    const paused = (...who: string[]) => ({ names: who.map((id) => ({ id, name: id })), more: 1 }); // and MIA, who did not agree
    expect(game.paused(here)).toEqual({ names: [], more: 0 });
    game.next("lobby", -1, 1000);
    until(game, "open");
    const { due } = game, at = game.state.opensAt + 1000;
    let last = at;
    const away = (...who: string[]) => who.forEach((id) => (game.players.get(id)!.away = ++last));
    away("dan", "MIA");
    for (const seen of [game.view("player", at, here, "ana"), game.view("screen", at, here)]) expect(seen.paused).toEqual(paused("dan"));
    expect(game.view("player", at, here).paused).toBeUndefined(); // a phone with only the code
    expect(game.due).toBe(due); // nothing stopped
    game.pause(at);
    expect(game.due).toBe(due);
    away("eva", "ion", "luca");
    expect(game.paused(here).names.map((p) => p.id)).toEqual(["luca", "ion", "eva"]);
    expect(game.paused(here).more).toBe(2);
    game.players.get("luca")!.gone = at; // said that they leave: not away, but out
    here.delete("ion"); // and the line of one who is away fell
    expect(game.paused(here)).toEqual(paused("ion", "eva", "dan"));
    for (const p of game.players.values()) p.away = undefined;
    here.add("ion");
    expect(game.view("player", at, here, "ana").paused).toBeUndefined();
  });

  test("waits for whoever looked away during the question, not for who was away long before", () => {
    const game = make(way), here = join(game, ["ana", "dan"]);
    game.next("lobby", -1, 1000);
    until(game, "open");
    answers(game, { ana: [true, 1000] });
    const dan = game.players.get("dan")!;
    dan.away = game.state.opensAt + 500;
    expect(game.allAnswered(here)).toBe(false);
    dan.away = game.state.opensAt - 60_000;
    expect(game.allAnswered(here)).toBe(true);
    dan.left = game.state.opensAt + 500; // away for long, and only now the line fell
    expect(game.allAnswered(new Set(["ana"]))).toBe(true);
    game.close(game.state.opensAt + 2000);
    expect([game.players.get("ana")!.asked, dan.asked]).toEqual([1, undefined]); // not counted as one they got wrong
  });

  test("goes on after the site restarts, with everyone whose phone comes back", () => {
    const now = 1e12, back = now + 2000;
    const lobby = make("online");
    join(lobby, ["ana", "dan"], now);
    lobby.restarted(new Set(), now);
    lobby.gather(new Set(["ana"]), back); // hers came back first
    expect([...lobby.players.keys()]).toEqual(["ana", "dan"]);

    const game = make(way);
    join(game, ["ana", "dan", "eva"], now);
    game.players.get("eva")!.left = now - 90_000;
    game.next("lobby", -1, now);
    game.restarted(new Set(), now);
    expect(game.deserted(new Set(), back)).toBe(false);
    expect(game.players.get("eva")!.left).toBe(now - 90_000); // gone long before
    until(game, "open");
    answers(game, { ana: [true, 1000] });
    expect(game.allAnswered(new Set(["ana"]))).toBe(false); // the other one may still answer
  });
});

test("whoever did not agree is on no board, takes no place, and learns their own", () => {
  const game = make("online");
  const here = join(game, ["ana", "DAN", "eva"]);
  const lobby = game.view("player", 0, here, "ana");
  expect(lobby.names!.map((p) => p.name)).toEqual(["ana", "eva"]);
  expect(lobby.unnamed).toBe(1);
  game.next("lobby", -1, 1000);
  until(game, "open", 0);
  answers(game, { ana: [true, 1000], DAN: [true, 2000], eva: [true, 3000] });
  until(game, "reveal", 0);
  for (const phase of ["reveal", "podium"]) {
    until(game, phase);
    for (const who of ["ana", "eva"]) {
      const seen = game.view("player", 0, here, who);
      expect(JSON.stringify(seen)).not.toContain("DAN");
      expect(seen.top!.map((p) => [p.name, p.rank])).toEqual([["ana", 1], ["eva", 2]]); // no gap that gives them away
      expect(seen.unnamed).toBe(1); // and that somebody is not counted, without who or how well
    }
    expect(game.view("player", 0, here, "DAN").me).toMatchObject({ rank: 2, shown: false });
  }
  expect(game.results().map((r) => r.userId)).toEqual([`${KEY}ana`, `${KEY}eva`]);
});

test("the same points are the same place, and whoever is hidden moves nobody's, also when they are level", () => {
  const game = make("online");
  const here = join(game, ["ana", "DAN", "eva", "ion"]);
  game.next("lobby", -1, 1000);
  until(game, "open", 0);
  answers(game, { ana: [true, 1000], DAN: [true, 1000], eva: [true, 1000], ion: [true, 3000] });
  until(game, "reveal", 0);
  expect(game.view("player", 0, here, "ana").top!.map((p) => [p.name, p.rank])).toEqual([["ana", 1], ["eva", 1], ["ion", 3]]);
  expect(game.view("player", 0, here, "DAN").me!.rank).toBe(1);
  expect(game.results().map((r) => r.name)).toEqual(["ana", "eva", "ion"]); // the public list keeps this order
});

test("a hall, friends and a battle for a map, which is won by regions, keep nothing for the leaderboard, whatever is sent", () => {
  for (const [way, country] of [["friends"], ["online", "RO"]] as const) {
    const game = make(way);
    if (country) game.state.battle = { country };
    join(game, ["ana", "eva"]);
    game.next("lobby", -1, 0);
    until(game, "open", 0);
    answers(game, { ana: [true, 100], eva: [false, 100] });
    until(game, "podium");
    expect([way, game.players.get("ana")!.score > 0, game.results()]).toEqual([way, !country, []]); // in a battle the points are those of the map
  }
});

test("faster right answers bring more points, and any right answer more than a wrong one", () => {
  const game = make("online");
  const here = join(game, ["slow", "wrong", "fast"]);
  game.next("lobby", -1, 0);
  until(game, "open", 0);
  expect(game.state.opensAt).toBe(READY_MS + LEAD_MS);
  answers(game, { slow: [true, 19_000], wrong: [false, 100], fast: [true, 900] });
  until(game, "reveal", 0);
  expect(game.view("player", 0, here, "wrong").top!.map((p) => p.name)).toEqual(["fast", "slow", "wrong"]);
});

describe("a pause to read", () => {
  const WHY = { ...ask("One"), explanation: t("God told him how to build it") } as Slide;
  const told = (way: "friends" | "online" | "alone", leaderboardEvery = 0) => {
    const game = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: [WHY, ask("Two"), { type: "info", text: t("Rest"), body: t("") }, ask("Three")], auto: true, leaderboardEvery }, 0, way);
    game.join("ana", "ana", "s", new Set(), 0);
    game.next("lobby", -1, 0);
    game.tick(game.due!);
    game.answer("ana", 0, [0], game.state.opensAt + 100);
    game.close(game.state.opensAt + 200);
    return game;
  };
  const here = new Set(["ana"]);
  const seen = (game: Game) => game.view("player", 0, here, "ana");

  test("stops the game for as long as they like, and it goes on with one press", () => {
    for (const way of ["friends", "alone"] as const) {
      const game = told(way, way === "alone" ? 1 : 0), now = game.state.since + 1000; // alone nobody waits for a leaderboard
      game.setAuto(false, now);
      expect([game.due, seen(game).held]).toEqual([null, true]);
      expect(game.tick(now + 3_600_000)).toBe(false);
      game.setAuto(true, now + 3_600_000);
      expect(game.tick(now + 3_600_000)).toBe(true);
      expect([game.state.phase, game.state.index, seen(game).held]).toEqual(["ready", 1, false]);
    }
  });

  test("a second press of the same kind changes nothing, and a question that is on is never paused", () => {
    const game = told("friends");
    const due = game.due;
    game.setAuto(true, game.state.since + 500); // it is not paused: this skips nothing
    expect(game.due).toBe(due);
    game.tick(due!);
    for (const phase of ["ready", "open"]) {
      expect(game.state.phase as string).toBe(phase);
      const due = game.due!;
      game.setAuto(false, due - 1000);
      expect([game.due, game.state.held]).toEqual([due, false]);
      game.tick(due);
    }
  });

  test("the pause ends with what it was for", () => {
    const game = told("alone");
    game.setAuto(false, game.state.since);
    expect(game.next("reveal", 0, 50_000)).toBe(true);
    expect([game.state.held, game.due! > 50_000]).toEqual([false, true]);
  });

  test("where the leaderboard comes with the answer on the phones, it is still shown after a pause", () => {
    const game = told("friends", 1), now = game.state.since + 1000;
    game.setAuto(false, now);
    game.setAuto(true, now + 90_000);
    expect(game.due).toBe(now + 90_000 + BOARD_AFTER_MS);
  });

  test("alone, after a window lay over the explanation there is its whole time again", () => {
    const game = told("alone"), whole = game.due! - game.state.since;
    game.setAuto(false, game.state.since + 1000);
    game.setAuto(true, 50_000, true);
    expect(game.due).toBe(50_000 + whole);
  });

  test("online nobody stops the others", () => {
    const game = told("online"), { due } = game;
    game.setAuto(false, game.state.since + 1000);
    expect([game.due, game.state.held]).toEqual([due, false]);
  });

  test("alone, whoever paused and went away finds it still paused", () => {
    const game = told("alone");
    game.setAuto(false, game.state.since + 1000);
    game.pause(game.state.since + 2000);
    game.resume(900_000);
    expect([game.state.phase, game.state.index, game.due, game.state.held]).toEqual(["reveal", 0, null, true]);
  });
});

describe("alone", () => {
  const start = (slides: Slide[], now = 1e12) => {
    const game = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides, auto: true }, now, "alone");
    game.join("me", "", "secret", new Set(), now);
    game.next("lobby", -1, now);
    return game;
  };
  const info: Slide = { type: "info", text: t("Read"), body: t("This") };

  const here = new Set(["me"]);

  test("goes on by itself from the first slide to the end, with a moment for each answer and a longer one after a mistake", () => {
    const game = start([info, ask("One"), ask("Two"), ask("Three")]);
    const stays: number[] = [];
    until(game, "open", 1);
    answers(game, { me: [true, 2000] });
    expect(game.allAnswered(here)).toBe(true);
    game.close(game.state.opensAt + 2000);
    stays.push(game.due! - game.state.since);
    until(game, "open", 2);
    answers(game, { me: [false, 2000] });
    game.close(game.state.opensAt + 2000);
    stays.push(game.due! - game.state.since);
    until(game, "reveal", 3); // not answered: its clock closed it
    expect(game.players.get("me")!.result).toMatchObject({ answered: false });
    stays.push(game.due! - game.state.since);
    expect(stays).toEqual([ALONE_RIGHT_MS, ALONE_WRONG_MS + 450, ALONE_WRONG_MS + 450]); // "Noah", the right answer, is one word
    until(game, "podium");
    expect(game.view("player", 2e12, here, "me")).toMatchObject({ phase: "podium", me: { hits: 1 }, players: 1 });
    expect(game.results()).toEqual([]);
  });

  test("a press goes on at once, and a second one in a hurry neither skips the next question nor answers it", () => {
    const game = start([ask("One"), ask("Two")]);
    until(game, "open", 0);
    answers(game, { me: [true, 2000] });
    const at = game.state.opensAt + 2000;
    game.close(at);
    expect(game.view("player", at, here, "me").movesAt).toBe(at + ALONE_RIGHT_MS); // its button shows how long it waits
    expect(game.next("reveal", 0, at + 500)).toBe(true);
    for (const ms of [501, 650, 900]) expect(game.next("reveal", 0, at + ms)).toBe(false);
    expect([game.state.phase, game.state.index, game.answers.size]).toEqual(["ready", 1, 0]);
    // The press that comes just after the game went on by itself is late, too.
    until(game, "reveal", 1);
    const due = game.due!;
    game.tick(due);
    expect(game.next("reveal", 1, due + 1)).toBe(false);
    expect(game.state.phase).toBe("podium");
  });

  test("stands still while its player is away, and then goes on from the same place with the same time left", () => {
    const much = 5 * 3_600_000;
    for (const phase of ["info", "ready", "open", "reveal"] as const) {
      const game = start([info, ask("One"), ask("Two")]);
      if (phase !== "info") until(game, phase, 1);
      const { index } = game.state, went = game.state.since + 1500, left = game.due! - went, back = went + much;
      game.pause(went);
      game.pause(went + 1000); // the page was hidden, and then its line fell too
      expect([phase, game.state.phase, game.due, game.tick(back)]).toEqual([phase, phase, null, false]);
      expect(game.view("player", back, here, "me").frozen).toBe(went);
      expect(game.deserted(new Set(), back)).toBe(false); // the room itself says for how long they may come back
      game.resume(back);
      expect([game.state.phase, game.state.index, game.due]).toEqual([phase, index, back + left]);
      expect(game.view("player", back, here, "me").frozen).toBeUndefined();
      game.resume(back + 1000); // told twice, as a page that finds its line again does
      expect(game.due).toBe(back + left);
    }
  });

  test("the time away is no part of how fast an answer was", () => {
    const [whole, broken] = [start([ask("One")]), start([ask("One")])];
    for (const game of [whole, broken]) until(game, "open", 0);
    const { opensAt } = broken.state;
    broken.pause(opensAt + 3000);
    expect(broken.answer("me", 0, [0], opensAt + 4000)).toBe(false);
    broken.resume(opensAt + 90_000);
    expect(broken.answer("me", 0, [0], opensAt + 92_000)).toBe(true);
    answers(whole, { me: [true, 5000] });
    expect(broken.answers.get("me")).toEqual(whole.answers.get("me")!);
  });

  test("a new version of the site finds it as it was, also one that the version before had paused in its own way", () => {
    const now = 1e12, off = 20_000, game = start([ask("One"), ask("Two")], now - 60_000);
    until(game, "open", 0);
    const stopped = game.state.opensAt + 2000, left = game.due! - stopped;
    game.restarted(new Set(), stopped + off, off);
    game.resume(stopped + off + 3000);
    expect([game.state.phase, game.due]).toEqual(["open", stopped + off + 3000 + left]);

    const old = start([ask("One"), ask("Two")], now);
    Object.assign(old.state, { phase: "ready", opensAt: 0, closesAt: 0, movesAt: 0, held: true });
    old.restarted(new Set(), now + off, off);
    old.resume(now + 50_000);
    expect([old.state.phase, old.state.held, old.due! > now + 50_000]).toEqual(["ready", false, true]);
    until(old, "reveal", 0);
    old.state.movesAt = 0;
    old.resume(now + 900_000);
    expect(old.due).toBeGreaterThan(now + 900_000);
  });

  test("has one place, and starts again at once, with the same quiz or another", () => {
    const game = start([ask("One")]);
    expect(game.join("you", "Ruth1", "secret", new Set(["me"]), 1e12)).toBe("full");
    game.finish(2e12);
    game.again(3e12);
    expect([game.state.phase, game.state.index, game.players.get("me")!.score]).toEqual(["ready", 0, 0]);
    game.finish(4e12);
    game.again(5e12, { quizId: "other", title: t("Other"), slides: [info], auto: true });
    expect([game.state.phase, game.state.title.en]).toEqual(["info", "Other"]);
  });
});

describe("a big screen is an extra", () => {
  const quiz = (n: number) => Array.from({ length: n }, (_, i) => ask(`Q${i + 1}`));
  /** A game of the first two ways, played to its end: what each phase told a phone and a screen. */
  const played = (way: "hall" | "friends", screens: number) => {
    const game = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: quiz(4), auto: true, leaderboardEvery: 2 }, 0, way);
    const here = join(game, ["ana", "dan"]);
    game.screens = screens;
    game.next("lobby", -1, 0);
    const seen: { phase: string; index: number; phone: ReturnType<Game["view"]>; screen: ReturnType<Game["view"]> }[] = [];
    for (let steps = 0; steps < 60; steps++) {
      const { phase, index } = game.state;
      if (phase === "open") answers(game, { ana: [true, 1000], dan: [index > 1, 3000] });
      seen.push({ phase, index, phone: game.view("player", 0, here, "ana"), screen: game.view("screen", 0, here) });
      if (phase === "podium") break;
      game.tick(game.due!);
    }
    return seen;
  };

  test("the phones show every leaderboard and the podium, with or without one, whoever leads", () => {
    for (const way of ["hall", "friends"] as const) for (const screens of [0, 1]) {
      const seen = played(way, screens), what = `${way}, ${screens} screens`;
      const boards = seen.filter((s) => s.phase !== "podium" && s.phone.top);
      expect([what, ...boards.map((s) => s.index)]).toEqual([what, 1]); // after 2 of the 4 questions, and the end is the podium
      expect([what, boards[0]!.phase]).toEqual([what, way === "friends" && !screens ? "reveal" : "board"]); // with a host or a screen it has a moment of its own
      expect(boards[0]!.phone.top!.map((p) => p.name)).toEqual(["ana", "dan"]);
      if (screens) expect(boards[0]!.screen.top!.map((p) => p.name)).toEqual(["ana", "dan"]);
      expect(seen.at(-1)!.phone.top!.map((p) => p.name)).toEqual(["ana", "dan"]);
      expect(seen.every((s) => s.phone.screens === screens)).toBe(true);
      for (const { phase, phone, screen } of seen) if (phase === "ready" || phase === "open") for (const v of [phone, screen]) expect(JSON.stringify(v)).not.toMatch(/"correct"|"counts"|"reference"/);
      expect(seen.filter((s) => s.phase === "reveal").map((s) => s.phone.boardNext)).toEqual([false, boards[0]!.phase === "board", false, false]);
    }
  });

  test("no leaderboard is lost, nor shown twice, when a big screen opens or closes while the answer shows", () => {
    for (const [before, after] of [[1, 0], [0, 1]] as const) {
      const game = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: quiz(2), auto: true, leaderboardEvery: 1 }, 0, "friends");
      const here = join(game, ["ana", "dan"]);
      game.screens = before;
      game.next("lobby", -1, 0);
      const boards: string[] = [];
      for (let steps = 0; game.state.phase !== "podium" && steps < 30; steps++) {
        const { phase, index } = game.state;
        if (phase === "open") answers(game, { ana: [true, 1000], dan: [false, 3000] });
        if (phase === "reveal") game.screens = after;
        const { top, boardNext } = game.view("player", 0, here, "ana");
        if (top) boards.push(`${phase} ${index}`);
        if (phase === "reveal" && index === 0) expect(boardNext).toBe(before > 0); // what the phone says comes next, comes
        game.tick(game.due!);
      }
      expect(boards).toEqual([before ? "board 0" : "reveal 0"]);
    }
  });

  test("whoever opened the game plays too or just hosts it, and may change that until the start alone", () => {
    const game = make("friends");
    join(game, ["ana"]);
    expect([game.setLed(true), game.led, game.setLed(false), game.led]).toEqual([true, true, true, false]);
    game.setLed(true);
    game.next("lobby", -1, 0);
    expect([game.setLed(false), game.led]).toEqual([false, true]);
    game.finish(1000);
    expect(game.setLed(false)).toBe(false);
    game.again(2000);
    expect(game.setLed(false)).toBe(true);
    expect(make("online").setLed(true)).toBe(false);
    expect(Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: quiz(1), auto: true }, 0, "alone").setLed(true)).toBe(false);
  });

  test("among hundreds a phone is told of some names and how many there are; whoever opened the game of all", () => {
    const game = make("friends");
    const here = join(game, Array.from({ length: 300 }, (_, i) => `p${i}`));
    const phone = game.view("player", 0, here, "p299");
    expect([phone.names!.length, phone.moreNames]).toEqual([NAMES, 300 - NAMES]);
    expect(game.view("player", 0, here, "p0", true).names).toHaveLength(300);
    expect(game.join("late", "late", "s", here, 0)).toMatchObject({ name: "late" });
  });
});

test("who hears the game: every player alone, online and in different places; in one room whoever opened it; and they may silence the players, or not", () => {
  const here = new Set(["a", "b"]);
  const start = (way: Way, apart = false) => {
    const game = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: [ask("One")], auto: true }, 0, way, apart);
    for (const id of here) game.join(id, id, "h", here, 0);
    return game;
  };
  /** Another player, whoever opened the game as they play or host, and a big screen. */
  const heard = (game: Game) => {
    const opener = game.led ? game.view("host", 0, here, undefined, true) : game.view("player", 0, here, "a", true), player = game.view("player", 0, here, "b");
    expect([player.muted, player.apart, opener.muted, opener.apart]).toEqual([undefined, undefined, game.muted, Boolean(game.state.apart)]);
    return [player.sounds, opener.sounds, game.view("screen", 0, here).sounds].map(Boolean);
  };
  for (const way of ["alone", "online"] as const) {
    const game = start(way);
    expect(game.view("player", 0, here, "a").sounds).toBe(true);
    expect([game.mute(true), game.hear(true) || game.setApart(true), game.view("player", 0, here, "a").sounds]).toEqual([false, false, true]);
  }
  for (const way of ["friends", "hall"] as const) {
    const game = start(way);
    expect([game.muted, heard(game)]).toEqual([true, [false, true, false]]); // in one room, nothing said: only whoever opened it
    game.screens = 1;
    expect(heard(game)).toEqual([false, false, false]); // the big screen sounds in their place
    expect([game.hear(true), game.hear(true), heard(game), game.hear(false)]).toEqual([true, false, [false, true, false], true]); // or both do
    game.screens = 0;
    expect([game.mute(true), game.mute(false), heard(game)]).toEqual([false, true, [true, true, false]]);
    expect([game.setApart(true), game.muted, heard(game)]).toEqual([true, false, [true, true, false]]);
    expect([game.mute(true), heard(game)]).toEqual([true, [false, true, false]]); // in different places too
    expect([game.setApart(true), game.muted]).toEqual([false, true]); // the same answer again changes nothing
    expect([game.setApart(false), game.muted, game.setApart(true), game.muted]).toEqual([true, true, true, false]); // another answer: as that asks for
    game.screens = 1;
    expect(heard(game)).toEqual([true, way === "friends", false]);
  }
});

describe("what the others answered", () => {
  const game = make("online", [ask("One"), { type: "info", text: t("Rest"), body: t("A while") }]);
  const here = join(game, ["ana", "dan", "EVA", "ION", "gone", "silent"]);
  const seen = () => ["ana", "dan", "EVA", "silent"].flatMap((id) => [JSON.stringify(game.view("player", 0, here, id).slide), JSON.stringify(game.chosen(id, here))]).join();

  test("is told to nobody before the question is over, whoever asks and however many have answered", () => {
    for (const phase of ["lobby", "ready", "open"]) {
      until(game, phase, game.state.index < 0 && phase !== "lobby" ? 0 : undefined);
      if (phase === "open") answers(game, { ana: [true, 1000], dan: [false, 1500], EVA: [false, 2000], ION: [true, 1200] });
      expect(seen()).not.toMatch(/counts|names|"dan"/);
      expect(game.chosen("ana", here)).toBeNull();
      if (phase === "lobby") game.next("lobby", -1, 1000);
    }
  });

  test("then every phone has the numbers, and whoever asks the names, their own first; who did not agree to be shown is only a number", () => {
    here.delete("gone");
    until(game, "reveal", 0);
    for (const id of ["ana", "EVA", "silent"]) expect(game.view("player", 0, here, id).slide!.counts).toEqual([2, 2]);
    const none = { names: [{ id: "silent", name: "silent" }], more: 0, unnamed: 0 }; // and not whoever has left
    expect(game.chosen("dan", here)).toEqual({ t: "chosen", index: 0, options: [{ names: [{ id: "ana", name: "ana" }], more: 0, unnamed: 1 }, { names: [{ id: "dan", name: "dan" }], more: 0, unnamed: 1 }], none });
    expect(game.chosen("EVA", here)!.options[1]).toEqual({ names: [{ id: "EVA", name: "EVA" }, { id: "dan", name: "dan" }], more: 0, unnamed: 0 });
    expect(game.chosen("nobody", here)).toBeNull();
  });

  test("a slide with text has nothing of the question before it", () => {
    until(game, "info", 1);
    expect(game.chosen("ana", here)).toBeNull();
    expect(seen()).not.toMatch(/counts/);
  });

  test("the numbers and the names always agree, also with hundreds of players, of whom some are named", () => {
    const big = make("friends"), names = Array.from({ length: 200 }, (_, i) => (i % 7 ? `p${i}` : `P${i}`)), all = join(big, names);
    for (const p of big.players.values()) p.hidden = p.name.startsWith("P");
    big.next("lobby", -1, 1000);
    until(big, "open", 0);
    names.forEach((n, i) => i % 5 && answers(big, { [n]: [i % 3 > 0, 500 + i * 10] }));
    until(big, "reveal", 0);
    const size = ({ names, more, unnamed }: { names: unknown[]; more: number; unnamed: number }) => names.length + more + unnamed;
    for (const id of ["p1", "P0", "p199"]) {
      const { options, none } = big.chosen(id, all)!;
      expect(options.map(size)).toEqual(big.view("player", 0, all, id).slide!.counts!);
      expect(size(none)).toBe(40);
      for (const some of [...options, none]) expect(some.names.length).toBeWithin(1, NAMES + 2);
      expect([...options, none].flatMap((o) => o.names).filter((p) => p.name.startsWith("P") && p.id !== id)).toEqual([]);
    }
  });

  test("alone there are no others", () => {
    const one = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: [ask("One")], auto: true }, 0, "alone");
    const me = join(one, ["ana"]);
    one.next("lobby", -1, 1000);
    until(one, "open", 0);
    answers(one, { ana: [true, 1000] });
    one.close(one.state.opensAt + 1500);
    expect(one.view("player", 0, me, "ana").slide).not.toHaveProperty("counts");
    expect(one.chosen("ana", me)).toBeNull();
  });
});

describe("the place among the others", () => {
  test("a player who asks has the leaderboard as it stands, which says nothing of a question before it is over", () => {
    const game = make("friends"), here = join(game, ["ana", "dan", "eva"]);
    const asked = () => game.places("ana", game.state.since)?.top.map((p) => [p.name, p.rank, p.score]);
    expect(asked()).toBeUndefined(); // in the lobby there is none
    game.next("lobby", -1, 1000);
    until(game, "open", 0);
    const before = [asked(), game.view("player", 0, here, "dan").me!.rank];
    answers(game, { ana: [false, 500], dan: [true, 1000] });
    expect([asked(), game.view("player", 0, here, "dan").me!.rank]).toEqual(before);
    answers(game, { eva: [true, 5000] });
    until(game, "reveal", 0);
    expect(asked()).toEqual([["dan", 1, 975], ["eva", 2, 875], ["ana", 3, 0]]);
    expect(game.places("nobody", 0)).toBeNull();
  });

  test("among hundreds it names the best and how many come after them, and never who did not agree to be shown", () => {
    const game = make("friends"), names = Array.from({ length: 120 }, (_, i) => (i % 4 ? `p${i}` : `P${i}`));
    join(game, names);
    for (const p of game.players.values()) p.hidden = p.name.startsWith("P");
    game.next("lobby", -1, 1000);
    until(game, "open", 0);
    const { top, more } = game.places("P0", 1000)!;
    expect([top.length, more]).toEqual([NAMES, 90 - NAMES]);
    expect(JSON.stringify(top)).not.toMatch(/"P/);
  });

  test("whoever has nobody to compare with is told so, and is no first of one: alone, the only one who came, or the only one left", () => {
    const solo = (game: Game, id?: string, now = game.state.since) => { const view = game.view(id ? "player" : "screen", now, new Set(), id); expect(Boolean(id) && view.solo).toBeFalsy(); return id ? view.me!.solo : view.solo; }; // a player's own is in `me`: the rest of a view is the same for every phone
    const alone = Game.create("123456", { quizId: "easy-start", title: t("Quiz"), slides: [ask("One")], auto: true }, 0, "alone");
    join(alone, ["ana"]);
    expect(solo(alone, "ana")).toBe(true);
    for (const way of ["friends", "online"] as const) {
      const one = make(way), game = make(way);
      join(one, ["ana"]);
      join(game, ["ana", "dan"]);
      for (const g of [one, game]) g.next("lobby", -1, 1000);
      expect([solo(one, "ana"), solo(one), one.places("ana", 1000)]).toEqual([true, true, null]);
      expect([solo(game, "ana"), solo(game, "dan"), solo(game)]).toEqual([undefined, undefined, undefined]);
      game.players.get("dan")!.left = 2000; // a moment without a connection is no goodbye
      expect(solo(game, "ana", 20_000)).toBeUndefined();
      expect(solo(game, "ana", 100_000)).toBe(true);
      game.remove("dan");
      expect(solo(game, "ana", 3000)).toBe(true);
    }
  });

  test("somebody who says that they leave is nobody to compare with at once, until they are back; said after the end, it changes nothing", () => {
    const game = make("friends");
    join(game, ["ana", "dan"]);
    game.next("lobby", -1, 1000);
    const solo = (now: number) => game.view("player", now, new Set(["ana"]), "ana").me!.solo;
    game.players.get("dan")!.gone = 2000;
    expect([solo(2000), solo(2001)]).toEqual([true, true]); // from that very moment
    game.players.get("dan")!.gone = undefined;
    expect(solo(2002)).toBeUndefined();
    game.finish(5000);
    game.players.get("dan")!.gone = 6000;
    expect(solo(7000)).toBeUndefined();
  });

  test("who left only after the end stays the one whom the winner beat", () => {
    const game = make("friends");
    join(game, ["ana", "dan"]);
    game.next("lobby", -1, 1000);
    game.finish(5000);
    game.players.get("dan")!.left = 6000;
    expect(game.view("player", 500_000, new Set(["ana"]), "ana").me!.solo).toBeUndefined();
  });

  test("one who did not agree to be shown is nobody to compare with; robots are; and a team needs another team", () => {
    const game = make("online");
    join(game, ["ana", "DAN"]);
    expect([game.view("player", 0, new Set(), "ana").me!.solo, game.view("player", 0, new Set(), "DAN").me!.solo]).toEqual([true, undefined]);
    for (const p of game.players.values()) p.hidden = false;
    game.players.get("DAN")!.robot = 0.5;
    game.players.get("DAN")!.left = 1;
    expect(game.view("player", 5_000, new Set(), "ana").me!.solo).toBeUndefined();
    const teams = make("friends");
    join(teams, ["ana", "dan", "eva"]);
    teams.setTeams(2, 0);
    expect(teams.view("player", 0, new Set(), "ana").me!.solo).toBeUndefined();
    for (const p of teams.players.values()) p.team = 1;
    expect(teams.view("player", 0, new Set(), "ana").me!.solo).toBe(true);
    expect(teams.places("ana", 0)).toBeNull(); // each phone has the teams already
  });
});
