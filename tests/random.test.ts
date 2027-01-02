import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { ranksOf } from "../scripts/quizzes/levels";
import { everyReady } from "../scripts/quizzes/load";
import { eq } from "drizzle-orm";
import { questionPlay, questionRank } from "../src/db/schema";
import { EVERY, type Part, TESTAMENTS } from "../src/shared/parts";
import type { Question } from "../src/shared/quiz";
import { type Level, easeOf, levelOf } from "../src/shared/ranks";
import { drawName, drawOf, isRandom, subjectIn } from "../src/shared/random";
import { BOOKS } from "../src/shared/bible";
import { slideProblems } from "../src/shared/check";
import { placesOf } from "../src/shared/bible";
import { asNumber, leading } from "../src/shared/numbers";
import { readNumbers, supplyFor } from "../src/worker/supply";
import { countAnswers, inOrder } from "../src/worker/plays";
import { draw, drawFor, drawn } from "../src/worker/random";
import { putRanks } from "../src/worker/ranks";
import { keepReport } from "../src/worker/reports";
import { type Ready, putReady } from "../src/worker/shelf";
import { table } from "./database";
import { Person, Seat, sql } from "./support";

setDefaultTimeout(60_000); // all the ready quizzes go into a database of its own, and the machine may be busy

let t: Awaited<ReturnType<typeof table>>, all: Ready[];
beforeAll(async () => {
  [t, all] = await Promise.all([table(), everyReady()]);
  await putReady(t.d1, all);
});
const ids = (some: { id?: string }[]) => some.map((q) => q.id!);
const WHOLE = { count: 15, about: null };
const many = <T>(n: number, one: () => Promise<T>) => Promise.all(Array.from({ length: n }, one));

describe("the name of a random quiz", () => {
  test("says how many questions and about what, and nothing else is one", () => {
    for (const count of [10, 15, 40]) for (const about of [null, "people", "people-david", "books-1-samuel"]) expect(drawOf(drawName({ count, about }))).toEqual({ count, about });
    for (const bad of ["random-", "random-4", "random-51", "random-100", "random-15-", "random-15-pets", "random-15-general", "random-15-people-a.b", "random-15-people--x", "random-15-people-X", "x-random-15", "random-15\n", "rc-people-david-1", `random-15-people-${"a".repeat(200)}`, ""]) expect([bad, drawOf(bad)]).toEqual([bad, null]);
    expect(["rc-general-quick", "random-10", "rc-topics-mixed-1", "easy-start"].map(isRandom)).toEqual([true, true, false, false]);
  });
});

