import { describe, expect, test } from "bun:test";
import { quizProblems, playable } from "../src/shared/check";
import type { Question, Slide } from "../src/shared/quiz";
import { quizSchema } from "../src/shared/quiz";
import { leaderboardsAfter, pointsFor } from "../src/shared/score";
import { Game, GRACE_MS, LEAD_MS, MAX_PLAYERS, READY_MS, WATCH_MORE_MS } from "../src/worker/game";
import { NAME_MOST, SAID, THINGS, funnyName, nameOf } from "../src/shared/names";

const t = (s: string) => ({ ro: s, en: s });
const ask = (over: Partial<Question> = {}): Question => ({
  type: "question", text: t("Who built the ark?"), showText: true, seconds: 20, points: 1000, reference: t("Genesis 6"),
  options: [{ text: t("Noah"), correct: true }, { text: t("Lot"), correct: false }, { text: t("Shem"), correct: false }], ...over,
});
const start = (slides: Slide[] = [ask(), ask()], names = ["Ana", "Dan", "Eva"], auto = false) => {
  const game = Game.create("123456", { title: t("Quiz"), slides, auto }, 0);
  for (const n of names) game.join(n, n, "hash", new Set(), 0);
  return game;
};
const all = new Set(["Ana", "Dan", "Eva"]);
/** Brings a game to its first open question and returns when it opened. */
const opened = (game: Game) => {
  game.next("lobby", -1, 1000);
  game.tick(1000 + READY_MS);
  expect(game.state.phase).toBe("open");
  return game.state.opensAt;
};

describe("points", () => {
  test("never grow with time, and stay between half and all", () => {
    let last = Infinity;
    for (let ms = 0; ms <= 20_000; ms += 50) {
      const p = pointsFor(1000, ms, 20);
      expect(p).toBeLessThanOrEqual(last);
      expect(p).toBeWithin(500, 1001);
      expect(pointsFor(3000, ms, 20)).toBeWithin(1500, 3001);
      expect(pointsFor(0, ms, 20)).toBe(0);
      last = p;
    }
  });

  test("a hard question earns more, one without points nothing, and the best places follow", () => {
    const game = start([ask({ points: 500 }), ask({ points: 3000 }), ask({ points: 0 })]);
    const play = (index: number, answers: Record<string, [choice: number, ms: number]>) => {
      if (index) game.next("board", index - 1, 0);
      const now = 1_000_000 * (index + 1);
      if (!index) game.next("lobby", -1, now);
      expect(game.view("player", now, all).slide!.points).toBe([500, 3000, 0][index]!); // seen before it opens
      game.next("ready", index, now);
      for (const [name, [choice, ms]] of Object.entries(answers)) game.answer(name, index, [choice], game.state.opensAt + ms);
      game.close(game.state.opensAt + 20_000);
      const gained = Object.fromEntries([...game.players.values()].map((p) => [p.name, p.result!.points]));
      game.next("reveal", index, now);
      return gained;
    };
    expect(play(0, { Ana: [0, 0], Dan: [0, 10_000], Eva: [1, 100] })).toEqual({ Ana: 500, Dan: 375, Eva: 0 });
    expect(play(1, { Ana: [1, 100], Dan: [0, 20_000], Eva: [0, 0] })).toEqual({ Ana: 0, Dan: 1500, Eva: 3000 });
    expect(game.view("screen", 0, all).top!.map((p) => [p.name, p.score])).toEqual([["Eva", 3000], ["Dan", 1875], ["Ana", 500]]);
    expect(play(2, { Ana: [0, 0], Dan: [0, 0], Eva: [0, 0] })).toEqual({ Ana: 0, Dan: 0, Eva: 0 });
    expect(game.view("screen", 0, all).top!.map((p) => p.name)).toEqual(["Eva", "Dan", "Ana"]);
  });

  test("the same points give the same place, and whoever comes next counts everyone ahead", () => {
    const game = start([ask(), ask()], ["Ana", "Dan", "Eva", "Ion", "Ruth"]);
    const at = opened(game);
    for (const [name, ms] of [["Ruth", 1000], ["Dan", 3000], ["Eva", 3000]] as const) game.answer(name, 0, [0], at + ms);
    game.next("open", 0, at + 9000);
    const places = () => Object.fromEntries(["Ana", "Dan", "Eva", "Ion", "Ruth"].map((n) => [n, game.view("player", at, all, n).me!.rank]));
    expect(places()).toEqual({ Ruth: 1, Dan: 2, Eva: 2, Ana: 4, Ion: 4 });
    game.next("reveal", 0, at + 9100);
    const top = game.view("screen", at + 9200, all).top!;
    expect(top.map((p) => p.rank)).toEqual([1, 2, 2, 4, 4]);
    for (const a of top) for (const b of top) expect(Math.sign(a.rank - b.rank)).toBe(Math.sign(b.score - a.score)); // whoever has more is ahead, always
  });

  test("the words of older files mean what they did, and nothing past the limit gets in", () => {
    const read = (points?: unknown) => (quizSchema.parse({ title: "x", slides: [{ ...ask(), points }] }).slides[0] as Question).points;
    expect([undefined, "normal", "double", "none", 0, 750, 5000].map(read)).toEqual([1000, 1000, 2000, 0, 0, 750, 5000]);
    for (const points of [-1, 5001, 99.5, "2000", "triple", null, Infinity]) expect(quizSchema.safeParse({ title: "x", slides: [{ ...ask(), points }] }).success).toBe(false);
  });
});

