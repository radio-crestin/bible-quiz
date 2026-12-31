import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { doubts } from "../scripts/ready/doubts";
import { everyReady } from "../scripts/ready/load";
import { slideProblems } from "../src/shared/check";
import { placesOf } from "../src/shared/bible";
import type { Question, Quiz } from "../src/shared/quiz";
import { isGeneral } from "../src/shared/random";
import { type Decision, DoubtsDesk, putDoubts } from "../src/worker/doubts";
import { Quizzes } from "../src/worker/quizzes";
import { Reports, keepReport, sameQuestion } from "../src/worker/reports";
import { putReady } from "../src/worker/shelf";
import { table, viewer } from "./database";

setDefaultTimeout(60_000);

const list = await doubts();
const ready = await everyReady();
const asks = (q: Quiz) => q.slides.filter((s): s is Question => s.type === "question");
const has = (q: Quiz, id: string) => asks(q).find((s) => s.id === id);
/** Those of the ready quizzes that have one of the first four doubts, and one more. */
const four = list.slice(0, 4), ids = four.map((d) => d.id);
const some = [...ready.filter((r) => !isGeneral(r.id) && ids.some((id) => has(r.quiz, id))), ready.find((r) => !list.some((d) => has(r.quiz, d.id)))!];

async function site() {
  const { d1, db } = await table();
  await putReady(d1, some);
  await putDoubts(d1, four);
  const desk = new DoubtsDesk(d1, viewer);
  const now = async (id: string) => {
    const { results } = await d1.prepare("SELECT id, owner_id, data, questions FROM quiz ORDER BY n").all<{ id: string; owner_id: string | null; data: string; questions: number }>();
    return results.filter((r) => some.some((s) => s.id === r.id && has(s.quiz, id))).map((r) => ({ id: r.id, questions: r.questions, quiz: JSON.parse(r.data) as Quiz, is: has(JSON.parse(r.data), id) }));
  };
  const open = async (id: string) => (await desk.list()).open.find((d) => d.id === id)!;
  const decide = async (id: string, how: Decision, own?: Question) => desk.decide(id, how, (await open(id)).question, own);
  /** What a new version of the site does before it starts, with something else changed too, so that it does write. */
  const deploy = async (quizzes = some.map((r, i) => (i ? r : { ...r, quiz: { ...r.quiz, title: { ...r.quiz.title, en: `${r.quiz.title.en} (new)` } } }))) => (await putReady(d1, quizzes), putDoubts(d1, four));
  return { d1, db, desk, now, open, decide, deploy };
}