describe("the questions drawn", () => {
  test("are ours as they are, as many as asked, none twice in a game, and others in the next", async () => {
    const known = new Map(all.flatMap((r) => r.quiz.slides).map((s) => [(s as Question).id, s as Question]));
    const games = await many(40, () => draw(t.d1, { count: 40, about: null }));
    for (const game of games) {
      expect([game.length, new Set(ids(game)).size, new Set(game.map((q) => `${q.text.ro} ${q.options.map((o) => o.text.ro)}`)).size]).toEqual([40, 40, 40]);
      for (const q of game) expect([q.text, q.options, q.seconds]).toEqual([known.get(q.id!)!.text, known.get(q.id!)!.options, undefined]);
    }
    const shared = games.slice(1).map((g, i) => ids(g).filter((id) => ids(games[i]!).includes(id)).length);
    expect(shared.reduce((a, b) => a + b) / shared.length).toBeLessThan(1.5); // 40 of nearly 12,000: hardly any by chance
  });

  test("are a good mix: many parts of the Bible, no verse twice, and no person, event, topic or answer in too many", async () => {
    const part = (q: Question) => { const at = BOOKS.findIndex(([ro]) => q.reference.ro.startsWith(`${ro} `)); return [5, 17, 22, 39, 43, 44, 65, 66].findIndex((end) => at >= 0 && at < end); };
    const most = (some: string[]) => Math.max(...Object.values(Object.groupBy(some, (x) => x)).map((x) => x!.length));
    for (const game of await many(60, () => draw(t.d1, WHOLE))) {
      const verses = game.map((q) => q.reference.ro).filter(Boolean);
      expect(new Set(game.map(part)).size).toBeGreaterThanOrEqual(5);
      expect(new Set(verses).size).toBe(verses.length);
      expect(most(game.map((q) => String(part(q))))).toBeLessThanOrEqual(6);
      expect(most(game.flatMap((q) => (q.tags ?? []).map((x) => x.en)))).toBeLessThanOrEqual(6);
      expect(most(game.map((q) => q.options.filter((o) => o.correct).map((o) => o.text.en).join()))).toBeLessThanOrEqual(3);
    }
  });

  test("about a theme or one subject come from its own quizzes, and all there are when they are too few", async () => {
    const of = (about: string) => new Set(all.filter((r) => about.includes("-") ? subjectIn(r.id) === about : r.id.startsWith(`rc-${about}-`)).flatMap((r) => ids(r.quiz.slides as Question[])));
    for (const about of ["events", "people-david", "people-john-baptist", "books-genesis", "books-1-samuel"]) {
      const theirs = of(about), game = ids(await draw(t.d1, { count: 20, about }));
      expect([about, game.length, game.filter((id) => !theirs.has(id))]).toEqual([about, Math.min(20, theirs.size), []]);
    }
    const subjects = [...new Set(all.filter((r) => r.quiz.about).flatMap((r) => subjectIn(r.id) ?? []))];
    const least = subjects.toSorted((a, b) => of(a).size - of(b).size)[0]!;
    expect(new Set(ids(await draw(t.d1, { count: 50, about: least })))).toEqual(of(least));
    expect(await draw(t.d1, { count: 10, about: "people-nobody" }).catch((e) => e.fault)).toBe("missing");
  });

  test("those already seen come back only when there are no others", async () => {
    const about = "people-titus", first = ids(await draw(t.d1, { count: 10, about })), second = ids(await draw(t.d1, { count: 10, about }, first));
    const total = new Set(all.filter((r) => subjectIn(r.id) === about).flatMap((r) => ids(r.quiz.slides as Question[]))).size;
    expect(second.filter((id) => first.includes(id)).length).toBe(Math.max(0, 20 - total));
    expect(new Set(ids(await draw(t.d1, { count: 10, about }, [...first, ...second]))).size).toBe(10);
  });

  test("for somebody who missed some: a few of those come again, and nothing else that they had lately", async () => {
    const before = ids(await draw(t.d1, { count: 50, about: null })), missed = before.slice(0, 5), seen = before.slice(5);
    for (const game of await many(20, async () => ids((await drawFor(t.d1, WHOLE, { seen, missed })).slides))) {
      const again = game.filter((id) => missed.includes(id));
      expect([game.length, new Set(game).size, game.filter((id) => seen.includes(id)).length]).toEqual([15, 15, 0]);
      expect([again.length >= 2, again.length <= 3, missed.includes(game[0]!)]).toEqual([true, true, false]);
    }
  });

  test("how hard each one is goes by how many people got it right, and somebody at a higher level gets harder ones", async () => {
    const about = "people-titus", { slides, ease } = await drawFor(t.d1, { count: 10, about }), [hard, easy] = ids(slides) as [string, string];
    await countAnswers(t.d1, { [hard]: { asked: 300, hits: 15 }, [easy]: { asked: 300, hits: 290 } });
    await countAnswers(t.d1, { [hard]: { asked: 100, hits: 5 } });
    expect(Object.keys(ease).sort()).toEqual(ids(slides).sort());
    const now = (await drawFor(t.d1, { count: 50, about })).ease;
    expect([now[hard]! < 0.08, now[easy]! > 0.92]).toEqual([true, true]);
    const mean = async (level: number) => { const games = await many(15, () => drawFor(t.d1, { count: 10, about: null }, { level })); return games.flatMap((g) => Object.values(g.ease)).reduce((a, b) => a + b) / 150; };
    await countAnswers(t.d1, Object.fromEntries(ids(all.flatMap((r) => r.quiz.slides as Question[])).filter((id, i, some) => some.indexOf(id) === i).map((id, i) => [id, { asked: 1000, hits: 100 + 800 * ((i * 7919) % 1000) / 1000 | 0 }])));
    const [low, high] = [await mean(0.1), await mean(0.9)];
    expect(low).toBeGreaterThan(high + 0.1);
  });

  test("with a Testament, a difficulty or both chosen every question is one of those, by how people really answer it, and there are enough for any choice", async () => {
    await putRanks(t.d1, await ranksOf(all));
    // The test before this one gave each question answers of its own, so hardly any has the level we gave it.
    const answers = async () => new Map((await t.d1.read.select({ id: questionRank.question, part: questionRank.part, level: questionRank.level, asked: questionPlay.asked, hits: questionPlay.hits }).from(questionRank).leftJoin(questionPlay, eq(questionPlay.question, questionRank.question))).map((r) => [r.id, { part: r.part, level: levelOf(easeOf(r.level, r.asked ?? 0, r.hits ?? 0)), ours: r.level }]));
    const facts = await answers(), some: readonly Level[][] = [[1], [2], [3], [1, 3], [1, 2, 3]];
    await Promise.all([TESTAMENTS.old, TESTAMENTS.new, EVERY, ...EVERY.map((one) => [one])].flatMap((parts) => some.map(async (levels) => {
      const name = drawName({ count: 50, about: null, parts, levels }), game = (await drawn(t.d1, name))!.slides as Question[], its = ids(game).map((id) => facts.get(id)!);
      expect([name, game.length, new Set(ids(game)).size]).toEqual([name, 50, 50]);
      if (parts.length < EVERY.length) expect([name, its.filter((q) => !(parts as readonly (Part | null)[]).includes(q.part)).length]).toEqual([name, 0]);
      expect([name, its.filter((q) => !levels.includes(q.level)).length]).toEqual([name, 0]);
    })));
    // Those that they missed, and a taste for hard ones, bring nothing that was left out.
    const missed = [...facts].filter(([, q]) => q.part === "b" || q.level === 3).slice(0, 30).map(([id]) => id);
    const { slides } = await drawFor(t.d1, { count: 15, about: null, parts: TESTAMENTS.new, levels: [1] }, { missed, level: 0.95 });
    expect(ids(slides).filter((id) => facts.get(id)!.level !== 1 || !(TESTAMENTS.new as (Part | null)[]).includes(facts.get(id)!.part))).toEqual([]);
  });

  test("the quiz is named for what it is about, in both languages", async () => {
    const title = async (id: string) => (await drawn(t.d1, id))!.title;
    expect(await title("random-15")).toEqual({ ro: "15 întrebări la întâmplare", en: "15 random questions" });
    expect(await title("random-20-people-david")).toEqual({ ro: "David: 20 de întrebări la întâmplare", en: "David: 20 random questions" });
    expect(await title("random-15-of-jc-at-13")).toEqual({ ro: "Noul Testament: 15 întrebări ușoare și grele la întâmplare", en: "The New Testament: 15 random easy and hard questions" });
    expect(await title("random-10-books")).toEqual({ ro: "Cărți ale Bibliei: 10 întrebări la întâmplare", en: "Books of the Bible: 10 random questions" });
    expect((await drawn(t.d1, "random-20-people-david"))!.bare).toEqual({ ro: "David", en: "David" }); // in a battle, which has no number of them
    expect(await drawn(t.d1, "rc-people-david-1")).toBeNull();
  });
});

