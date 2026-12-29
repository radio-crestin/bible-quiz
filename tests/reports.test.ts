import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Report, Reportable } from "../src/shared/protocol";
import type { Question, Quiz } from "../src/shared/quiz";
import { Quizzes } from "../src/worker/quizzes";
import { Reports, keepReport } from "../src/worker/reports";
import { Person, Seat } from "./support";

setDefaultTimeout(30_000);

const t = (ro: string, en = ro) => ({ ro, en });
const ask = (text: string, more: object = {}) => ({ type: "question", text: t(text), options: [{ text: t("da"), correct: true }, { text: t("nu") }], seconds: 5, ...more });
const quiz = (...slides: object[]) => ({ format: "bible-quiz/1", title: t("Probă", "Trial"), autoAdvance: false, leaderboardEvery: 1, slides });

/** D1 over a real SQLite, with every migration. */
async function database(whole = true) {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY); INSERT INTO user VALUES ('ana'), ('dan'), ('olga')");
  for (const file of ["0002_quizzes", "0003_ready_quizzes", "0005_results", "0013_plays", ...(whole ? ["0009_reports"] : [])]) db.run(await Bun.file(`migrations/${file}.sql`).text());
  const prepare = (sql: string) => {
    const bound = (...values: any[]) => ({
      first: async () => db.query(sql).get(...values),
      all: async () => ({ results: db.query(sql).all(...values) }),
      run: async () => ({ meta: { changes: db.query(sql).run(...values).changes } }),
    });
    return { bind: bound, ...bound() };
  };
  const batch = (all: { run: () => Promise<unknown> }[]) => Promise.all(all.map((s) => s.run()));
  const d1 = { prepare, batch } as unknown as D1Database;
  const as = (id: string, owner = false) => {
    const who = { id, name: id, owner, email: "", password: true };
    return { quizzes: new Quizzes(d1, who), reports: new Reports(d1, who) };
  };
  return { db, d1, ana: as("ana"), dan: as("dan"), olga: as("olga", true) };
}
const questions = (q: Quiz) => q.slides.filter((s): s is Question => s.type === "question");
const first = (q: Quiz) => questions(q)[0]!;
const fixed = (q: Question, ro: string): Question => ({ ...q, options: [{ text: t(ro), correct: true }, { text: t("altul"), correct: false }] });