describe("a question", () => {
  test("opens for all at one moment, takes one answer from each, and closes by itself", () => {
    const game = start();
    const at = opened(game);
    expect(at).toBe(1000 + READY_MS + LEAD_MS);
    expect(game.state.closesAt).toBe(at + 20_000);
    expect(game.answer("Ana", 0, [0], at - 200)).toBe(false); // before it opens
    expect(game.answer("Ana", 0, [0], at + 1000)).toBe(true);
    expect(game.answer("Ana", 0, [1], at + 1100)).toBe(false); // a second thought
    expect(game.answer("Dan", 1, [0], at + 1000)).toBe(false); // for another question
    expect(game.answer("Dan", 0, [7], at + 1000)).toBe(false); // no such option
    expect(game.answer("Dan", 0, [0, 0], at + 1000)).toBe(false);
    expect(game.answer("Dan", 0, [1], at + 2000)).toBe(true);
    expect(game.answer("nobody", 0, [0], at + 2000)).toBe(false);
    expect(game.tick(at + 19_000)).toBe(false);
    expect(game.answer("Eva", 0, [0], at + 20_000 + GRACE_MS + 1)).toBe(false); // too late
    expect(game.tick(at + 20_000 + GRACE_MS)).toBe(true);
    expect(game.state.phase).toBe("reveal");
    const [ana, dan, eva] = ["Ana", "Dan", "Eva"].map((n) => game.view("player", at, all, n).me!);
    expect(ana!.result).toMatchObject({ right: true, answered: true, points: 975, streak: 1 });
    expect(dan!.result).toMatchObject({ right: false, answered: true, points: 0, behind: { name: "Ana", gap: 975 } });
    expect(eva!.result).toMatchObject({ right: false, answered: false, points: 0 });
    expect([ana!.rank, dan!.rank, eva!.rank]).toEqual([1, 2, 2]);
  });

  test("when someone is removed, the others move up, and nobody is behind them any more", () => {
    const game = start();
    const at = opened(game);
    game.answer("Ana", 0, [0], at + 1000);
    game.answer("Dan", 0, [0], at + 9000);
    game.next("open", 0, at + 9100);
    expect(game.players.get("Dan")!.result!.behind).toMatchObject({ name: "Ana" });
    game.remove("Ana");
    expect(game.players.get("Dan")).toMatchObject({ rank: 1, result: { behind: null } });
    expect(game.players.get("Eva")).toMatchObject({ rank: 2, result: { behind: { name: "Dan" } } });
  });

  test("whoever comes after the start watches: the server takes no answer of theirs, nobody waits for them, and they count nowhere; the next game is theirs too", () => {
    const game = start([ask(), ask()], ["Ana", "Dan"]);
    const at = opened(game), here = new Set(["Ana", "Dan", "Ion"]);
    game.join("Ion", "Ion", "hash", here, at + 100);
    const sees = (id: string) => { const { me, names, players, ...rest } = game.view("player", at + 200, here, id); return rest; };
    expect(sees("Ion")).toEqual(sees("Dan")); // no more than a player, and no less
    expect(game.view("player", at + 200, here, "Ion")).toMatchObject({ players: 2, me: { watches: true, result: null, choice: null } });
    expect(game.answer("Ion", 0, [0], at + 300)).toBe(false);
    expect([game.answer("Ana", 0, [0], at + 1000), game.allAnswered(here), game.answer("Dan", 0, [1], at + 1000), game.allAnswered(here)]).toEqual([true, false, true, true]);
    game.close(at + 1100);
    expect(game.view("player", at + 1200, here, "Ion")).toMatchObject({ slide: { correct: [0], counts: [1, 1, 0] }, me: { result: null, score: 0 } });
    expect(game.view("host", at + 1200, here)).toMatchObject({ players: 2, answered: 2, names: [{ name: "Ana" }, { name: "Dan" }, { name: "Ion", watches: true }] });
    expect([game.places("Ana", at + 1200)!.top.map((p) => p.name), game.places("Ana", at + 1200)!.more]).toEqual([["Ana", "Dan"], 0]);
    here.delete("Ion");
    expect(game.paused(here)).toEqual({ names: [], more: 0 }); // their going away is no news to the others
    here.add("Ion");
    expect(new Game(structuredClone(game.state), new Map(game.players)).playing).toBe(2); // also once the site has started again
    game.finish(at + 2000);
    expect(game.view("player", at + 2000, here, "Ion").top!.map((p) => [p.name, p.rank])).toEqual([["Ana", 1], ["Dan", 2]]);
    game.again(at + 3000);
    expect(game.view("player", at + 3000, here, "Ion")).toMatchObject({ players: 3, names: [{ name: "Ana" }, { name: "Dan" }, { name: "Ion" }] });
    expect(game.players.get("Ion")!.watches).toBeUndefined();
    while (game.state.phase !== "open") game.next(game.state.phase, game.state.index, at + 4000);
    expect(game.answer("Ion", 0, [0], game.state.opensAt + 500)).toBe(true);
  });

  test("one player and somebody who watches: the player has nobody to compare with, and plays on", () => {
    const game = start([ask()], ["Ana"]);
    const at = opened(game), here = new Set(["Ana", "Ion"]);
    game.join("Ion", "Ion", "hash", here, at);
    game.answer("Ana", 0, [0], at + 500);
    expect(game.allAnswered(here)).toBe(true);
    game.close(at + 600);
    expect([game.view("player", at + 700, here, "Ana").me!.solo, game.view("player", at + 700, here, "Ion").me!.solo]).toEqual([true, true]);
  });

  test("whoever comes in after the last question is not among the winners", () => {
    const game = start([ask()], ["Ana", "Dan"]);
    const at = opened(game);
    game.answer("Ana", 0, [0], at + 1000);
    game.next("open", 0, at + 1100);
    game.next("reveal", 0, at + 1200);
    game.join("Târziu", "Târziu", "hash", new Set(), at + 1300);
    expect(game.state.phase).toBe("podium");
    expect(game.view("screen", at + 1300, new Set()).top!.map((p) => p.name)).toEqual(["Ana", "Dan"]);
    game.again(at + 1400);
    expect(game.view("host", at + 1400, new Set()).names!.map((p) => p.name)).toEqual(["Ana", "Dan", "Târziu"]);
  });

  test("waits for a phone that let go for a moment, not for someone who left before it", () => {
    const game = start();
    const at = opened(game);
    const eva = game.players.get("Eva")!;
    const here = new Set(["Ana", "Dan"]);
    game.answer("Ana", 0, [0], at + 1000);
    expect(game.allAnswered(all)).toBe(false);
    game.answer("Dan", 0, [1], at + 1000);
    expect(game.allAnswered(all)).toBe(false);
    eva.left = at + 500;
    expect(game.allAnswered(here)).toBe(false);
    game.answer("Eva", 0, [0], at + 3000);
    expect(game.allAnswered(here)).toBe(true);
    game.answers.delete("Eva");
    eva.left = at - 60_000;
    expect(game.allAnswered(here)).toBe(true);
  });

  test("with two right options needs both", () => {
    const options = [true, true, false, false].map((correct, i) => ({ text: t(`o${i}`), correct }));
    const game = start([ask({ options })]);
    const at = opened(game);
    game.answer("Ana", 0, [1, 0], at + 100);
    game.answer("Dan", 0, [0], at + 100);
    game.answer("Eva", 0, [0, 1, 2], at + 100);
    expect(game.allAnswered(all)).toBe(true);
    game.close(at + 200);
    expect(["Ana", "Dan", "Eva"].map((n) => game.players.get(n)!.score)).toEqual([1000, 0, 0]);
  });

  test("read aloud waits for the host, and its text is sent to nobody else", () => {
    const game = start([ask({ showText: false })]);
    game.next("lobby", -1, 0);
    expect(game.due).toBeNull();
    for (const role of ["player", "screen"] as const) expect(JSON.stringify(game.view(role, 0, all))).not.toContain("Who built");
    expect(game.view("host", 0, all).slide!.text).toEqual(t("Who built the ark?"));
    expect(game.next("ready", 0, 9000)).toBe(true);
    expect(game.state.phase).toBe("open");
    expect(JSON.stringify(game.view("player", 0, all, "Ana"))).not.toContain("Who built");
  });
});