test("every doubt is about a question of ours, says why with a verse, and proposes another one that could be asked", async () => {
  expect(list.length).toBe(80);
  expect(new Set(list.map((d) => d.id)).size).toBe(80);
  const asked = new Map(ready.flatMap((r) => asks(r.quiz)).map((q) => [q.id!, q]));
  const report = await Bun.file("content/resurse-crestine/report/intrebari-gresite.json").json();
  for (const { id } of report.questions) expect(list.some((d) => d.id === id)).toBe(true);
  const theirs = Bun.file("content/ebiblia/right-answers.tsv"); // not in every copy of the code
  if (await theirs.exists()) for (const line of (await theirs.text()).split("\n")) if (line.includes("theirs is right, ours stays")) expect(list.map((d) => d.id)).toContain(line.split("\t")[1]!);
  for (const { id, why, proposal } of list) {
    expect([id, slideProblems(proposal)]).toEqual([id, []]);
    expect([id, sameQuestion(asked.get(id)!, proposal)]).toEqual([id, false]);
    if (proposal.reference.ro !== "Filipeni") expect([id, placesOf(proposal.reference.ro).length > 0, placesOf(proposal.reference.en).length]).toEqual([id, true, placesOf(proposal.reference.ro).length]); // "Filipeni": how often a word is in the whole letter
    expect([id, new Set(proposal.options.map((o) => o.text.ro)).size, new Set(proposal.options.map((o) => o.text.en)).size]).toEqual([id, proposal.options.length, proposal.options.length]);
    const ro = [why.ro, proposal.text.ro, ...proposal.options.map((o) => o.text.ro)], en = [why.en, proposal.text.en, ...proposal.options.map((o) => o.text.en)];
    expect([id, ro.filter((s) => !s || /[şţŞŢ"“`]|\s\s|^\s|\s$/.test(s)), en.filter((s) => !s || /[ăâîșț„"`]|\s\s|^\s|\s$/i.test(s))]).toEqual([id, [], []]);
  }
});

describe("the owner's decisions", () => {
  test("until they decide, a question stays as it is", async () => {
    const { desk, now } = await site();
    const { open, settled } = await desk.list();
    expect([open.map((d) => d.id), settled]).toEqual([ids, []]);
    expect(await DoubtsDesk.count(desk["db"])).toBe(4);
    for (const d of open) {
      expect((await now(d.id)).length).toBe(d.quizzes);
      for (const { is } of await now(d.id)) expect(sameQuestion(is!, d.question)).toBe(true);
      expect(sameQuestion(d.question, d.proposal)).toBe(false);
    }
  });

  test("each holds in every quiz of the site that has the question, and through the next versions; the leaderboards stay", async () => {
    const { d1, desk, now, decide, deploy, open } = await site();
    const [taken, written, kept, out] = ids as [string, string, string, string];
    const was = (await open(kept)).question;
    const own: Question = { ...(await open(written)).question, options: [{ text: { ro: "Da", en: "Yes" }, correct: true }, { text: { ro: "Nu", en: "No" }, correct: false }] };
    const empty = { text: { ro: "", en: " " }, correct: false }; // the window has four places for options, and sends those that were left empty too
    const long = (await now(out)).map((q) => q.questions);
    for (const { id } of some) await d1.prepare("INSERT INTO result (quiz_id, player, name, score, hits, at) VALUES (?, 'x', 'Ana', 900, 5, 1)").bind(id).run();
    const results = async () => (await d1.prepare("SELECT count(*) AS n FROM result").first<{ n: number }>())!.n;
    const before = await results();
    expect(before).toBe(some.length);
    expect((await decide(taken, "taken")).quizzes).toBe((await now(taken)).length);
    await decide(written, "written", { ...own, options: [...own.options, empty, empty] });
    expect((await decide(kept, "kept")).quizzes).toBe(0);
    await decide(out, "out");
    const holds = async () => {
      expect((await now(taken)).filter((q) => !sameQuestion(q.is!, four[0]!.proposal))).toEqual([]);
      expect((await now(written)).filter((q) => !sameQuestion(q.is!, own))).toEqual([]);
      expect((await now(written)).map((q) => q.is!.options.length)).toEqual((await now(written)).map(() => 2));
      expect((await now(kept)).filter((q) => !sameQuestion(q.is!, was))).toEqual([]);
      const without = await now(out);
      expect(without.map((q) => [q.is, q.questions, asks(q.quiz).length])).toEqual(long.map((n) => [undefined, n - 1, n - 1]));
      for (const { quiz, questions } of without) expect([quiz.description.ro, quiz.description.en]).toEqual([expect.stringMatching(new RegExp(`^${questions} întrebări`)), expect.stringMatching(new RegExp(`^${questions} questions`))]);
      const { open, settled } = await desk.list();
      expect([open, settled.map((s) => [s.id, s.decision]).sort()]).toEqual([[], [[taken, "taken"], [written, "written"], [kept, "kept"], [out, "out"]].sort()]);
      expect(await results()).toBe(before);
    };
    await holds();
    await deploy();
    await holds();
    await deploy(some);
    await holds();
    // Still ours: what a new version corrects in the rest of such a quiz arrives.
    const { quiz, id } = (await now(taken))[0]!;
    await deploy(some.map((r) => (r.id === id ? { ...r, quiz: { ...r.quiz, title: { ro: "Alt titlu", en: "Another title" } } } : r)));
    expect((await now(taken)).find((q) => q.id === id)!.quiz.title.ro).toBe("Alt titlu");
    expect(quiz.title.ro).not.toBe("Alt titlu");
    await holds();
  });

  test("one that is taken back is as it was everywhere, and waits again; also after a new version", async () => {
    for (const later of [false, true]) {
      const { desk, now, decide, deploy, open } = await site();
      for (const [i, how] of (["taken", "written", "kept", "out"] as const).entries()) {
        const id = ids[i]!, was = await now(id), { question, proposal } = await open(id);
        await decide(id, how, how === "written" ? { ...proposal, text: { ro: "A mea?", en: "Mine?" } } : undefined);
        if (later) await deploy(some);
        await desk.undo(id);
        expect((await now(id)).map((q) => [q.id, q.questions, asks(q.quiz).map((s) => s.id), q.quiz.description])).toEqual(was.map((q) => [q.id, q.questions, asks(q.quiz).map((s) => s.id), q.quiz.description]));
        expect((await now(id)).filter((q) => !sameQuestion(q.is!, question))).toEqual([]);
        expect((await desk.list()).open.map((d) => d.id)).toContain(id);
        await expect(desk.undo(id)).rejects.toThrow("changed");
      }
      await deploy(some);
      for (const id of ids) expect((await now(id)).filter((q) => !sameQuestion(q.is!, has(some.find((r) => r.id === q.id)!.quiz, id)!))).toEqual([]);
    }
  });

  test("nobody's own quiz loses a question; an untouched copy is corrected, a changed one is not", async () => {
    const { d1, decide } = await site();
    const dan = new Quizzes(d1, { ...viewer, id: "dan", owner: false });
    const [taken, , , out] = ids as [string, string, string, string];
    const copyOf = async (id: string, change = (q: Quiz) => q) => (await dan.create(change(some.find((r) => has(r.quiz, id))!.quiz))).id;
    const [same, others, whole] = [await copyOf(taken), await copyOf(taken, (q) => ({ ...q, slides: q.slides.map((s) => (s.type === "question" && s.id === taken ? { ...s, options: s.options.toReversed() } : s)) })), await copyOf(out)];
    await decide(taken, "taken");
    await decide(out, "out");
    const is = async (quiz: string, id: string) => has((await dan.get(quiz)).quiz, id);
    expect(sameQuestion((await is(same, taken))!, four[0]!.proposal)).toBe(true);
    expect(sameQuestion((await is(others, taken))!, four[0]!.proposal)).toBe(false);
    expect(await is(whole, out)).toBeDefined();
  });

  test("a general quiz keeps its length when one of its sample is taken out, and has it corrected as every other", async () => {
    const { d1, desk, open } = await site();
    const general = ready.find((r) => r.id === "rc-general-quick")!;
    const with2 = { ...general, quiz: { ...general.quiz, slides: [...(await Promise.all([ids[0]!, ids[3]!].map(async (id) => (await open(id)).question))), ...general.quiz.slides.slice(2)] } };
    const is = async () => { const quiz = JSON.parse((await d1.prepare("SELECT data FROM quiz WHERE id = ?").bind(general.id).first<{ data: string }>())!.data) as Quiz; return [quiz.slides.length, quiz.description.ro, sameQuestion(has(quiz, ids[0]!)!, four[0]!.proposal), Boolean(has(quiz, ids[3]!))]; };
    await putReady(d1, [...some, with2]);
    for (const [i, how] of [[0, "taken"], [3, "out"]] as const) { const { id, question } = await open(ids[i]!); await desk.decide(id, how, question); }
    expect(await is()).toEqual([10, general.quiz.description.ro, true, true]);
    await putReady(d1, [...some, { ...with2, quiz: { ...with2.quiz, title: { ro: "Alt titlu", en: "Another title" } } }]);
    expect(await is()).toEqual([10, general.quiz.description.ro, true, true]);
  });

  test("two windows do not decide the same question twice, and an unfinished question is not taken", async () => {
    const { desk, open } = await site();
    const { id, question } = await open(ids[0]!);
    await expect(desk.decide(id, "written", question, { ...question, options: [] })).rejects.toThrow("invalid");
    await expect(desk.decide(id, "written", question, { ...question, options: question.options.map((o) => ({ ...o, correct: false })) })).rejects.toThrow("problems");
    await expect(desk.decide(id, "kept", { ...question, text: { ro: "Alta", en: "Another" } })).rejects.toThrow("changed");
    const [first, second] = await Promise.allSettled([desk.decide(id, "kept", question), desk.decide(id, "out", question)]);
    expect([first.status, second.status]).toEqual(["fulfilled", "rejected"]);
  });

  test("what is decided while a new version is put in the database holds too", async () => {
    const { d1, now, decide } = await site();
    const batch = d1.batch.bind(d1);
    let once = false;
    d1.batch = (async (statements: Parameters<typeof batch>[0]) => {
      if (!once && statements.some((s) => s.sql.includes("INSERT INTO quiz"))) (once = true), await decide(ids[0]!, "taken"); // the texts to write were made before it
      return batch(statements);
    }) as typeof d1.batch;
    await putReady(d1, some.map((r) => ({ ...r, quiz: { ...r.quiz, title: { ro: `${r.quiz.title.ro}!`, en: `${r.quiz.title.en}!` } } })));
    expect(once).toBe(true);
    expect((await now(ids[0]!)).filter((q) => !sameQuestion(q.is!, four[0]!.proposal))).toEqual([]);
  });

  test("a correction after a player's report holds through the next versions as well", async () => {
    const { d1, desk, now, deploy } = await site();
    const other = some.at(-1)!, asked = asks(other.quiz)[0]!;
    await keepReport(d1, other.id, asked, "Noe");
    const own: Question = { ...asked, options: [{ text: { ro: "Noe", en: "Noah" }, correct: true }, { text: { ro: "Sem", en: "Shem" }, correct: false }] };
    await d1.prepare("INSERT INTO result (quiz_id, player, name, score, hits, at) VALUES (?, 'x', 'Ana', 900, 5, 1)").bind(other.id).run();
    await new Reports(d1, viewer).correct(other.id, asked, { ...own, text: { ...own.text, ro: `${own.text.ro}\0` }, options: [...own.options, { text: { ro: "", en: "" }, correct: false }] });
    await deploy();
    expect((await d1.prepare("SELECT count(*) AS n FROM result").first<{ n: number }>())!.n).toBe(1);
    expect((await now(asked.id!)).map((q) => sameQuestion(q.is!, own))).not.toContain(false);
    expect((await desk.list()).settled).toMatchObject([{ id: asked.id, decision: "written" }]);
    await desk.undo(asked.id!);
    expect((await now(asked.id!)).map((q) => sameQuestion(q.is!, asked))).not.toContain(false);
    expect((await desk.list()).settled).toEqual([]);
  });
});