describe("the reports of a quiz", () => {
  test("the migration gives every ready question an id of its own, and a copy keeps it", async () => {
    const { db, ana } = await database();
    const all = db.query("SELECT data FROM quiz").all().flatMap((r) => questions(JSON.parse((r as { data: string }).data)));
    expect(all.length).toBeGreaterThan(100);
    expect(all.every((q) => /^[\w-]{1,64}$/.test(q.id!))).toBe(true);
    expect(new Set(all.map((q) => q.id)).size).toBe(all.length);
    const ready = (await ana.quizzes.get("exodus")).quiz;
    expect(first((await ana.quizzes.create(ready)).quiz).id).toBe(first(ready).id!);
  });

  test("a question keeps its id when it is saved without it, and two never share one", async () => {
    const { ana } = await database();
    const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A"), ask("B")));
    const [a, b] = questions(made);
    const saved = (await ana.quizzes.update(id, 1, quiz(ask("New"), ask("B"), ask("A"), { ...a, text: t("Twin") }))).quiz;
    const ids = questions(saved).map((q) => q.id);
    expect(ids[1]).toBe(b!.id);
    expect(ids[3]).toBe(a!.id);
    expect(new Set(ids).size).toBe(4);
  });

  test("each ready question's id is known in advance, wherever the owner moved it and whatever answers they gave it", async () => {
    const { db } = await database(false);
    const read = () => JSON.parse((db.query("SELECT data FROM quiz WHERE id = 'christmas'").get() as { data: string }).data) as Quiz;
    const slides = read().slides;
    const [one, two, three] = slides as [Question, Question, Question];
    const changed = [ask("Added"), three, { ...fixed(two, "Noe") }, { ...one, text: t("Reworded") }, { ...fixed(three, "x") }, ...slides.slice(3)];
    db.query("UPDATE quiz SET data = json_set(data, '$.slides', json(?)) WHERE id = 'christmas'").run(JSON.stringify(changed));
    db.query("INSERT INTO quiz VALUES ('mine', 'ana', 0, 99, 1, 2, ?, 0, 0)").run(JSON.stringify(quiz(two, ask("Mine"))));
    db.run(await Bun.file("migrations/0009_reports.sql").text());
    const ids = questions(read()).map((q) => q.id!);
    expect(ids.slice(1, 3)).toEqual(["christmas-3", "christmas-2"]);
    for (const n of [0, 3, 4]) expect(ids[n]).toMatch(/^[0-9a-f]{32}$/);
    expect(ids.slice(5)).toEqual(slides.slice(3).map((_, n) => `christmas-${n + 4}`));
    const mine = JSON.parse((db.query("SELECT data FROM quiz WHERE id = 'mine'").get() as { data: string }).data) as Quiz;
    expect(first(mine).id).toBe("christmas-2");
  });

  test("a quiz whose questions all have ids is not written again, and a copy without one takes the id its question already has", async () => {
    const { db } = await database(); // the ready quizzes have their ids
    const add = (id: string, owner: string | null, ...slides: object[]) => db.query("INSERT INTO quiz VALUES (?, ?, 1, 99, 1, ?, ?, 0, 0)").run(id, owner, slides.length, JSON.stringify(quiz(...slides)));
    const read = (id: string) => questions(JSON.parse((db.query("SELECT data FROM quiz WHERE id = ?").get(id) as { data: string }).data));
    const { id: known, ...bare } = read("christmas")[1]!;
    add("dans", "dan", ask("Dan's", { id: "dans-own" }), { ...bare, id: "not-the-ready-one" });
    add("copy", "ana", bare, ask("Dan's"), ask("Kept", { id: "kept" }), ask("New"), { type: "info", text: t("Info") });
    const now = () => db.query("SELECT id, data FROM quiz WHERE id <> 'copy' ORDER BY id").all();
    const before = now();
    const again = (await Bun.file("migrations/0009_reports.sql").text()).split("-- What players wrote")[0]!;
    db.run("CREATE TABLE written (id TEXT); CREATE TRIGGER wrote AFTER UPDATE ON quiz BEGIN INSERT INTO written VALUES (new.id); END");
    db.run(again);
    expect(db.query("SELECT id FROM written").all()).toEqual([{ id: "copy" }]);
    expect(now()).toEqual(before);
    const ids = read("copy").map((q) => q.id!);
    expect(ids.slice(0, 3)).toEqual([known!, "dans-own", "kept"]);
    expect(ids[3]).toMatch(/^[0-9a-f]{32}$/);
    db.run(again);
    expect(db.query("SELECT count(*) AS n FROM written").get()).toEqual({ n: 1 });
  });

  test("a copy of a question that has the id of another ready one since gets that id, whatever its words; without ids there, its own", async () => {
    const same = { "david-solomon-1": "easy-start-5", "christmas-1": "easy-start-2", "christmas-4": "easy-start-12", "miracles-parables-2": "easy-start-8", "miracles-parables-3": "easy-start-10", "miracles-parables-4": "easy-start-9", "easter-1": "easy-start-11", "books-8": "acts-paul-7" };
    for (const merged of [true, false]) {
      const { db } = await database(false);
      const read = (id: string) => JSON.parse((db.query("SELECT data FROM quiz WHERE id = ?").get(id) as { data: string }).data) as Quiz;
      const write = (id: string, q: Quiz) => db.query("UPDATE quiz SET data = ? WHERE id = ?").run(JSON.stringify(q), id);
      const place = (id: string) => [id.replace(/-\d+$/, ""), Number(id.match(/\d+$/)![0]) - 1] as const;
      const copies = Object.keys(same).map((was) => read(place(was)[0]).slides[place(was)[1]]!);
      db.query("INSERT INTO quiz VALUES ('mine', 'ana', 0, 99, 1, 8, ?, 0, 0)").run(JSON.stringify(quiz(...copies)));
      if (merged) {
        for (const id of ["easy-start", "acts-paul", "david-solomon", "miracles-parables", "easter", "books"]) write(id, { ...read(id), slides: read(id).slides.map((s, n) => ({ ...s, id: `${id}-${n + 1}` })) as Quiz["slides"] });
        for (const [was, now] of Object.entries(same)) {
          const [[there, at], [from, n]] = [place(was), place(now)];
          if (there === "christmas") continue; // the owner changed this one, so it still has no ids
          const q = read(there);
          q.slides[at] = read(from).slides[n]!;
          write(there, q);
        }
      }
      db.run(await Bun.file("migrations/0009_reports.sql").text());
      expect(questions(read("mine")).map((q) => q.id!)).toEqual(merged ? Object.values(same) : Object.keys(same));
      expect(questions(read("christmas"))[0]!.id).toBe(merged ? "easy-start-2" : "christmas-1");
    }
  });

  test("the same words count together; past a hundred different ones the first and the last stay, and the others are counted", async () => {
    const { db, d1, ana } = await database();
    const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A")));
    for (const words of ["Noe", "noe", "Sem"]) await keepReport(d1, id, first(made), words);
    for (let i = 0; i < 110; i++) await keepReport(d1, id, first(made), `x${i}`);
    expect((db.query("SELECT count(*) AS n FROM report").get() as { n: number }).n).toBe(101);
    const [report] = await ana.reports.list();
    expect(report!.answers.find((a) => a.answer === "Noe")!.times).toBe(2);
    expect(report!.answers.reduce((n, a) => n + a.times, 0)).toBe(113);
    expect(report!.answers.some((a) => a.answer === "Sem")).toBe(true); // no flood drives out what was written before it
    expect(report!.answers.some((a) => a.answer === "x48")).toBe(false); // the oldest written once, after the first fifty
    expect(report!.answers.some((a) => a.answer === "x109")).toBe(true); // a flood before it never shuts out a new one
    expect(await keepReport(d1, id, first(made), "one too many of a game", async () => false)).toBe(false);
    expect((await ana.reports.list())[0]!.answers.at(-1)!.times).toBe(13);
    expect(report!.answers.at(-1)!.answer).toBe("");
    expect(await ana.reports.count()).toBe(1);
  });

  test("only who looks after the quiz sees them, dismisses them or corrects the question", async () => {
    const { d1, ana, dan, olga } = await database();
    const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A")));
    await keepReport(d1, id, first(made), "Noe");
    await keepReport(d1, "exodus", first((await ana.quizzes.get("exodus")).quiz), "Moise");
    expect(await dan.reports.list()).toEqual([]);
    expect((await olga.reports.list()).map((r) => r.quizzes[0]!.id)).toEqual(["exodus"]);
    const [report] = await ana.reports.list();
    expect(report!.quizzes.map((q) => q.id)).toEqual([id]);
    await dan.reports.dismiss(report!.ids);
    await olga.reports.dismiss(report!.ids);
    for (const other of [dan, olga]) await expect(other.reports.correct(id, first(made), fixed(first(made), "x"))).rejects.toMatchObject({ fault: "missing" });
    expect(await ana.reports.count()).toBe(1);
    expect((await ana.quizzes.get(id)).quiz).toEqual(made);
    await ana.reports.dismiss(report!.ids);
    expect(await ana.reports.list()).toEqual([]);
    expect((await ana.quizzes.get(id)).quiz).toEqual(made);
    await expect(new Reports(d1, null).list()).rejects.toMatchObject({ fault: "signin" });
  });

  test("a correction reaches every quiz of theirs with that question, and keeps each one's own time and points", async () => {
    const { d1, ana, dan } = await database();
    const one = await ana.quizzes.create(quiz(ask("A"), ask("B")));
    const was = first(one.quiz);
    const two = await ana.quizzes.create(quiz(ask("C"), { ...was, seconds: 60, points: "double" }));
    const his = await dan.quizzes.create(quiz(was));
    for (const q of [one, two, his]) await keepReport(d1, q.id, was, "Noe");
    expect((await ana.reports.list())[0]).toMatchObject({ answers: [{ answer: "Noe", times: 2 }], quizzes: [{ id: one.id }, { id: two.id }] });
    expect(await ana.reports.correct(one.id, was, fixed(was, "Noe"))).toEqual({ quizzes: 2 });
    const after = await Promise.all([one, two].map((q) => ana.quizzes.get(q.id)));
    expect(first(after[0]!.quiz)).toEqual({ ...was, options: fixed(was, "Noe").options });
    expect(questions(after[1]!.quiz)[1]).toMatchObject({ id: was.id, options: fixed(was, "Noe").options, seconds: 60, points: 2000 });
    expect(questions(after[0]!.quiz)[1]).toEqual(questions(one.quiz)[1]!);
    expect(after.map((q) => q.version)).toEqual([2, 2]);
    const why = { ...fixed(was, "Noe"), explanation: t("Dumnezeu i-a spus") }; // the explanation is corrected in the same way, or taken out
    for (const now of [why, { ...why, explanation: t("") }]) {
      expect(await ana.reports.correct(one.id, first((await ana.quizzes.get(one.id)).quiz), now)).toEqual({ quizzes: 2 });
      for (const q of [one, two]) expect(questions((await ana.quizzes.get(q.id)).quiz).find((s) => s.id === was.id)!.explanation).toEqual(now === why ? why.explanation : undefined);
    }
    expect((await dan.quizzes.get(his.id)).quiz).toEqual(his.quiz);
    expect([await ana.reports.count(), await dan.reports.count()]).toEqual([0, 1]);
  });

  test("the site's owner corrects a ready question also in people's copies, but not where they changed it", async () => {
    const { d1, ana, dan, olga } = await database();
    const ready = (await ana.quizzes.get("exodus")).quiz;
    const was = first(ready);
    const copy = await ana.quizzes.create(ready);
    const own = await dan.quizzes.create(quiz({ ...was, options: [...was.options.slice(0, -1), { text: t("al meu"), correct: false }] }));
    const others = [{ reference: t("Versetul meu") }, { explanation: t("Pe scurt") }, { options: was.options.toReversed() }, { text: t("Altfel") }];
    const changed = await Promise.all(others.map((part) => dan.quizzes.create(quiz({ ...was, ...part }))));
    await keepReport(d1, "exodus", was, "x");
    await keepReport(d1, copy.id, was, "y");
    for (const q of changed) await keepReport(d1, q.id, first(q.quiz), "z");
    expect(await olga.reports.correct("exodus", was, fixed(was, "Noe"))).toEqual({ quizzes: 2 });
    expect(first((await ana.quizzes.get(copy.id)).quiz).options).toEqual(fixed(was, "Noe").options);
    for (const q of [own, ...changed]) expect((await dan.quizzes.get(q.id)).quiz).toEqual(q.quiz);
    expect(await ana.reports.count()).toBe(0);
    // Not corrected, so what was written about them still waits for their maker.
    expect((await dan.reports.list()).flatMap((r) => r.quizzes.map((q) => q.id)).sort()).toEqual(changed.map((q) => q.id).sort());
  });

  test("a correction on a question changed meanwhile, or one that leaves it unplayable, changes nothing", async () => {
    const { ana } = await database();
    const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A")));
    const was = first(made);
    await expect(ana.reports.correct(id, was, { ...was, options: was.options.map((o) => ({ ...o, correct: false })) })).rejects.toMatchObject({ fault: "problems" });
    await expect(ana.reports.correct(id, was, { ...was, options: "A" })).rejects.toMatchObject({ fault: "invalid" });
    await ana.quizzes.update(id, 1, quiz(fixed(was, "Sem")));
    await expect(ana.reports.correct(id, was, fixed(was, "Noe"))).rejects.toMatchObject({ fault: "changed" });
    expect(first((await ana.quizzes.get(id)).quiz).options).toEqual(fixed(was, "Sem").options);
  });

  test("a report of a question that is gone, or already has another right answer, is not kept", async () => {
    const { db, d1, ana } = await database();
    const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A"), ask("B")));
    const [a, b] = questions(made) as [Question, Question];
    await keepReport(d1, id, b, "Noe");
    await ana.quizzes.update(id, 1, quiz(fixed(a, "Sem")));
    await keepReport(d1, id, a, "Noe");
    expect(await ana.reports.list()).toEqual([]);
    expect(db.query("SELECT * FROM report").all()).toEqual([]);
  });
});