test("until a question closes, no view says which option is right, nor why, not even the host's", () => {
  const game = start([ask({ explanation: t("God told him to") }), ask()]);
  const check = () => {
    for (const role of ["player", "screen", "host"] as const) {
      const { slide } = game.view(role, 0, all, "Ana");
      if (role === "host") expect(slide!.correct).toEqual([]); // a page opened before this rule reads the list, and finds nothing in it
      else expect(slide).not.toHaveProperty("correct");
      expect(slide).not.toHaveProperty("counts");
      expect(slide).not.toHaveProperty("reference");
      expect(slide).not.toHaveProperty("explanation");
    }
    expect(game.view("host", 0, all).slide!.options).toHaveLength(3); // who may read them aloud
  };
  game.next("lobby", -1, 0);
  check();
  expect([game, start()].map((g) => (g.state.index < 0 && g.next("lobby", -1, 0), g.view("player", 0, all, "Ana").slide!.explains))).toEqual([true, undefined]); // only that there will be one, for its place on the phone
  expect(game.view("player", 0, all, "Ana").slide).not.toHaveProperty("options");
  expect(game.view("player", 0, all, "Ana").slide).not.toHaveProperty("wordy"); // usual answers need no more room
  const wordy = start([ask({ options: [true, false, false].map((correct, n) => ({ text: { ro: "a".repeat(60 + n), en: "a" }, correct })) })]);
  wordy.next("lobby", -1, 0);
  expect((["player", "host", "screen"] as const).map((role) => wordy.view(role, 0, all, "Ana").slide!.wordy)).toEqual([183, undefined, undefined]); // how long all are together, never one of them
  expect(wordy.view("player", 0, all, "Ana").slide).not.toHaveProperty("options");
  game.tick(READY_MS);
  const at = game.state.opensAt;
  check();
  game.answer("Ana", 0, [0], at + 10);
  check();
  expect(game.view("player", at, all, "Ana").me!.result).toBeNull();
  game.close(at + 50);
  expect(game.view("player", at, all, "Ana").slide!.correct).toEqual([0]);
  for (const role of ["player", "screen"] as const) expect(game.view(role, at, all, "Ana").slide!.counts).toEqual([1, 0, 0]);
  expect(game.view("host", at, all).slide).toMatchObject({ correct: [0], counts: [1, 0, 0], reference: t("Genesis 6") });
  for (const role of ["player", "screen", "host"] as const) expect(game.view(role, at, all, "Ana").slide!.explanation).toEqual(t("God told him to"));
});

test("a game that moves by itself leaves time to read the explanation, by its number of words, in the longer language", () => {
  const stays = (explanation?: Question["explanation"]) => {
    const game = start([ask({ explanation }), ask()], undefined, true), at = opened(game);
    game.close(at + 5000);
    return game.due! - at - 5000;
  };
  const words = (n: number) => Array(n).fill("ark").join(" ");
  const none = stays();
  expect(stays({ ro: "", en: "" })).toBe(none);
  let last = none;
  for (const n of [1, 10, 40, 80]) {
    const now = stays({ ro: "", en: words(n) });
    expect(now).toBeGreaterThan(last);
    expect(stays({ ro: words(n), en: words(1) })).toBe(now);
    last = now;
  }
  expect((stays(t(words(40))) - none) / 40).toBeWithin(200, 501); // from 120 to 300 words a minute
});

test("a quiz from before explanations is taken as it is, and one that is too long is not", () => {
  const quiz = (explanation?: unknown) => quizSchema.safeParse({ title: "Q", slides: [{ ...ask(), ...(explanation !== undefined && { explanation }) }] });
  expect(quiz().data!.slides[0]).toEqual(ask());
  expect(quiz("De ce").data!.slides[0]).toMatchObject({ explanation: { ro: "De ce", en: "" } });
  for (const none of ["", " ", { ro: " ", en: "" }]) expect(JSON.stringify(quiz(none).data!.slides[0])).toBe(JSON.stringify(quiz().data!.slides[0])); // no words are no explanation
  expect([quiz(t("x".repeat(400))).success, quiz(t("x".repeat(401))).success]).toEqual([true, false]);
});

describe("a question that says no time", () => {
  const open = (langs?: ("ro" | "en")[]) => {
    const game = start([ask({ seconds: undefined, text: { ro: "Cine a construit corabia mare de lemn, după porunca pe care i-a dat-o Dumnezeu?", en: "Who built the ark?" } })]);
    game.langs = langs;
    return [game, opened(game)] as const;
  };
  test("is open for as long as its words take, in the languages on the screens", () => {
    for (const [langs, seconds] of [[["ro"], 22], [["en"], 17], [["en", "ro"], 22], [undefined, 22]] as const) {
      const [game, at] = open(langs && [...langs]);
      expect([langs, (game.state.closesAt - at) / 1000]).toEqual([langs, seconds]);
      expect(game.due).toBe(at + seconds * 1000 + GRACE_MS);
    }
  });
  test("gives its points for speed by that same time", () => {
    for (const [lang, seconds] of [["ro", 22], ["en", 17]] as const) {
      const [game, at] = open([lang]);
      game.answer("Ana", 0, [0], at + (seconds * 1000) / 2);
      game.close(at + seconds * 1000);
      expect(game.players.get("Ana")!.score).toBe(750); // half of the time is gone: a quarter of the points
    }
  });
});