describe("what a battle for a map asks", () => {
  test("its questions with a number have one each, in both languages, and a verse that is there; the ready ones are asked as they are, without their options", async () => {
    const { ids: ready, own } = await readNumbers(), known = new Map(all.flatMap((r) => r.quiz.slides as Question[]).map((q) => [q.id!, q]));
    expect([new Set(ready).size, new Set(own.map(({ q }) => q.id)).size]).toEqual([ready.length, own.length]);
    for (const id of ready) {
      const q = known.get(id), asked = q && asNumber(q);
      expect([id, asked?.typed, asked?.options.length]).toEqual([id, "number", 1]);
      expect(asked!.text).toEqual(q!.text);
      expect([id, q!.options.find((o) => o.correct)!.text.ro.replace(/\D/g, "")]).toEqual([id, expect.stringContaining(asked!.options[0]!.text.ro.replace(/000$/, ""))]);
    }
    for (const { q, part } of own) {
      const [place] = placesOf(q.reference.en);
      expect([q.id, slideProblems(q), Number(q.options[0]!.text.ro) > 0, q.text.ro.endsWith("?") && q.text.en.endsWith("?"), part !== null, placesOf(q.reference.ro)[0]]).toEqual([q.id, [], true, true, true, place!]);
    }
    expect([leading("40 de ani"), leading("12.000"), leading("30 de mii"), leading("3,000 men"), leading("doi"), leading("6:14")]).toEqual([40, 12_000, 30_000, 3000, null, null]);
  });

  test("more are brought as it goes on: of its subject while there are any, then of all, and never one that it had", async () => {
    const had: string[] = [];
    for (const id of ["random-40-people-titus", "rc-people-titus-1", "somebodys-own"]) for (let n = 0; n < 3; n++) {
      const { choice, number } = await supplyFor(t.d1, id, { choice: 24, number: 16 }, had), now = ids([...choice, ...number]);
      expect([id, choice.length, number.length, new Set(now).size, now.some((one) => had.includes(one))]).toEqual([id, 24, 16, 40, false]);
      expect([choice.some((q) => q.typed), number.every((q) => q.typed === "number")]).toEqual([false, true]);
      had.push(...now);
    }
    expect(await supplyFor(t.d1, "random-40", { choice: 0, number: 0 }, [])).toEqual({ choice: [], number: [], ease: {} });
  });

  test("with a Testament and a difficulty chosen a battle goes on with those, and a number to guess is never from the other Testament", async () => {
    await putRanks(t.d1, await ranksOf(all));
    const facts = new Map((await t.d1.read.select({ id: questionRank.question, part: questionRank.part, level: questionRank.level, asked: questionPlay.asked, hits: questionPlay.hits }).from(questionRank).leftJoin(questionPlay, eq(questionPlay.question, questionRank.question))).map((r) => [r.id, { part: r.part, level: levelOf(easeOf(r.level, r.asked ?? 0, r.hits ?? 0)) }]));
    const own = new Map((await readNumbers()).own.map(({ q, part }) => [q.id as string, part]));
    for (const parts of [TESTAMENTS.old, TESTAMENTS.new] as (Part | null)[][]) for (const level of [1, 2, 3] as Level[]) {
      const had: string[] = [], id = drawName({ count: 40, about: null, parts: parts as Part[], levels: [level] });
      for (let n = 0; n < 3; n++) {
        const { choice, number } = await supplyFor(t.d1, id, { choice: 24, number: 16 }, had);
        expect([id, choice.length, number.length]).toEqual([id, 24, 16]);
        expect([id, ids(choice).filter((q) => !parts.includes(facts.get(q)!.part) || facts.get(q)!.level !== level)]).toEqual([id, []]);
        expect([id, ids(number).filter((q) => !parts.includes(own.has(q) ? own.get(q)! : facts.get(q)!.part))]).toEqual([id, []]);
        had.push(...ids([...choice, ...number]));
      }
    }
  });

  test("a ready one that was asked for its number is reported as the question that it is, where it can be corrected", async () => {
    const [id] = (await readNumbers()).ids, { id: quizId, quiz } = all.find((r) => r.quiz.slides.some((one) => (one as Question).id === id))!, q = (quiz.slides as Question[]).find((one) => one.id === id)!;
    const wrong = { ...asNumber(q)!, options: [{ text: { ro: "999999", en: "999999" }, correct: true }] };
    expect([await keepReport(t.d1, quizId, asNumber(q)!, "nu asa"), await keepReport(t.d1, quizId, wrong, "nici asa")]).toEqual([true, false]); // the second one has another right answer by now
  });
});

