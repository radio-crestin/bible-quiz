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
const quiz = (...slides: object[]) => ({ format: "bible-quiz/1", title: t("Probă", "Trial"), slides });

/** D1 over a real SQLite, with every migration. */
async function database() {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY); INSERT INTO user VALUES ('ana'), ('dan'), ('olga')");
  for (const file of ["0002_quizzes", "0003_ready_quizzes", "0004_reports"]) db.run(await Bun.file(`migrations/${file}.sql`).text());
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
  const as = (id: string, owner = false) => ({ quizzes: new Quizzes(d1, { id, name: id, owner }), reports: new Reports(d1, { id, name: id, owner }) });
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

  test("the same words count together; thirty different ones are kept, and the rest only counted", async () => {
    const { db, d1, ana } = await database();
    const { id, quiz: made } = await ana.quizzes.create(quiz(ask("A")));
    for (const words of ["Noe", "noe", "Sem"]) await keepReport(d1, id, first(made), words);
    for (let i = 0; i < 40; i++) await keepReport(d1, id, first(made), `x${i}`);
    expect((db.query("SELECT count(*) AS n FROM report").get() as { n: number }).n).toBeLessThanOrEqual(31);
    const [report] = await ana.reports.list();
    expect(report!.answers.find((a) => a.answer === "Noe")!.times).toBe(2);
    expect(report!.answers.reduce((n, a) => n + a.times, 0)).toBe(43);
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
    expect(questions(after[1]!.quiz)[1]).toMatchObject({ id: was.id, options: fixed(was, "Noe").options, seconds: 60, points: "double" });
    expect(questions(after[0]!.quiz)[1]).toEqual(questions(one.quiz)[1]!);
    expect(after.map((q) => q.version)).toEqual([2, 2]);
    expect((await dan.quizzes.get(his.id)).quiz).toEqual(his.quiz);
    expect([await ana.reports.count(), await dan.reports.count()]).toEqual([0, 1]);
  });

  test("the site's owner corrects a ready question also in people's copies, but not where they changed it", async () => {
    const { d1, ana, dan, olga } = await database();
    const ready = (await ana.quizzes.get("exodus")).quiz;
    const was = first(ready);
    const copy = await ana.quizzes.create(ready);
    const own = await dan.quizzes.create(quiz({ ...was, options: [...was.options.slice(0, -1), { text: t("al meu"), correct: false }] }));
    await keepReport(d1, "exodus", was, "x");
    await keepReport(d1, copy.id, was, "y");
    expect(await olga.reports.correct("exodus", was, fixed(was, "Noe"))).toEqual({ quizzes: 2 });
    expect(first((await ana.quizzes.get(copy.id)).quiz).options).toEqual(fixed(was, "Noe").options);
    expect((await dan.quizzes.get(own.id)).quiz).toEqual(own.quiz);
    expect(await ana.reports.count()).toBe(0);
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

describe.concurrent("a player's report, on the site", () => {
  let ana: Person;
  beforeAll(async () => void (ana = await Person.signedUp("ana")));
  const flood = new Person();
  const anyone = new Person();
  const game = async (...slides: object[]) => {
    const made = (await ana.send("POST", "/api/quizzes", quiz(...slides))).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: made.id })).body;
    const host = await Seat.open(code, { role: "host", token });
    const phone = await Seat.player(code, "Rut");
    const as = phone.joined!;
    return {
      id: made.id as string, code, token, host, phone, as,
      shown: (who: object = as) => anyone.send("POST", `/api/games/${code}/shown`, who),
      report: (index: number, answer: string, who: object = as) => anyone.send("POST", `/api/games/${code}/reports`, { ...who, index, answer }),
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
    expect((await g.shown()).body).toMatchObject([{ index: 0, number: 1, text: t("A"), answer: [t("da")], sent: false }]);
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

  test("is one person's, in that game: a flood from one address is stopped", async () => {
    const g = await game(ask("A"));
    const all = await Promise.all(Array.from({ length: 90 }, () => flood.send("POST", `/api/games/${g.code}/reports`, { id: "x", token: "x", index: 0, answer: "x" })));
    expect(all.filter((r) => r.status === 429).length).toBeGreaterThan(0);
  });
});