describe("the leaderboard", () => {
  test("not set: about every ten questions, evenly, at least once, and never after the last one", () => {
    expect([2, 3, 5, 8, 10, 12, 20, 25, 30].map((n) => leaderboardsAfter(n))).toEqual([[1], [2], [3], [4], [5], [6], [10], [8, 17], [10, 20]]);
    for (let n = 2; n <= 100; n++) {
      const after = [0, ...leaderboardsAfter(n), n];
      const parts = after.slice(1).map((at, i) => at - after[i]!);
      expect(after.length).toBeGreaterThan(2);
      if (n >= 15) for (const part of parts) expect(part).toBeWithin(7, 14); // about ten
      expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1); // evenly: a short game's is in its middle
    }
    expect([leaderboardsAfter(0), leaderboardsAfter(1)]).toEqual([[], []]);
  });

  test("set: after each that many questions, or only at the end", () => {
    expect(leaderboardsAfter(7, 1)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(leaderboardsAfter(12, 5)).toEqual([5, 10]);
    expect(leaderboardsAfter(10, 5)).toEqual([5]); // the podium comes after the tenth
    expect([leaderboardsAfter(10, 0), leaderboardsAfter(10, 10), leaderboardsAfter(10, 40)]).toEqual([[], [], []]);
  });

  /** Plays it all by the host's button, everyone answering right in this order, and gives the slides that the leaderboard came after. */
  const played = (game: Game, first = (_: number) => ["Ana", "Dan", "Eva"], seen = (_: Game) => {}) => {
    const after: number[] = [];
    for (let now = 0, steps = 0; game.state.phase !== "podium"; now += 60_000) {
      expect(++steps).toBeLessThan(500);
      const { phase, index } = game.state;
      const said = game.view("host", now, all).next;
      if (phase === "open") first(index).forEach((n, i) => expect(game.answer(n, index, [0], game.state.opensAt + i * 4000)).toBe(true));
      if (phase === "board") after.push(index), seen(game);
      expect(game.next(phase, index, now)).toBe(true);
      expect(said === "board").toBe((game.state.phase as string) === "board"); // the button says what comes
    }
    return after;
  };
  const twelve = Array.from({ length: 12 }, () => ask());

  test("comes in a game as often as was set, counting its questions alone, and the podium still ends it", () => {
    expect(played(start(twelve))).toEqual([5]);
    const slides: Slide[] = [{ type: "info", text: t("Welcome"), body: t("") }, ...twelve, { type: "info", text: t("The end"), body: t("") }];
    for (const [every, after] of [[undefined, [6]], [5, [5, 10]], [12, []], [0, []]] as const) {
      const game = start(slides);
      game.setLeaderboard(every);
      expect(played(game)).toEqual([...after]);
      expect(game.view("screen", 0, all).top).toHaveLength(3);
      game.again(0); // the same people go on with what was chosen
      expect(played(game)).toEqual([...after]);
    }
  });

  test("tells the points and the places won since it was last shown", () => {
    const game = start(twelve);
    game.setLeaderboard(4);
    const boards: unknown[] = [];
    // Eva is the slowest at first, then the fastest.
    played(game, (index) => (index < 4 ? ["Ana", "Dan", "Eva"] : ["Eva", "Dan", "Ana"]), (g) => boards.push(g.view("screen", 0, all).top!.map((p) => [p.name, p.rank, p.before, p.gained, p.score])));
    expect(boards).toEqual([
      [["Ana", 1, 1, 4000, 4000], ["Dan", 2, 1, 3600, 3600], ["Eva", 3, 1, 3200, 3200]],
      [["Ana", 1, 1, 3200, 7200], ["Dan", 1, 2, 3600, 7200], ["Eva", 1, 3, 4000, 7200]],
    ]);
  });
});

test("a second press in a hurry changes nothing, and the last question goes to the podium", () => {
  const game = start([ask(), ask()]);
  const at = opened(game);
  expect(game.next("open", 0, at)).toBe(true);
  expect(game.next("open", 0, at)).toBe(false);
  expect(game.next("reveal", 0, at)).toBe(true);
  expect(game.state.phase).toBe("board");
  expect(game.next("board", 0, at)).toBe(true);
  expect(game.state).toMatchObject({ phase: "ready", index: 1 });
  game.tick(at + READY_MS);
  game.next("open", 1, at);
  expect(game.view("host", at, all).next).toBe("podium");
  game.next("reveal", 1, at);
  expect(game.state.phase).toBe("podium");
  expect(game.next("podium", 1, at)).toBe(false);
  game.again(at);
  expect(game.state).toMatchObject({ phase: "lobby", index: -1 });
  expect([...game.players.values()].every((p) => p.score === 0)).toBe(true);
});

describe("names", () => {
  const all = (["ro", "en"] as const).flatMap((lang) => THINGS.flatMap(([ro, kind, en]) => SAID.map(([m, f, said]) => (lang === "en" ? `${said} ${en}` : `${ro} ${kind === "m" ? m : f}`))));

  test("a funny one says something of an animal or a thing, in the page's language, and is kept as it is", () => {
    for (const name of all.filter((n) => n.length <= NAME_MOST)) expect(nameOf(name)).toBe(name);
    for (const list of [THINGS, SAID] as string[][][]) for (const i of [0, list === THINGS ? 2 : 1]) expect(new Set(list.map((one) => one[i])).size).toBe(list.length);
    for (const [, , en] of [...THINGS, ...SAID]) expect(en).toMatch(/^[A-Z][a-z]+$/);
    // The two words agree in Romanian, so nobody is asked for a gender: -a is a feminine word here, but for none.
    for (const [ro, kind] of THINGS) expect({ ro, kind }).toEqual({ ro, kind: /a$/.test(ro) ? "f" : "m" });
    for (const [m, f] of SAID) expect(f).toMatch(m === "Turbo" ? /^Turbo$/ : /(ă|e)$/);
  });

  test("a funny one is another at each press, and there are enough for a hall", () => {
    for (const lang of ["ro", "en"] as const) {
      const seen = new Set<string>();
      for (let i = 0, last = ""; i < 3000; i++) {
        const name = funnyName(lang, last);
        expect(all).toContain(name);
        expect(name).not.toBe(last);
        expect(name.length).toBeLessThanOrEqual(NAME_MOST);
        seen.add((last = name));
      }
      expect(seen.size).toBeGreaterThan(700);
    }
  });

  test("a typed one keeps its letters and marks; what can't be seen, or heaps up, goes, and nothing readable is no name", () => {
    for (const [typed, name] of [["  Ștefan   cel\tMic ", "Ștefan cel Mic"], ["Ana\u200b\u202e", "Ana"], ["S\u0326tefan", "Ștefan"], ["Ion \u202e  Popescu\n", "Ion Popescu"], ["Ana\u200b \u200bMaria", "Ana Maria"], ["Ana 🐪", "Ana 🐪"], [`Z${"\u0301".repeat(50)}o`, `Ź\u0301\u0301o`], ["a".repeat(500), "a".repeat(NAME_MOST)], [`${"a".repeat(19)} b`, "a".repeat(19)], ["<b>Ana</b>", "<b>Ana</b>"], ["דוד", "דוד"]] as const) expect(nameOf(typed)).toBe(name);
    for (const nothing of ["", "   ", "\u200b", "\u3164", "...", "🐪", null, undefined, 7, {}]) expect(nameOf(nothing)).toBeNull();
    for (const typed of ["  x ", "a \u200b b", "a\n\u202e\tb", `Z${"\u0301".repeat(50)}`, "a".repeat(19) + " bc", "é".repeat(30), "👩‍👧 Ana"]) expect(nameOf(nameOf(typed))).toBe(nameOf(typed)!); // cleaned once, it stays so
  });

  test("one of each in a game", () => {
    const game = start([ask()], ["Noe27"]);
    for (const like of ["Noe27", "noe27", "Robot 5", "ROBOT", "robot12"]) expect(game.join("2", like, "h", new Set(), 0)).toBe("taken");
    expect(typeof game.join("3", "Robotel", "h", new Set(), 0)).toBe("object");
    game.remove("3");
    expect(game.players.size).toBe(1);
  });
});