describe("the general quizzes", () => {
  test("are in the list, with a filter of their own, near the beginning, and are found by their name but not by their sample's questions", async () => {
    const shelf = await t.quizzes.shelf(), general = shelf.filter((q) => q.theme === "general").map((q) => q.id).sort();
    expect(general).toEqual(["rc-general-long", "rc-general-marathon", "rc-general-mixed", "rc-general-quick"]);
    const orders = Array.from({ length: 50 }, () => inOrder(shelf, "mixed").ids);
    for (const order of orders) expect([order.length, new Set(order).size, order.slice(0, 12).filter((id) => general.includes(id)).sort()]).toEqual([shelf.length, shelf.length, general]);
    expect(new Set(orders.map((o) => o.findIndex((id) => general.includes(id)))).size).toBeGreaterThan(1);
    expect((await t.quizzes.search("maraton")).map((q) => q.id)).toEqual(["rc-general-marathon"]);
    const { quiz } = all.find((r) => r.id === "rc-general-marathon")!;
    for (const s of quiz.slides.slice(0, 10) as Question[]) for (const words of [s.text.en, s.text.ro]) {
      expect((await t.quizzes.search(words)).map((q) => q.id).filter(isRandom)).toEqual([]);
      expect((await t.quizzes.order(shelf, { sort: "played", search: words })).ids.filter(isRandom)).toEqual([]);
    }
  });

  test("a question corrected or reported in a random game is the ready quizzes' own", async () => {
    const [q] = (await draw(t.d1, { count: 5, about: "people-titus" })) as [Question];
    expect(await keepReport(t.d1, "random-5-people-titus", q, "Altcineva")).toBe(true);
    const { quiz_id: holder } = await t.db.query("SELECT quiz_id FROM report WHERE question = ?").get(q.id);
    const kept = (await t.quizzes.get(holder)).quiz.slides.find((s) => s.type === "question" && s.id === q.id);
    expect(kept).toMatchObject({ text: q.text });
    await t.db.query("UPDATE quiz SET data = replace(data, ?, ?) WHERE data LIKE '%' || ? || '%'").run(JSON.stringify(q.text.en).slice(1, -1), "Corrected?", `"${q.id}"`);
    const again = (await many(6, () => draw(t.d1, { count: 50, about: "people-titus" }))).flat().filter((x) => x.id === q.id);
    expect(again.length).toBeGreaterThan(0);
    for (const x of again) expect(x.text.en).toBe("Corrected?");
  });
});