test("a correction leaves the scores on the leaderboard as they were given", async () => {
  const { db, ana } = await database();
  const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A")));
  db.run(`INSERT INTO result VALUES ('${id}', 'someone', 'Ana27', 900, 1, 1)`);
  expect(await ana.reports.correct(id, first(made), fixed(first(made), "Noe"))).toEqual({ quizzes: 1 });
  expect(db.query("SELECT score FROM result WHERE quiz_id = ?").all(id)).toEqual([{ score: 900 }]);
});

describe.concurrent("a player's report, on the site", () => {
  let ana: Person;
  beforeAll(async () => void (ana = await Person.signedUp("ana")));
  const flood = new Person();
  const anyone = new Person();
  const game = async (...slides: object[]) => play((await ana.send("POST", "/api/quizzes", quiz(...slides))).body);
  const play = async (made: { id: string; quiz: Quiz }) => {
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id })).body;
    const host = await Seat.open(code, { role: "host", token });
    const phone = await Seat.player(code);
    const as = phone.joined!;
    return {
      made, id: made.id, code, token, host, phone, as,
      shown: (who: object = as) => anyone.send("POST", `/api/games/${code}/shown`, who),
      ids: questions(made.quiz).map((q) => q.id!),
      report: (n: number, answer: string, who: object = as, from?: Record<string, string>) => anyone.send("POST", `/api/games/${code}/reports`, { ...who, question: questions(made.quiz)[n]!.id, answer }, from),
      about: async () => ((await ana.send("GET", "/api/reports")).body as Report[]).find((r) => r.quizzes.some((q) => q.id === made.id)),
      reveal: async (index: number) => {
        if (host.view!.phase === "reveal") {
          host.next();
          await host.phase("board");
        }
        host.next();
        await host.until((s) => s.view!.index === index);
        if (host.view!.next === "options") host.next(); // read aloud first
        await phone.phase("open", index);
        await Bun.sleep(Math.max(0, phone.view!.opensAt - Date.now()) + 50);
        phone.answer(0);
        await phone.phase("reveal", index);
        await host.phase("reveal", index);
      },
    };
  };

  test("goes once the answer is shown, from that game's players only, once each, and moves no score", async () => {
    const g = await game(ask("A"), ask("Secret", { showText: false }));
    const { phone, host } = g;
    expect((await g.report(0, "Noe")).status).toBe(404);
    await g.reveal(0);
    const before = phone.view!.me!.score;
    const heard = phone.heard.length;
    expect((await g.shown()).body).toMatchObject([{ id: g.ids[0], number: 1, text: t("A"), answer: [t("da")], sent: false }]);
    expect((await g.report(1, "Noe")).status).toBe(404);
    expect((await g.report(0, " \n\u202e ")).status).toBe(422);
    for (const who of [{ id: g.as.id, token: "x" }, { id: "__proto__", token: "x" }, { id: "x", token: g.token }]) {
      expect((await g.report(0, "Noe", who)).status).toBe(404);
      expect((await g.shown(who)).status).toBe(404);
    }
    const twice = await Promise.all([g.report(0, "  Noe\n și fiii "), g.report(0, "Noe")]);
    expect(twice.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((await g.about())!.answers.reduce((n, a) => n + a.times, 0)).toBe(1);
    expect((await g.shown()).body[0].sent).toBe(true);
    expect((await ana.send("GET", "/api/me")).body.reports).toBeGreaterThan(0);

    // The question read aloud stays unwritten, for its reporter too.
    await g.reveal(1);
    expect(((await g.shown()).body as Reportable[])[1]!.text).toBeNull();
    // Nobody else in the game heard of the report, and the correction leaves the score.
    const { question } = (await g.about())!;
    expect((await ana.send("POST", "/api/reports/correct", { quizId: g.id, was: question, now: fixed(question, "Noe") })).body).toEqual({ quizzes: 1 });
    host.next();
    await phone.phase("podium");
    expect(phone.heard.slice(heard).join("") + host.heard.join("")).not.toContain("Noe");
    expect(phone.view!.me!.score).toBeGreaterThanOrEqual(before);
    expect(before).toBeGreaterThan(0);
  });

  test("goes while the question is still open, not before, and tells nothing of its answer", async () => {
    const g = await game(ask("A"), ask("Secret", { showText: false }), ask("C"));
    const { phone, host } = g;
    const screen = await Seat.open(g.code, { role: "screen" });
    const open = async (index: number) => {
      host.next();
      await phone.phase("ready", index);
      expect(phone.view!.slide).not.toHaveProperty("id");
      expect((await g.report(index, "Noe")).status).toBe(404);
      if (host.view!.next === "options") host.next();
      await phone.phase("open", index);
    };
    await open(0);
    const heard = phone.heard.length;
    expect(phone.view!.slide!.id).toBe(g.ids[0]!);
    expect((await g.shown()).body).toEqual([]); // that list has the right answers
    expect(await g.report(0, "Noe")).toMatchObject({ status: 204, body: "" });
    expect((await g.report(0, "Sem")).status).toBe(409);
    expect((await g.report(1, "Noe")).status).toBe(404);
    expect((await g.about())!.answers).toEqual([{ answer: "Noe", times: 1 }]);
    for (const seat of [phone, screen]) expect(seat.view!.slide).not.toHaveProperty("correct");
    expect(screen.view!.slide).not.toHaveProperty("id");
    expect(phone.heard.slice(heard).join("") + screen.heard.join("")).not.toContain("Noe");
    // It took no answer from them and gave none.
    await Bun.sleep(Math.max(0, phone.view!.opensAt - Date.now()) + 50);
    phone.answer(0);
    await phone.phase("reveal", 0);
    expect(phone.view!.me!.result).toMatchObject({ right: true });
    expect((await g.shown()).body).toMatchObject([{ id: g.ids[0], sent: true }]);
    host.next();
    await host.phase("board");
    await open(1);
    expect(phone.view!.slide!.text).toBeNull();
    expect((await g.report(1, "Sem")).status).toBe(204);
    // Another quiz in the same room: its first question, while only the last game has shown answers.
    host.say({ t: "end" });
    await host.phase("podium");
    const other = (await ana.send("POST", "/api/quizzes", quiz(ask("D")))).body;
    expect((await ana.send("PUT", `/api/games/${g.code}/quiz`, { token: g.token, quizId: other.id })).status).toBeLessThan(300);
    await host.phase("lobby");
    host.next();
    await phone.phase("open", 0);
    expect((await anyone.send("POST", `/api/games/${g.code}/reports`, { ...g.as, question: questions(other.quiz)[0]!.id, answer: "Noe" })).status).toBe(204);
  });

  test("goes from a game among friends too, where every phone shows the question's words", async () => {
    const made = (await ana.send("POST", "/api/quizzes", quiz(ask("A", { showText: false })))).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id, friends: true })).body;
    const [starter, friend] = [await Seat.player(code, { host: token }), await Seat.player(code)];
    const id = first(made.quiz).id!;
    const report = (who: Seat, answer: string) => anyone.send("POST", `/api/games/${code}/reports`, { ...who.joined!, question: id, answer });
    await starter.until((s) => s.view!.names?.length === 2);
    starter.next();
    await friend.phase("open", 0);
    expect(friend.view!.slide!.id).toBe(id);
    expect(friend.view).not.toHaveProperty("quizId"); // the quiz may be its maker's alone
    expect((await report(friend, "Noe")).status).toBe(204);
    await Bun.sleep(Math.max(0, friend.view!.opensAt - Date.now()) + 50);
    for (const seat of [starter, friend]) seat.answer(0);
    await friend.phase("reveal", 0);
    expect((await anyone.send("POST", `/api/games/${code}/shown`, friend.joined!)).body).toMatchObject([{ id, text: t("A"), sent: true }]);
    expect((await report(starter, "noe")).status).toBe(204);
    // Among friends too, the last game can be reported once the next one waits.
    await friend.until((s) => s.view!.phase === "podium", 20_000);
    starter.say({ t: "again" });
    await friend.phase("lobby");
    expect((await anyone.send("POST", `/api/games/${code}/shown`, starter.joined!)).body).toMatchObject([{ id }]);
    const all = (await ana.send("GET", "/api/reports")).body as Report[];
    expect(all.find((r) => r.quizzes.some((q) => q.id === made.id))!.answers).toMatchObject([{ times: 2 }]);
  });

  test("still goes once the host closed the game, when only its questions are left", async () => {
    const g = await game(ask("A"), ask("B"));
    await g.reveal(0);
    g.host.say({ t: "end" });
    await g.phone.phase("podium");
    await g.host.phase("podium");
    g.host.say({ t: "end" });
    await g.phone.until((s) => s.closed !== null);
    expect((await anyone.send("GET", `/api/games/${g.code}`)).status).toBe(404);
    expect((await g.shown()).body).toHaveLength(1);
    expect((await g.report(1, "Noe")).status).toBe(404);
    expect((await g.report(0, "Noe")).status).toBe(204);
    expect((await g.report(0, "Sem")).status).toBe(409);
    expect((await g.about())!.answers).toEqual([{ answer: "Noe", times: 1 }]);
  });

  test("about the last game still finds its question when the host starts another quiz in the same room", async () => {
    const g = await game(ask("A"));
    const other = (await ana.send("POST", "/api/quizzes", quiz(ask("B"), ask("C")))).body;
    await g.reveal(0);
    g.host.next();
    await g.host.phase("podium");
    expect((await ana.send("PUT", `/api/games/${g.code}/quiz`, { token: g.token, quizId: other.id })).status).toBeLessThan(300);
    const late = await Seat.player(g.code);
    await g.host.phase("lobby");
    expect((await g.shown()).body).toMatchObject([{ id: g.ids[0], text: t("A") }]);
    // Who came in for the new quiz sees nothing of the old one.
    expect((await g.shown(late.joined!)).body).toEqual([]);
    expect((await g.report(0, "Noe", late.joined!)).status).toBe(404);
    await g.reveal(0);
    late.leave();
    expect((await g.report(0, "Noe")).status).toBe(204);
    expect((await g.about())!.question.text).toEqual(t("A"));
    const all = (await ana.send("GET", "/api/reports")).body as Report[];
    expect(all.filter((r) => r.quizzes.some((q) => q.id === other.id))).toEqual([]);
  });

  test("shares its question with the whole game's: past twenty different answers they are only counted", async () => {
    const g = await game(ask("A"));
    const crowd = await Promise.all(Array.from({ length: 24 }, () => Seat.player(g.code)));
    await g.host.until((s) => s.view?.names?.length === 25);
    g.host.next();
    await g.phone.phase("open", 0);
    await g.phone.phase("reveal", 0);
    const sent = await Promise.all(crowd.map((s, i) => g.report(0, `junk ${i}`, s.joined!, { "cf-connecting-ip": `198.51.100.${i}` })));
    expect(sent.every((r) => r.status === 204)).toBe(true);
    const { answers } = (await g.about())!;
    expect(answers.filter((a) => a.answer)).toHaveLength(20);
    expect(answers.at(-1)).toEqual({ answer: "", times: 4 });
  });

  test("from one network's many games: a real answer stays, and few new ones are kept", async () => {
    const real = await game(ask("A"));
    await real.reveal(0);
    expect((await real.report(0, "Noe")).status).toBe(204);
    const games = await Promise.all([1, 2, 3].map(() => play(real.made)));
    const ready = await Promise.all(games.map(async (g, n) => {
      const seats = [g.phone, ...(await Promise.all(Array.from({ length: 7 }, () => Seat.player(g.code))))];
      await g.host.until((s) => s.view?.names?.length === 8);
      g.host.next();
      await Promise.all(seats.map((s) => s.phase("open", 0)));
      await Bun.sleep(Math.max(0, g.phone.view!.opensAt - Date.now()) + 50);
      for (const s of seats) s.answer(0);
      await g.phone.phase("reveal", 0);
      return seats.map((s, i) => () => {
        const from = { "cf-connecting-ip": `2001:db8:${real.code.slice(0, 3)}:${real.code.slice(3)}::${n}${i}` };
        return flood.send("POST", `/api/games/${g.code}/reports`, { ...s.joined!, question: real.ids[0], answer: `junk ${n}-${i}` }, from);
      });
    }));
    const minute = () => Math.floor(Date.now() / 60_000);
    const start = minute();
    const sent = await Promise.all(ready.flat().map((send) => send()));
    const minutes = minute() - start + 1;
    expect(sent.map((r) => r.status)).toEqual(Array(24).fill(204));
    const { answers } = (await real.about())!;
    expect(answers.some((a) => a.answer === "Noe")).toBe(true);
    expect(answers.filter((a) => a.answer.startsWith("junk")).length).toBeLessThanOrEqual(20 * minutes);
    expect(answers.reduce((n, a) => n + a.times, 0)).toBe(25);
  });

  test("is one person's, in that game: a flood from one address is stopped", async () => {
    const g = await game(ask("A"));
    const all = await Promise.all(Array.from({ length: 90 }, () => flood.send("POST", `/api/games/${g.code}/reports`, { id: "x", token: "x", question: "x", answer: "x" })));
    expect(all.filter((r) => r.status === 429).length).toBeGreaterThan(0);
  });
});