describe("a game that moves by itself", () => {
  const info = (body: string): Slide => ({ type: "info", text: t("Pause"), body: t(body) });
  /** Lets time pass in steps, as the room's alarm does, and writes down every phase. */
  const run = (game: Game, from: number, to: number) => {
    const steps: string[] = [];
    let since = from;
    for (let now = from; now <= to; now += 20)
      if (game.tick(now)) {
        steps.push(`${game.state.phase} ${game.state.index} after ${((now - since) / 1000).toFixed(1)}`);
        since = now;
      }
    return steps;
  };

  test("goes from Start to the podium, each step once and long enough to see", () => {
    const game = start([ask(), info("word ".repeat(35).trim()), ask({ showText: false, seconds: 5 })], undefined, true);
    expect(run(game, 0, 600_000)).toEqual([]); // the host presses Start
    game.next("lobby", -1, 0);
    expect(run(game, 0, 600_000)).toEqual(["open 0 after 4.0", "reveal 0 after 20.8", "board 0 after 7.0", "info 1 after 6.0", "ready 2 after 20.2", "open 2 after 6.5", "reveal 2 after 5.8", "podium 2 after 7.0"]);
  });

  test("tells everyone when it goes on; going on sooner takes that step alone", () => {
    const game = start(undefined, undefined, true);
    const at = opened(game);
    game.close(at + 1000);
    const view = game.view("host", at + 1000, all);
    expect(view).toMatchObject({ auto: true, movesAt: at + 8000 });
    expect(game.view("player", at + 1000, all, "Ana").movesAt).toBe(at + 8000); // a phone counts down, too: there may be no big screen
    expect(game.next("reveal", 0, at + 7990)).toBe(true); // the host's press and the clock, at almost the same time
    expect(game.next("reveal", 0, at + 7995)).toBe(false);
    expect(game.tick(at + 8001)).toBe(false);
    expect(game.state.phase).toBe("board");
  });

  test("a pause holds it where it is, to read, and one press goes on at once; a pause from an earlier step gives this one its whole time", () => {
    const game = start(undefined, undefined, true);
    const at = opened(game);
    game.close(at + 1000);
    game.setAuto(false, at + 7000);
    expect(game.view("host", at + 7000, all)).toMatchObject({ auto: false, movesAt: 0 });
    expect(run(game, at + 7000, at + 900_000)).toEqual([]);
    game.setAuto(true, at + 900_000);
    expect(game.due).toBe(at + 900_000);
    expect(run(game, at + 900_000, at + 900_050)).toHaveLength(1);
    expect(game.state.phase).toBe("board");
    game.setAuto(false, at + 901_000);
    game.next("board", 0, at + 902_000); // the host leads on, held all the while
    game.next("ready", 1, at + 903_000);
    game.close(at + 910_000);
    expect(game.due).toBeNull();
    game.setAuto(true, at + 911_000);
    expect(game.due).toBe(at + 918_000);
    // Paused at the podium's door, the next game with these people moves again.
    game.setAuto(false, at + 908_000);
    game.finish(at + 909_000);
    game.again(at + 910_000);
    expect(game.view("host", at + 910_000, all).auto).toBe(true);
  });

  test("a pause also holds a question that is on the screen before its options, and then it has its whole moment again", () => {
    for (const showText of [true, false]) {
      const game = start([ask({ showText })], undefined, true);
      game.next("lobby", -1, 0);
      expect(game.view("host", 0, all).slide).toMatchObject({ aloud: !showText });
      expect(game.view("player", 0, all, "Ana").slide).not.toHaveProperty("aloud");
      game.setAuto(false, 1000);
      game.setAuto(false, 1100); // a second press in a hurry
      expect(run(game, 1000, 600_000)).toEqual([]);
      game.setAuto(true, 600_000);
      const due = game.due!;
      expect(due - 600_000).toBeGreaterThanOrEqual(READY_MS);
      game.setAuto(true, 601_000);
      if (showText) expect(game.due).toBe(due); // it is not put off again
      expect(run(game, 601_000, 620_000)[0]).toStartWith("open 0");
      // Held, the host may also show the options at once.
      const other = start([ask({ showText })], undefined, true);
      other.next("lobby", -1, 0);
      other.setAuto(false, 1000);
      expect(other.next("ready", 0, 2000)).toBe(true);
      expect(other.state.phase).toBe("open");
    }
  });

  test("off, only a question's own clock moves it; switched on in the middle, it goes on from there", () => {
    const game = start([ask(), info("Hi"), ask()]);
    const at = opened(game);
    game.close(at + 1000);
    expect(run(game, at + 1000, at + 900_000)).toEqual([]);
    game.next("reveal", 0, at + 900_000);
    expect(run(game, at + 900_000, at + 990_000)).toEqual([]);
    game.setAuto(true, at + 990_000);
    expect(run(game, at + 990_000, at + 1_002_000)).toEqual(["info 1 after 6.0", "ready 2 after 4.9"]);
  });

  test("a game saved before this setting keeps waiting for its host", () => {
    const { auto: _, held: __, movesAt: ___, ...old } = start().state;
    const game = new Game(old as typeof old & Game["state"]);
    game.next("lobby", -1, 0);
    game.tick(READY_MS);
    game.close(READY_MS + 1000);
    expect(game.due).toBeNull();
    expect(game.view("host", 0, all)).toMatchObject({ auto: false, movesAt: 0 });
  });
});

test("a full room: only someone gone for a while without a point gives their place away", () => {
  const now = 1_000_000;
  const names = Array.from({ length: MAX_PLAYERS }, (_, i) => `n${i}`);
  const game = start([ask()], names);
  const here = new Set(names);
  expect(game.join("new", "Ana", "h", here, now)).toBe("full");
  here.delete("n7");
  game.players.get("n7")!.score = 500;
  expect(game.join("new", "Ana", "h", here, now)).toBe("full");
  here.delete("n9");
  game.players.get("n9")!.left = now - 5000; // a phone that lost its connection for a moment
  expect(game.join("new", "Ana", "h", here, now)).toBe("full");
  game.players.get("n9")!.left = now - 61_000;
  expect(game.join("new", "Ana", "h", here, now)).toMatchObject({ name: "Ana" });
  expect(game.players.size).toBe(MAX_PLAYERS);
  expect(game.players.has("n9")).toBe(false);
});

