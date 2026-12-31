import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { TELLING } from "../src/shared/limits";
import type { Slide } from "../src/shared/quiz";
import { Game } from "../src/worker/game";
import { front } from "../src/worker/front";
import { type Note, type OnShelf, countPlay, inOrder, noteGame } from "../src/worker/plays";
import { table } from "./database";

setDefaultTimeout(30_000); // each test has a PostgreSQL database of its own, and the machine may be busy

const t = (s: string) => ({ ro: s, en: s });
const ask = (): Slide => ({ type: "question", text: t("?"), showText: true, seconds: 20, points: 1000, reference: t(""), options: [{ text: t("a"), correct: true }, { text: t("b"), correct: false }] });
const info = { type: "info", title: t("!"), body: t("") } as unknown as Slide;

/** Plays a game question by question; for each, what everyone chose (0 is right), and what the site then counts. */
function play(slides: Slide[], answers: Record<string, number>[], { names = Object.keys(answers[0]!), robots = [] as string[], then = (_: Game) => {} } = {}) {
  const game = Game.create("123456", { title: t("Quiz"), slides, auto: false }, 0);
  for (const n of names) game.join(n, n, "hash", new Set(), 0);
  for (const n of robots) game.players.get(n)!.robot = 0;
  const counted: unknown[] = [];
  let now = 1000;
  const until = (phase: string) => { for (let i = 0; game.state.phase !== phase && i < 10; i++) game.next(game.state.phase, game.state.index, (now += 100)); };
  for (const round of answers) {
    until("open");
    for (const [name, choice] of Object.entries(round)) expect(game.answer(name, game.state.index, [choice], game.state.opensAt + 10)).toBe(true);
    counted.push(game.counts(now));
    until("reveal");
    counted.push(game.counts(now), game.counts(now));
    then(game);
  }
  return { game, counted: counted.filter(Boolean) };
}

describe("what a game counts for", () => {
  test("once as played, from the first answer, and once as over, with the share of right answers", () => {
    expect(play([ask(), ask(), ask(), info], [{ Ana: 0, Dan: 1 }, { Ana: 0, Dan: 1 }, { Ana: 0, Dan: 0 }]).counted).toEqual([{ games: 1, score: null }, { games: 0, score: 667 }]);
    expect(play([ask()], [{ Ana: 0 }]).counted).toEqual([{ games: 1, score: 1000 }]); // both at once
  });

  test("not at all while nobody answered, and never by how far a game stopped early went", () => {
    expect(play([ask(), ask()], [{}, {}], { names: ["Ana"] }).counted).toEqual([]);
    const { game, counted } = play([ask(), ask()], [{ Ana: 1 }]);
    game.finish(9000);
    expect([counted, game.counts(9000)]).toEqual([[{ games: 1, score: null }], null]);
  });

  test("robots are not players: alone they count for nothing, and beside a person change nothing", () => {
    expect(play([ask()], [{ Bot: 1 }], { robots: ["Bot"] }).counted).toEqual([]);
    expect(play([ask()], [{ Ana: 0, Bot: 1 }], { robots: ["Bot"] }).counted).toEqual([{ games: 1, score: 1000 }]);
  });

  test("a question let pass is a wrong answer, but not one asked while the phone was away", () => {
    expect(play([ask(), ask()], [{ Ana: 0 }, {}]).counted.at(-1)).toEqual({ games: 0, score: 500 });
    expect(play([ask(), ask(), ask(), ask()], [{}, {}, { Ana: 0 }, { Ana: 0 }] as Record<string, number>[], { names: ["Ana"] }).counted.at(-1)).toEqual({ games: 0, score: 500 }); // at the start too
    expect(play([ask(), ask()], [{ Ana: 0 }, { Ana: 0 }], { names: ["Ana", "Asleep"] }).counted.at(-1)).toEqual({ games: 0, score: 1000 }); // a phone that only lies there
    expect(play([ask(), ask()], [{ Ana: 0 }, {}], { then: (game) => void (game.players.get("Ana")!.left = 1) }).counted.at(-1)).toEqual({ games: 0, score: 1000 });
  });

  test("a game skipped through counts as played, but says nothing of how hard its quiz is", () => {
    const skipped: Record<string, number>[] = [{}, {}, {}, { Ana: 1 }];
    expect(play(skipped.map(ask), skipped, { names: ["Ana"] }).counted).toEqual([{ games: 1, score: null }]);
    expect(play(skipped.map(ask), [{ Ana: 0 }, {}, { Ana: 1 }, {}]).counted).toEqual([{ games: 1, score: null }, { games: 0, score: 250 }]);
  });

  test("the same people playing again are another game, however soon, and so is another quiz in their room", () => {
    const { game } = play([ask()], [{ Ana: 0 }]);
    const once = (now: number, other?: Parameters<Game["again"]>[1]) => {
      game.finish(now);
      game.again(now, other);
      for (let i = 0; game.state.phase !== "open" && i < 5; i++) game.next(game.state.phase, game.state.index, now);
      expect(game.counts(now)).toBeNull();
      game.answer("Ana", 0, [1], game.state.opensAt + 10);
      game.close(now);
      return game.counts(now);
    };
    expect([once(20_000), once(30_000, { quizId: "other", title: t("Alt"), slides: [ask()], auto: false })]).toEqual(Array(2).fill({ games: 1, score: 0 }));
    // Begun and ended in a loop, they count no faster than one a minute after the first twenty.
    const loop = Array.from({ length: 1800 }, (_, i) => once(40_000 + i * 1000)).filter(Boolean).length;
    expect(loop).toBeWithin(40, 51);
  });
});