describe("a question that its ready quizzes no longer have", () => {
  test("is in no random game, also when a general quiz has it in its sample", async () => {
    const sample = all.find((r) => r.id === "rc-general-quick")!.quiz.slides[0] as Question, about = all.find((r) => r.quiz.theme !== "general" && ids(r.quiz.slides as Question[]).includes(sample.id!))!.id;
    const { d1, db } = t;
    await db.query(`UPDATE quiz SET data = (SELECT jsonb_set(data::jsonb, '{slides}', (SELECT jsonb_agg(s) FROM jsonb_array_elements(data::jsonb -> 'slides') s WHERE s ->> 'id' <> ?)))::text WHERE theme <> 'general' AND data LIKE '%' || ? || '%'`).run(sample.id!, `"${sample.id}"`);
    expect((await db.query("SELECT quiz_id FROM question_search WHERE id = ?").get(sample.id!)).quiz_id).toStartWith("rc-general-");
    // Drawn with all others counted as seen, it would come first.
    const others = (await db.query("SELECT id FROM question_search WHERE id <> ?").all(sample.id!)).map((r) => r.id);
    expect(ids(await draw(d1, WHOLE, others))).not.toContain(sample.id!);
    expect(ids(await draw(d1, { count: 50, about: subjectIn(about) }, others))).not.toContain(sample.id!);
  });
});