describe("the quiz format", () => {
  test("a downloaded quiz comes back the same", () => {
    const quiz = quizSchema.parse({ title: "Test", slides: [ask(), { type: "info", text: "Bine ați venit" }] });
    expect(quizSchema.parse(JSON.parse(JSON.stringify(quiz)))).toEqual(quiz);
    expect(quiz.title).toEqual({ ro: "Test", en: "" });
    expect(quiz.autoAdvance).toBe(true); // a file from before this setting
    expect(quizSchema.parse({ ...quiz, autoAdvance: false }).autoAdvance).toBe(false);
    expect(quiz.icons).toBeUndefined(); // the options have no icons, unless a quiz asks for them
    expect(quizSchema.parse({ ...quiz, icons: true }).icons).toBe(true);
    expect(quiz.leaderboardEvery).toBeUndefined();
    for (const [every, ok] of [[0, true], [1, true], [100, true], [101, false], [-1, false], [2.5, false], ["5", false]] as const) expect(quizSchema.safeParse({ ...quiz, leaderboardEvery: every }).success).toBe(ok);
  });

  test("says what is missing, and leaves empty options out of the game", () => {
    const empty = { text: t(""), correct: false };
    const good = ask({ options: [...ask().options.slice(0, 2), empty, empty] });
    const quiz = quizSchema.parse({ title: "", slides: [good, ask({ text: t("") }), ask({ options: [{ text: t("a"), correct: false }, { text: t("b"), correct: false }] })] });
    expect(quizProblems(quiz)).toEqual([
      { slide: null, problem: "title" }, { slide: 1, problem: "text" }, { slide: 2, problem: "correct" },
    ]);
    expect((playable(quiz)[0] as Question).options).toHaveLength(2);
  });

  test("refuses what it does not know", () => {
    expect(quizSchema.safeParse({ title: "x", slides: [{ ...ask(), colour: "red" }] }).success).toBe(false);
    expect(quizSchema.safeParse({ title: "x", slides: [], source: { name: "x", url: "javascript:alert(1)" } }).success).toBe(false);
    expect(quizSchema.safeParse({ title: "x", slides: [ask({ options: [] })] }).success).toBe(false);
  });
});

describe("pictures and videos", () => {
  const id = (n: number) => String(n).repeat(32);
  const film = { kind: "video" as const, large: "/l", small: "/s", poster: "/p", width: 1280, height: 720, seconds: 30, sound: true };
  const files = { [id(1)]: { kind: "picture" as const, large: "/l", small: "/s", width: 10, height: 10 }, [id(2)]: film };
  const withPicture = ask({ media: { id: id(1), kind: "picture" } }), withFilm = ask({ media: { id: id(2), kind: "video" } });
  const page: Slide = { type: "video", text: t(""), media: { id: id(2), kind: "video" } };
  const play = (slides: Slide[], { way = "friends" as const, auto = true }: { way?: "friends" | "hall" | "alone"; auto?: boolean } = {}) => {
    const game = Game.create("123456", { title: t("Quiz"), slides, auto, files }, 0, way);
    game.join("Ana", "Ana", "hash", new Set(), 0);
    game.next("lobby", -1, 1000);
    return game;
  };

  test("a video comes before its question, whose time begins only after it", () => {
    for (const way of ["friends", "hall", "alone"] as const) for (const auto of way === "hall" ? [true, false] : [true]) {
      const game = play([withFilm], { way, auto });
      expect(game.state.phase).toBe("watch");
      expect(game.view("player", 1000, all, "Ana").slide).toMatchObject({ text: t("Who built the ark?"), media: film });
      expect(game.view("player", 1000, all, "Ana").slide!.options).toBeUndefined();
      expect(game.answer("Ana", 0, [0], 2000)).toBe(false);
      for (const now of [2000, 31_000, 1000 + 30_000 + WATCH_MORE_MS - 1]) expect(game.tick(now)).toBe(false); // nobody said that they saw it
      expect(game.watched(33_000)).toBe(true);
      expect([game.state.phase, game.view("screen", 33_000, all).slide!.media]).toEqual(["ready", undefined]);
      game.tick(game.state.opensAt);
      expect(game.state.phase).toBe("open");
      expect(game.state.closesAt - game.state.opensAt).toBe(20_000);
      expect(game.state.opensAt).toBeGreaterThan(33_000);
    }
  });

  test("a video that nobody can play never stops the game", () => {
    for (const slides of [[withFilm], [page, ask()]]) {
      const game = play(slides);
      expect(game.tick(1000 + 30_000 + WATCH_MORE_MS)).toBe(true);
      expect(game.state.phase).toBe("ready");
    }
    const lost = play([page, withFilm]); // as if neither were there any more
    lost.again(0, { title: t("Quiz"), slides: [page, withFilm, page], auto: true, files: {} });
    lost.next("lobby", -1, 1000);
    expect([lost.state.phase, lost.state.index, lost.view("player", 0, all, "Ana").slide!.media]).toEqual(["ready", 1, undefined]);
    lost.close(1000);
    expect(lost.next("reveal", 1, 2000)).toBe(true);
    expect(lost.state.phase).not.toBe("watch");
  });

  test("a page with only a video goes on by itself, or waits for a host who leads each step or stopped it", () => {
    const game = play([page, ask()]);
    expect(game.view("player", 1000, all, "Ana").slide).toEqual({ type: "video", text: t(""), media: film });
    expect(game.watched(31_000)).toBe(true);
    expect([game.state.phase, game.state.index]).toEqual(["ready", 1]);
    const led = play([page, ask()], { way: "hall", auto: false });
    expect([led.watched(31_000), led.due]).toEqual([false, null]);
    expect(led.next("watch", 0, 31_000)).toBe(true);
    const held = play([withFilm], { way: "hall" });
    held.setAuto(false, 5000);
    expect([held.watched(31_000), held.due, held.view("screen", 0, all).stopped]).toEqual([false, null, true]);
    held.setAuto(true, 60_000);
    expect([held.view("screen", 0, all).stopped, held.due]).toEqual([false, 60_000 + 30_000 + WATCH_MORE_MS]);
  });

  test("a picture stays from the question to its answer, which leaves time to look at it", () => {
    const game = play([withPicture]), seen = () => game.view("player", 0, all, "Ana").slide!.media;
    expect([game.state.phase, seen()]).toEqual(["ready", files[id(1)]!]);
    expect(game.state.opensAt).toBeGreaterThan(1000 + READY_MS);
    game.tick(game.state.opensAt);
    expect([game.state.phase, seen()]).toEqual(["open", files[id(1)]!]);
    game.close(9000);
    expect([game.state.phase, seen()]).toEqual(["reveal", files[id(1)]!]);
  });

  test("the next picture or video is named while the last answer is read, and never sooner", () => {
    const game = play([ask(), withFilm]), soon = (role: "player" | "screen" | "host" = "player") => game.view(role, 0, all, "Ana").soon;
    expect(soon()).toBeUndefined();
    game.tick(game.state.opensAt);
    expect(soon()).toBeUndefined();
    game.close(9000);
    expect([soon(), soon("screen"), soon("host")]).toEqual([film, film, undefined]);
    game.next("reveal", 0, 9000);
    expect([game.state.phase, soon()]).toEqual(["watch", undefined]);
  });

  test("each page plays the video where people are in different places, muted or not; in one room only the big screen, if there is one", () => {
    const spread = (way: "alone" | "online" | "friends" | "hall", more: (game: Game) => void = () => {}) => {
      const game = Game.create("123456", { title: t("Test"), slides: [ask(), withFilm], files, auto: false }, 0, way);
      game.join("Ana", "Ana", "h", all, 0);
      more(game);
      game.next("lobby", -1, 0);
      const seen = [game.view("player", 0, all, "Ana").spread];
      game.tick(game.state.opensAt);
      game.close(9000);
      seen.push(game.view("player", 0, all, "Ana").spread); // as it is loaded, before it is shown
      for (let n = 0; n < 3 && game.state.phase !== "watch"; n++) game.next(game.state.phase, 0, 9000);
      return [...seen, game.state.phase, game.view("player", 0, all, "Ana").spread];
    };
    const yes: ReturnType<typeof spread> = [undefined, true, "watch", true], no: typeof yes = [undefined, undefined, "watch", undefined];
    for (const way of ["friends", "hall"] as const) {
      expect([way, spread(way)]).toEqual([way, no]);
      expect([way, spread(way, (game) => game.mute(false))]).toEqual([way, no]); // so many pages never play it together in one room
      expect([way, spread(way, (game) => game.setApart(true))]).toEqual([way, yes]);
      expect([way, spread(way, (game) => (game.setApart(true), game.mute(true)))]).toEqual([way, yes]);
    }
    expect(spread("online")).toEqual(yes);
  });

  test("a page with a video needs one, and no title", () => {
    const problems = (slides: unknown[]) => quizProblems(quizSchema.parse({ title: "Test", slides: [ask(), ...slides] })).map((p) => p.problem);
    expect(problems([{ type: "video" }])).toEqual(["video"]);
    expect(problems([page])).toEqual([]);
    for (const wrong of [{ type: "video", media: { id: "../../etc", kind: "video" } }, { type: "video", media: { id: id(1), kind: "page" } }]) expect(() => problems([wrong])).toThrow();
  });
});