describe("the order", () => {
  const on = (id: string, scores: number[] = [], games = scores.length): OnShelf => ({ id, theme: null, about: null, questions: 15, games, ended: scores.length, score: scores.reduce((a, b) => a + b, 0) });
  const many = Array.from({ length: 200 }, (_, i) => on(`q${i}`));

  test("mixed: every quiz once, in another order each time, and the first of the list is as likely to end up anywhere", () => {
    const orders = Array.from({ length: 300 }, () => inOrder(many, "mixed").ids);
    for (const ids of orders) expect(ids.toSorted()).toEqual(many.map((q) => q.id).toSorted());
    expect(new Set(orders.map(String)).size).toBe(300);
    const places = orders.map((ids) => ids.indexOf("q0"));
    expect(places.reduce((a, b) => a + b) / 300).toBeWithin(75, 125);
  });

  test("played: the most games first, then all those nobody played", () => {
    const { ids, told } = inOrder([...many, on("some", [], 3), on("most", [], 40), on("one", [], 1)], "played");
    expect(ids.slice(0, 3)).toEqual(["most", "some", "one"]);
    expect(ids.toSorted()).toEqual(["most", "one", "some", ...many.map((q) => q.id)].toSorted());
    expect(told).toEqual({ most: 40, some: 3, one: 1 });
  });

  test("hardest: the lowest average first, only among those played often enough, and one bad game does not decide", () => {
    const good = Array<number>(TELLING).fill(700);
    const { ids, told } = inOrder([on("easy", good.map(() => 900)), on("hard", good.map(() => 300)), on("unlucky", [...good, 0]), on("once", [0]), on("never")], "hardest");
    expect(ids).toEqual(["hard", "unlucky", "easy"]);
    expect(told).toEqual({ hard: 30, unlucky: 58, easy: 90 });
    expect(inOrder([on("few", good.map(() => 500)), on("lots", [...good, ...good].map(() => 500))], "hardest").ids).toEqual(["lots", "few"]);
  });
});