/** On the site itself. */
describe("a random game", () => {
  const post = (path: string, body: object) => new Person().send("POST", path, body);
  /** What each game in this room asked, as its players saw it: every slide's own text, one after another. */
  const texts = async (seat: Seat, games: number) => {
    const seen: string[] = [];
    for (let i = 0; i < games; i++) {
      await seat.until((s) => s.view?.phase !== "lobby" && s.view?.phase !== "podium" && Boolean(s.view?.slide?.text));
      seen.push(JSON.stringify(seat.view!.slide!.text));
      seat.say({ t: "end" });
      await seat.phase("podium");
      seat.say({ t: "again" });
    }
    return seen;
  };

  test("a group that stays for several games picks questions at random each time, and is asked none of them twice", async () => {
    // There are 20 questions about Titus: two other games of them have none in common only where the room says what it asked.
    const { code, token } = (await post("/api/games", { quizId: "random-10-people-titus", friends: true })).body, ana = await Seat.player(code, { host: token });
    const asked = async (count: number) => {
      for (const end = Date.now() + 5000; Date.now() < end; await Bun.sleep(50)) {
        const [kept] = await sql(`SELECT value FROM public.live WHERE name LIKE '%${code}' AND key = 'slides'`), slides = kept ? (JSON.parse(kept.value) as { id: string }[]) : [];
        if (slides.length === count) return slides.map(({ id }) => id);
      }
      throw new Error(`no ${count} questions`);
    };
    const first = await asked(10);
    for (const [count, old] of [[6, 0], [5, 1]] as const) {
      ana.next();
      await ana.until((s) => s.view!.phase !== "lobby");
      ana.say({ t: "end" });
      await ana.phase("podium");
      expect((await new Person().send("PUT", `/api/games/${code}/quiz`, { quizId: `random-${count}-people-titus`, token })).status).toBe(204);
      await ana.phase("lobby");
      const now = await asked(count), twice = now.filter((id) => first.includes(id));
      expect(twice).toHaveLength(old); // the last game wants five, and only four are left
      first.push(...now);
    }
    ana.leave();
  });

  test("everyone gets the same questions, and playing again in the same room brings others", async () => {
    const { body } = await post("/api/games", { quizId: "rc-general-quick", friends: true });
    const [ana, dan] = [await Seat.player(body.code, { host: body.token }), await Seat.player(body.code)];
    const asked: string[] = [];
    for (let game = 0; game < 3; game++) {
      await ana.phase("lobby");
      ana.next();
      await Promise.all([ana, dan].map((s) => s.until((x) => Boolean(x.view?.slide?.text))));
      expect(dan.view!.slide!.text).toEqual(ana.view!.slide!.text);
      expect(ana.view!.questions).toBe(10);
      asked.push(JSON.stringify(ana.view!.slide!.text));
      ana.say({ t: "end" });
      await Promise.all([ana.phase("podium"), dan.phase("podium")]);
      ana.say({ t: "again" });
      ana.say({ t: "again" }); // pressed twice
    }
    expect(new Set(asked).size).toBe(3);
    ana.leave(), dan.leave();
  });

  test("anyone plays one alone or online, without an account; it has no leaderboard, and a name that isn't one is no quiz", async () => {
    const { status, body } = await post("/api/games", { quizId: "random-10-people-titus", alone: true });
    expect(status).toBe(201);
    const seat = await Seat.open(body.code, { role: "player", host: body.token });
    expect(new Set(await texts(seat, 4)).size).toBeGreaterThan(1);
    seat.leave();
    const [one, two] = await Promise.all([post("/api/online", { quizId: "random-15-events" }), post("/api/online", { quizId: "random-15-events" })]);
    expect([one.status, two.body.code]).toEqual([200, one.body.code]);
    // For a map there is a lobby apart, whose page is told of no number of questions: those of whoever waits there already, also once others come.
    const map = () => post("/api/online", { quizId: "random-15-events", battle: "RO", taste: { level: 0.2, seen: [], missed: [] } }), waits = (await map()).body.code;
    const ana = await Seat.player(waits);
    expect([waits === one.body.code, ana.view!.questions, ana.view!.title, ana.view!.battle!.country, (await map()).body.code]).toEqual([false, 0, { ro: "Întâmplări", en: "Events" }, "RO", waits]);
    const late = await Seat.open(waits, { role: "player" });
    await late.until((s) => s.view !== null);
    expect([late.view!.battle, late.view!.names]).toEqual([{ country: "RO" }, undefined]); // and nobody's name before they are in it
    ana.leave();
    late.leave();
    expect((await post("/api/online", { quizId: "random-15", battle: "XX" })).status).toBe(422);
    for (const id of ["random-15", "rc-general-quick"]) expect((await new Person().send("GET", `/api/quizzes/${id}/top`)).status).toBe(404);
    for (const quizId of ["random-99", "random-15-people-nobody", "random-15-people-david' OR 1=1"]) expect((await post("/api/games", { quizId })).status).toBe(404);
  });

  test("a wrong question is reported from it, also once other questions came, and is written down for a ready quiz that has it", async () => {
    const { body } = await post("/api/games", { quizId: "rc-general-quick", friends: true });
    const ana = await Seat.player(body.code, { host: body.token });
    const ask = (what: string, more = {}) => post(`/api/games/${body.code}/${what}`, { ...ana.joined, ...more });
    const report = async (question: string, answer: string) => {
      expect((await ask("reports", { question, answer })).status).toBe(204);
      expect(await sql(`SELECT q.owner_id, r.quiz_id LIKE 'rc-%' AND r.quiz_id NOT LIKE 'rc-general-%' AS ready, strpos(q.data, '"${question}"') > 0 AS has FROM report r JOIN quiz q ON q.id = r.quiz_id WHERE r.answer = '${answer}'`)).toEqual([{ owner_id: null, ready: true, has: true }]);
    };
    ana.next();
    await ana.phase("open", 0);
    await Bun.sleep(Math.max(0, ana.view!.opensAt - Date.now()) + 60);
    ana.answer(0);
    await ana.phase("reveal", 0);
    const [first] = (await ask("shown")).body;
    const word = crypto.randomUUID();
    await report(first.id, `now ${word}`);
    ana.say({ t: "end" });
    await ana.phase("podium");
    ana.say({ t: "again" });
    await ana.phase("lobby");
    const other = await Seat.player(body.code); // nobody reports the same question twice: they were not in that game
    expect((await post(`/api/games/${body.code}/reports`, { ...other.joined, question: first.id, answer: `never ${word}` })).status).not.toBe(204);
    expect((await ask("shown")).body.map((q: { id: string }) => q.id)).toEqual([first.id]);
    ana.leave(), other.leave();
  });

  test("online, played to the end by somebody who may be on leaderboards: nothing of it is kept, but that it was played", async () => {
    const run = crypto.randomUUID().slice(0, 8), quizId = `rc-general-test-${run}`; // two questions, so that it is soon over
    const right = async (id: string): Promise<number[]> => {
      const [{ options }] = await sql(`SELECT (q.data::json -> 'slides' -> s.nth -> 'options') AS options FROM question_search s JOIN quiz q ON q.id = s.quiz_id WHERE s.id = '${id}'`);
      return options.flatMap((o: { correct?: boolean }, i: number) => (o.correct ? [i] : []));
    };
    await sql(`INSERT INTO quiz (id, public, position, questions, data, created_at, updated_at) SELECT '${quizId}', 1, position, 2, jsonb_set(data::jsonb, '{slides}', jsonb_path_query_array(data::jsonb, '$.slides[0 to 1]'))::text, 0, 1 FROM quiz WHERE id = 'rc-general-quick'`);
    try {
      const [ana, dan] = [await Person.signedUp("random1"), await Person.signedUp("random2")];
      const { code } = (await ana.send("POST", "/api/online", { quizId })).body;
      const seats = await Promise.all([ana, dan].map(async (who) => Seat.player(code, { key: (await who.send("POST", "/api/results/key", { quizId, name: "Ana" })).body.key })));
      for (const s of seats) s.say({ t: "ready" });
      for (const index of [0, 1]) {
        await Promise.all(seats.map(async (s) => {
          await s.until((x) => x.view?.phase === "open" && x.view.index === index, 20_000);
          await Bun.sleep(Math.max(0, s.view!.opensAt - Date.now()) + 60);
          s.answer(...(await right(s.view!.slide!.id!)));
        }));
      }
      await Promise.all(seats.map((s) => s.until((x) => x.view?.phase === "podium", 20_000)));
      for (const s of seats) expect(s.view!.me).toMatchObject({ hits: 2, shown: true }); // with no points nothing would be kept of any quiz
      let played: any[] = [];
      for (const end = Date.now() + 5000; !played[0]?.ended && Date.now() < end; await Bun.sleep(50)) played = await sql(`SELECT games, ended FROM play WHERE quiz_id = '${quizId}'`);
      expect(played).toEqual([{ games: 1, ended: 1 }]);
      expect(await sql(`SELECT name FROM result WHERE quiz_id = '${quizId}'`)).toEqual([]);
      expect((await ana.send("GET", "/api/results")).body).toEqual([]);
      expect((await ana.send("POST", `/api/games/${code}/top`, { ...seats[0]!.joined!, name: "Ana" })).status).toBe(404); // nor when they ask for it
    } finally {
      await sql(`DELETE FROM quiz WHERE id = '${quizId}'`);
    }
  });
});