describe("the warm-up", () => {
  const warm = (warmUp?: Question[]) => { const game = start(); game.state.warmUp = warmUp; return game; };
  const told = (game: Game) => (["player", "host", "screen"] as const).map((role) => game.view(role, 0, all, role === "player" ? "Ana" : undefined).warmUp);

  test("everybody can be sent there and called back, only in the lobby and where there are questions; the start ends it, and nothing of the game changes", () => {
    const game = warm([ask({ text: t("Warm?") })]);
    expect(told(game)).toEqual([false, false, false]);
    expect([game.setWarmAll(true), game.setWarmAll(true)]).toEqual([true, false]);
    expect(told(game)).toEqual([true, true, true]);
    expect([game.setWarmAll(false), ...told(game)]).toEqual([true, false, false, false]);
    game.setWarmAll(true);
    game.next("lobby", -1, 1000);
    expect(told(game)).toEqual([undefined, undefined, undefined]);
    expect(game.setWarmAll(true)).toBe(false);
    expect(game.view("player", 1000, all, "Ana")).toMatchObject({ index: 0, total: 2, questions: 2, slide: { text: t("Who built the ark?") }, me: { score: 0, hits: 0, result: null } });
    game.finish(2000);
    game.again(3000);
    expect(told(game)).toEqual([false, false, false]); // the same people wait again: they can warm up, and nobody is sent there yet
    for (const none of [undefined, []]) expect([warm(none).setWarmAll(true), ...told(warm(none))]).toEqual([false, undefined, undefined, undefined]);
  });

  test("a quiz can have its own questions, complete and with only words, or none", () => {
    const quiz = (warmUp?: unknown) => quizSchema.safeParse({ title: "Q", slides: [], warmUp });
    expect(quiz().data!.warmUp).toBeUndefined();
    expect(quiz({ on: false }).data!.warmUp).toEqual({ on: false, questions: [] });
    expect(quiz({ questions: [ask()] }).data!.warmUp).toMatchObject({ on: true, questions: [{ text: t("Who built the ark?") }] });
    const many = (n: number) => ({ questions: Array.from({ length: n }, () => ask()) });
    expect([quiz(many(20)).success, quiz(many(21)).success]).toEqual([true, false]);
    for (const bad of [ask({ text: t("") }), ask({ options: [{ text: t("a"), correct: false }, { text: t("b"), correct: false }] }), ask({ media: { id: "a".repeat(32), kind: "picture" } }), { type: "info", text: t("Hi") }]) expect(quiz({ questions: [bad] }).success).toBe(false);
  });
});