describe("the list that a page gets", () => {
  const quiz = (title: string, theme = "books", about = "Geneza", word = "x") => ({ title: t(title), theme, about: t(about), keywords: [t(word)], slides: [{ type: "question", text: t("?"), options: [{ text: t("a"), correct: true }, { text: t("b") }] }] });
  async function shelf() {
    const all = await table();
    const ids: Record<string, string> = {};
    for (const [title, ...more] of [["A"], ["B", "books", "Rut", "potop"], ["C", "people", "Noe", "potop"], ["D", "people", "Noe"]] as [string, ...string[]][]) {
      ids[title] = (await all.quizzes.create(quiz(title, ...more))).id;
      await all.quizzes.publish(ids[title], true);
    }
    ids.hidden = (await all.quizzes.create(quiz("Ascuns", "books", "Geneza", "potop"))).id;
    const played = async (title: string, ...scores: (number | null)[]) => { for (const score of scores) await countPlay(all.d1, ids[title]!, { games: 1, score }); };
    const order = async (of: object) => {
      const found = await all.quizzes.order(await all.quizzes.shelf(), { sort: "mixed", ...of });
      expect(found.some.map((q) => q.id)).toEqual(found.ids.slice(0, (of as { count?: number }).count ?? 100));
      return found.ids.map((id) => Object.keys(ids).find((k) => ids[k] === id)!);
    };
    return { ...all, ids, played, order };
  }

  test("the order goes with the theme, the subject and the search, and what is not public is in none", async () => {
    const { order, played, quizzes } = await shelf();
    await played("hidden", ...Array<number>(9).fill(0));
    await played("B", ...Array<number>(TELLING).fill(800));
    await played("C", ...Array<number>(TELLING + 1).fill(200));
    await played("D", null);
    expect((await order({ count: 2 })).toSorted()).toEqual(["A", "B", "C", "D"]);
    expect(await order({ sort: "played" })).toEqual(["C", "B", "D", "A"]);
    expect(await order({ sort: "played", theme: "people" })).toEqual(["C", "D"]);
    expect(await order({ sort: "played", theme: "books", about: "Geneza" })).toEqual(["A"]);
    expect(await order({ sort: "played", search: "potop" })).toEqual(["C", "B"]);
    expect(await order({ sort: "hardest" })).toEqual(["C", "B"]);
    expect(await order({ sort: "hardest", search: "potop", theme: "books" })).toEqual(["B"]);
    expect((await order({ search: "potop" })).toSorted()).toEqual(["B", "C"]);
    expect(await order({ sort: "played", search: '"' })).toEqual([]);
    const early = async (search: string) => (await quizzes.order(await quizzes.shelf(), { sort: "hardest", search })).early;
    expect([await early("potop"), await early("A"), await early("zzz")]).toEqual([0, 1, 0]); // nothing found is not the same as too early to tell
  });

  test("the home page's list is made some times and given to very many, and what changed or left the list is in nobody's from then on, however it happened", async () => {
    const { d1, db, quizzes, ids } = await shelf();
    const read = await quizzes.shelf();
    const ask = async (times: number) => (await Promise.all(Array.from({ length: times }, () => front(d1, read)))).map((json) => JSON.parse(json) as { ids: string[]; some: { id: string; title: { ro: string } }[] });
    const titles = async (times = 100) => {
      const all = (await ask(times)).map(({ some }) => some.map((q) => q.title.ro).sort().join());
      expect(new Set(all).size).toBe(1); // the same for everyone
      return all[0];
    };
    for (const { ids: order, some } of await ask(100)) {
      expect(order.toSorted()).toEqual(read.map((q) => q.id).toSorted());
      expect(some.map((q) => q.id)).toEqual(order);
    }
    expect(new Set((await ask(100)).map(({ ids: order }) => order.join())).size).toBeGreaterThan(8); // of 24 orders that four can have

    let asked = 0;
    const batch = d1.batch.bind(d1);
    d1.batch = ((statements) => (asked++, batch(statements))) as typeof d1.batch;
    expect(await titles(300)).toBe("A,B,C,D");
    expect(asked).toBeLessThan(5); // they look together
    d1.batch = batch;

    const { version, quiz: was } = await quizzes.get(ids.A!);
    await quizzes.update(ids.A!, version, { ...was, title: t("Altfel") });
    expect(await titles()).toBe("Altfel,B,C,D");
    await quizzes.publish(ids.B!, false);
    expect(await titles()).toBe("Altfel,C,D");
    await db.query("DELETE FROM quiz WHERE id = ?").run(ids.C!); // as with the account of whoever made it
    expect(await titles()).toBe("Altfel,D");
    await quizzes.publish(ids.B!, true);
    expect(await titles()).toBe("Altfel,B,D");
  });

  test("a sorted search keeps to the quizzes about what was typed, and goes into the questions only when there are none", async () => {
    const { quizzes, d1 } = await table();
    const make = async (title: string, keyword: string, question: string, games: number) => {
      const made = quiz(title, "people", "x", keyword);
      const { id } = await quizzes.create({ ...made, slides: [{ ...made.slides[0]!, text: t(question) }] });
      await quizzes.publish(id, true);
      for (let i = 0; i < games; i++) await countPlay(d1, id, { games: 1, score: 500 });
    };
    await make("Meserii", "Lucru", "Ce era David înainte să fie împărat? Dar Amos?", 9);
    await make("David (1)", "Goliat", "Cine?", 2);
    await make("Psalmii", "David", "Cine?", 3);
    const titles = async (search: string) => (await quizzes.order(await quizzes.shelf(), { sort: "played", search })).some.map((q) => q.title.ro);
    expect(await titles("david")).toEqual(["Psalmii", "David (1)"]);
    expect(await titles("amos")).toEqual(["Meserii"]);
  });

  test("the next quizzes come by their ids, in that order, and never one that is not public", async () => {
    const { quizzes, ids } = await shelf();
    expect((await quizzes.some([ids.C!, ids.hidden!, "nothing", ids.A!])).map((q) => q.title.ro)).toEqual(["C", "A"]);
    expect(await quizzes.some([""])).toEqual([]);
  });

  test("with other questions a quiz's average starts again, and its games stay; another title changes neither", async () => {
    const { quizzes, db, ids, played } = await shelf();
    await played("A", 500, null);
    const row = () => db.query("SELECT games, ended, score FROM play WHERE quiz_id = ?").get(ids.A!);
    const { version, quiz: was } = await quizzes.get(ids.A!);
    await quizzes.update(ids.A!, version, { ...was, title: t("Alt titlu") });
    expect(await row()).toEqual({ games: 2, ended: 1, score: 500 });
    await quizzes.update(ids.A!, version + 1, { ...was, slides: [...was.slides, { ...was.slides[0]!, id: undefined }] });
    expect(await row()).toEqual({ games: 2, ended: 0, score: 0 });
  });

  test("many games that begin and end at the same moment are written together, and each one counts", async () => {
    const { d1, db, ids } = await shelf();
    const row = (title: string) => db.query("SELECT games, ended, score FROM play WHERE quiz_id = ?").get(ids[title]!);
    const before = Object.fromEntries(await Promise.all(["A", "B"].map(async (title) => [title, { games: 0, ended: 0, score: 0, ...(await row(title)) }] as const)));
    let writes = 0;
    const batch = d1.batch.bind(d1);
    d1.batch = ((statements) => (writes++, batch(statements))) as typeof d1.batch;
    await Promise.all(Array.from({ length: 300 }, (_, i) => countPlay(d1, i % 3 ? ids.A! : i % 2 ? ids.B! : "gone", i % 2 ? { games: 1, score: null } : { games: 0, score: 500 })));
    expect(writes).toBeLessThan(5);
    d1.batch = batch;
    expect(await row("A")).toEqual({ games: before.A!.games + 100, ended: before.A!.ended + 100, score: before.A!.score + 50_000 });
    expect(await row("B")).toEqual({ games: before.B!.games + 50, ended: before.B!.ended, score: before.B!.score });
  });

  test("many games are noted together, and one whose begin and end come at the same moment is whole", async () => {
    const { d1, db, ids } = await shelf();
    const note = (i: number, more: Partial<Note> = {}): Note => ({ id: `game ${i}`, quizId: i ? ids.A! : "gone", way: "hall", began: 1000 + i, players: 5, seen: 0, questions: 3, score: null, ...more });
    let writes = 0;
    const batch = d1.batch.bind(d1);
    d1.batch = ((statements) => (writes++, batch(statements))) as typeof d1.batch;
    const end = { at: 9000, how: "finished" as const };
    await Promise.all(Array.from({ length: 100 }, (_, i) => [noteGame(d1, note(i)), ...(i % 2 ? [noteGame(d1, note(i, { end, players: 4, seen: 3, score: 700 }))] : [])]).flat());
    expect(writes).toBeLessThan(5);
    d1.batch = batch;
    const row = (i: number) => db.query("SELECT * FROM game WHERE id = ?").get(`game ${i}`);
    expect(await row(0)).toEqual({ id: "game 0", quiz_id: null, way: "hall", began: 1000, ended: null, how: null, players: 5, seen: 0, questions: 3, score: null });
    expect(await row(1)).toEqual({ id: "game 1", quiz_id: ids.A!, way: "hall", began: 1001, ended: 9000, how: "finished", players: 5, seen: 3, questions: 3, score: 700 });
    expect((await db.query("SELECT count(*) AS n FROM game").get())).toEqual({ n: 100 });
    // The end may come long after, or before a begin that was held up.
    await noteGame(d1, note(2, { end, score: 300, seen: 2 }));
    await noteGame(d1, note(1));
    expect(await row(2)).toMatchObject({ ended: 9000, how: "finished", score: 300, seen: 2 });
    expect(await row(1)).toMatchObject({ ended: 9000, how: "finished", score: 700, seen: 3 });
  });

  test("a game of a quiz deleted meanwhile counts for nothing, and is no error", async () => {
    const { d1, db } = await shelf();
    await countPlay(d1, "gone", { games: 1, score: 3 });
    expect((await db.query("SELECT * FROM play").all())).toEqual([]);
  });
});