describe("a game that doesn't move on by itself", () => {
  const info: Slide = { type: "info", text: t("Rest"), body: t("") };
  const all = new Set(["ana", "dan"]);
  const play = (way: "friends" | "alone" | "online" | "hall", auto: boolean) => {
    const game = Game.create("123456", { title: t("Quiz"), slides: [ask(), info, ask()], auto, leaderboardEvery: 1 }, 0, way), names = way === "alone" ? ["ana"] : [...all];
    for (const id of names) game.join(id, id, "hash", new Set(), 0);
    let at = 0;
    const seen: string[] = [], points: number[] = [];
    game.next("lobby", -1, at);
    for (let n = 0; n < 40 && game.state.phase !== "podium"; n++) {
      const { phase, index, opensAt, closesAt } = game.state;
      if (phase === "open") {
        expect([way, closesAt > opensAt]).toEqual([way, true]); // every question has its clock
        names.forEach((id, i) => game.answer(id, index, [0], opensAt + 1000 + 8000 * i));
      }
      const by = game.due === null ? "press" : "itself";
      seen.push(`${phase} ${by}`);
      if (game.due === null) game.next(phase, index, (at += 3_600_000));
      else game.tick((at = game.due));
      if (phase === "open") points.push(...names.map((id) => game.players.get(id)!.result!.points));
    }
    return { game, seen: [...new Set(seen)], points };
  };

  test("the answer, the leaderboard and each slide wait for a press, and nothing else does; online all goes by itself", () => {
    const waits = (way: Parameters<typeof play>[0], auto: boolean) => play(way, auto).seen.filter((s) => s.endsWith("press"));
    for (const way of ["friends", "hall"] as const) expect([way, ...waits(way, false)]).toEqual([way, "reveal press", "board press", "info press"]);
    expect(waits("alone", false)).toEqual(["reveal press", "info press"]);
    for (const way of ["online", "friends", "alone", "hall"] as const) expect([way, waits(way, way !== "online")]).toEqual([way, []]);
  });

  test("the points are the same either way: whoever is faster gets more", () => {
    for (const way of ["friends", "hall", "alone"] as const) {
      const { points } = play(way, false);
      expect(points).toEqual(play(way, true).points);
      if (way !== "alone") expect(points[0]!).toBeGreaterThan(points[1]!);
    }
  });

  test("among friends there is nothing to pause then, and the switch is for before the start", () => {
    const game = Game.create("123456", { title: t("Quiz"), slides: [ask(), ask()], auto: true }, 0, "friends");
    for (const id of all) game.join(id, id, "hash", new Set(), 0);
    game.setAuto(false, 0);
    game.next("lobby", -1, 0);
    while (game.state.phase !== "reveal") game.tick(game.due!);
    const at = game.state.since;
    for (const on of [false, true]) {
      game.setAuto(on, at);
      expect([game.state.held, game.due, game.state.auto]).toEqual([false, null, false]);
    }
  });
});

describe("what the players would like next", () => {
  const over = (count: number, way: "hall" | "friends" | "online" | "alone" = "hall") => {
    const game = Game.create("123456", { title: t("Quiz"), slides: [ask()], auto: false }, 0, way);
    for (let i = 0; i < count; i++) game.join(`p${i}`, `P${i}`, "hash", new Set(), 0);
    game.finish(1000);
    return game;
  };
  const quiz = (id: string) => ({ title: t(id), questions: 5 });
  const told = (game: Game, role: "host" | "screen" | "player" = "host", id?: string) => { const { suggested = [], moreSuggested = 0 } = game.view(role, 2000, new Set(), id); return { ids: suggested.map((q) => q.id), votes: suggested.map((q) => q.votes), names: suggested[0]?.names, more: moreSuggested }; };

  test("each wants one at a time; they stay in the order they came in, and one that nobody wants any more goes", () => {
    const game = over(5);
    expect([game.suggest("p0", "a", quiz("a")), game.suggest("p1", "b", quiz("b")), game.suggest("p2", "b"), game.suggest("p2", "b"), game.suggest("p3", "c"), game.suggest("nobody", "a")]).toEqual([true, true, true, false, false, false]);
    expect(told(game)).toEqual({ ids: ["a", "b"], votes: [1, 2], names: ["P0"], more: 0 });
    game.suggest("p0", null);
    expect(told(game).ids).toEqual(["b"]);
    game.remove("p1"); // out of the game, and so is what they wanted
    expect(told(game)).toEqual({ ids: ["b"], votes: [1], names: ["P2"], more: 0 });
    game.again(3000);
    expect([game.state.suggested, game.players.get("p2")!.wants]).toEqual([undefined, undefined]);
  });

  test("with many, everyone is told of those that most want, and how many more there are; only a few by name", () => {
    const game = over(60);
    for (let i = 0; i < 60; i++) game.suggest(`p${i}`, `q${i < 40 ? i : 39}`, quiz(`q${i}`)); // the last one has 21
    expect(told(game)).toMatchObject({ more: 0, votes: [...Array(39).fill(1), 21] });
    for (const [role, most, id] of [["screen", 6, undefined], ["player", 8, "p20"]] as const) {
      const { ids, votes, more } = told(game, role, id);
      expect([ids.length, ids.at(-1), votes.at(-1), more]).toEqual([most, "q39", 21, 40 - most]);
    }
    expect(game.view("host", 2000, new Set()).suggested!.at(-1)!.names).toEqual(["P39", "P40", "P41"]);
  });

  test("only once a game that has a host is over", () => {
    for (const way of ["online", "alone"] as const) expect(over(1, way).suggest("p0", "a", quiz("a")), way).toBe(false);
    const game = over(1);
    game.again(2000);
    expect(game.suggest("p0", "a", quiz("a"))).toBe(false);
  });
});

describe("while the host shows a verse on the big screen", () => {
  const revealed = (auto: boolean, screens = 1) => {
    const game = start([ask(), ask(), ask()], ["Ana"], auto);
    game.screens = screens;
    const at = opened(game);
    game.answer("Ana", 0, [0], at);
    game.close(at + 1000);
    return { game, now: at + 1000 };
  };
  test("a game that moves by itself waits, and goes on a moment after it is closed, however long it was open", () => {
    const { game, now } = revealed(true);
    game.showsVerse(true, now + 2000);
    expect([game.due, game.tick(now + 60_000), game.state.phase]).toEqual([null, false, "reveal"]);
    game.showsVerse(false, now + 60_000);
    expect(game.tick(now + 60_001)).toBe(false); // a last look at the answer
    expect(game.due! - (now + 60_000)).toBeWithin(1000, 10_000);
    game.tick(game.due!);
    expect(game.state.phase).not.toBe("reveal");
    expect(game.state.held).toBe(false);
  });
  test("going on with it open leaves no pause behind", () => {
    const { game, now } = revealed(true);
    game.showsVerse(true, now);
    game.next("reveal", 0, now + 1000);
    game.showsVerse(false, now + 1100);
    expect([game.state.held, game.state.reading, game.due !== null]).toEqual([false, undefined, true]);
  });
  test("a new version of the site that starts meanwhile leaves no pause behind", () => {
    const { game, now } = revealed(true);
    game.showsVerse(true, now);
    game.restarted(new Set(), now + 5000, 2000);
    expect([game.state.held, game.state.reading, game.due! > now + 5000]).toEqual([false, undefined, true]);
  });
  test("a game that waits for its host, or that they paused, is not started by closing it; without a big screen nothing waits", () => {
    const led = revealed(false);
    led.game.showsVerse(true, led.now);
    led.game.showsVerse(false, led.now + 1000);
    expect(led.game.due).toBeNull();
    const paused = revealed(true);
    paused.game.setAuto(false, paused.now);
    paused.game.showsVerse(true, paused.now);
    paused.game.showsVerse(false, paused.now + 1000);
    expect([paused.game.state.held, paused.game.due]).toEqual([true, null]);
    const none = revealed(true, 0), due = none.game.due;
    none.game.showsVerse(true, none.now);
    expect(none.game.due).toBe(due);
  });
});
