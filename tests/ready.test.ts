import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { quizProblems } from "../src/shared/check";
import { type Ready, asked, collection, compose } from "../scripts/ready/compose";
import { sql } from "../scripts/ready/load";
import { lookAlikes } from "../scripts/ready/same";

const all = await collection();
const made = compose(all);
const translated = all.filter((q) => q.en);

describe("the questions of Resurse Creștine", () => {
  test("each is there once: what looks like a copy was read, and is another question", async () => {
    expect(new Set(all.map((q) => q.id)).size).toBe(all.length);
    const asked = all.flatMap((q) => q.from);
    expect(new Set(asked).size).toBe(asked.length);
    const read = new Set((await Bun.file("content/resurse-crestine/different.txt").text()).trim().split("\n"));
    expect(lookAlikes(translated).filter((pair) => !read.has(pair))).toEqual([]);
  });

  test("none of the 19,557 read is missing: each is a question here, a copy of one, or left out with the reason", async () => {
    const left = (await Bun.file("content/resurse-crestine/left-out.tsv").text()).trim().split("\n").map((l) => l.split("\t"));
    expect(left.every(([from, question, why]) => from && question && why)).toBe(true);
    const dates = [...all.flatMap((q) => q.from), ...left.flatMap(([from]) => from!.split(" "))];
    expect(dates.length).toBe(19557);
    expect(new Set(dates).size).toBe(19557);
  });

  test.each([1, 0])("a copy with other small words, letters or order is found, with %i of its options right", (right) => {
    const q = translated.find((x) => x.right.length === right && x.ro.q.split(" ").length > 6)!;
    const copy: Ready = { ...q, id: "rc-copy", ro: { ...q.ro, q: `Care ${q.ro.q.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase()}` } };
    expect(lookAlikes([...translated, copy])).toContain([q.id, "rc-copy"].sort().join(" "));
    if (!right) return;
    const other: Ready = { ...copy, ro: { ...copy.ro, o: copy.ro.o.map((o) => `${o} altul`) }, en: { ...copy.en!, o: copy.en!.o.map((o) => `${o} other`) } };
    expect(lookAlikes([...translated, other]).join()).not.toContain("rc-copy");
  });

  test("a copy in quite other Romanian words, and its number in letters, is found by its English", () => {
    const q = translated.find((x) => x.right.length === 1 && /^\d+$/.test(x.en!.o[x.right[0]!]!))!;
    const copy: Ready = { ...q, id: "rc-copy", ro: { q: "Spuneți numărul despre care e vorba aici", o: q.ro.o.map((_, k) => `cifra ${"abc"[k]}`) } };
    expect(lookAlikes([...translated, copy])).toContain([q.id, "rc-copy"].sort().join(" "));
  });

  test("their options and right ones are whole in both languages", () => {
    for (const q of translated) {
      expect(q.en!.o.length).toBe(q.ro.o.length);
      expect([...q.ro.o, ...q.en!.o, q.ro.q, q.en!.q].every((s) => s.trim())).toBe(true);
      expect(q.right.every((k) => k < q.ro.o.length)).toBe(true);
    }
  });
});

describe("the quizzes made from them", () => {
  test("every question in both languages is in one, never twice in the same, and none in one language only", () => {
    const used = new Set(made.flatMap((m) => m.questions));
    expect(translated.filter((q) => !used.has(q.id)).map((q) => q.id)).toEqual([]);
    expect(used.size).toBe(translated.length);
    for (const m of made) expect(new Set(m.questions).size).toBe(m.questions.length);
  });

  test("each can be played, is of a good length, and names its source and licence", () => {
    expect(new Set(made.map((m) => m.id)).size).toBe(made.length);
    expect(new Set(made.map((m) => m.quiz.title.ro)).size).toBe(made.length);
    for (const { id, quiz } of made) {
      expect([id, quizProblems(quiz)]).toEqual([id, []]);
      expect([id, quiz.slides.length >= 5 && quiz.slides.length <= 24]).toEqual([id, true]);
      expect(quiz.source).toMatchObject({ url: expect.stringContaining("resursecrestine.ro"), license: { name: "CC BY-NC-SA 3.0" } });
      expect(quiz.keywords!.length).toBeGreaterThan(0);
      for (const words of [quiz.title, quiz.description, ...quiz.keywords!]) expect([id, Boolean(words.ro && words.en)]).toEqual([id, true]);
    }
  });

  test("no two have more than half of their questions in common", () => {
    const close: string[] = [];
    const sets = made.map((m) => new Set(m.questions));
    const where = new Map<string, number[]>();
    made.forEach((m, i) => { for (const q of m.questions) (where.get(q) ?? where.set(q, []).get(q)!).push(i); });
    made.forEach((m, i) => {
      const shared = new Map<number, number>();
      for (const q of m.questions) for (const j of where.get(q)!) if (j < i) shared.set(j, (shared.get(j) ?? 0) + 1);
      for (const [j, n] of shared) if (n > Math.min(sets[i]!.size, sets[j]!.size) / 2) close.push(`${m.id} ~ ${made[j]!.id}: ${n}`);
    });
    expect(close).toEqual([]);
  });

  test("a question is the same one in every quiz that has it, and its right answer is theirs", () => {
    const seen = new Map<string, string>();
    const theirs = new Map(all.map((q) => [q.id, q]));
    for (const { quiz } of made) for (const s of quiz.slides) {
      if (s.type !== "question") throw new Error("only questions");
      const whole = JSON.stringify(s);
      expect(seen.get(s.id!) ?? whole).toBe(whole);
      seen.set(s.id!, whole);
      const q = theirs.get(s.id!)!;
      const right = s.options.filter((o) => o.correct).map((o) => o.text.ro);
      if (q.right.length && q.right.length < q.ro.o.length) expect(right).toEqual(q.right.map((k) => q.ro.o[k]!));
      else expect(right).toEqual([q.right.length ? "Toate trei" : "Niciunul dintre acestea"]);
      // theirs says "none" already: ours next to it would be a second one
      const none = s.options.filter((o) => /^(niciun(ul|a)|nici un(ul|a)|nici ?un răspuns.*)$|^(niciunul|nici unul) din/i.test(o.text.ro!));
      expect(none.length, s.id).toBeLessThan(2);
    }
  });
});

test("a question about a chapter says of which book, unless it does already or asks for it", () => {
  const ask = (ro: string, o: string[]) => asked({ id: "rc-1", from: [], ro: { q: ro, o }, en: { q: "What?", o }, right: [0], refs: [{ ro: "1 Samuel 6:4", en: "1 Samuel 6:4" }], kind: "", people: [], events: [], topics: [] } as never).ro;
  expect(ask("Ce se întâmplă în capitolul 6?", ["a", "b"])).toBe("1 Samuel: Ce se întâmplă în capitolul 6?");
  expect(ask("În ce capitol pleacă?", ["6", "7"])).toBe("1 Samuel: În ce capitol pleacă?");
  expect(ask("Ce se întâmplă în 1 Samuel, capitolul 6?", ["a", "b"])).toBe("Ce se întâmplă în 1 Samuel, capitolul 6?");
  expect(ask("În ce capitol pleacă?", ["1 Samuel 6", "Rut 1"])).toBe("În ce capitol pleacă?");
  expect(ask("Cine pleacă?", ["a", "b"])).toBe("Cine pleacă?");
});

test("the database gets them once, keeps what the owner changed, and drops those that are no longer made", async () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  for (const file of ["0002_quizzes", "0005_results", "0007_search", "0013_plays"]) db.run(await Bun.file(`migrations/${file}.sql`).text());
  const [first, second, third] = made;
  const load = (some: typeof made) => db.exec(sql(some, true));
  const rows = () => db.query("SELECT id, version, updated_at FROM quiz ORDER BY position").all();
  const asLongAgo = () => db.run("UPDATE quiz SET updated_at = 1");
  load([first!, second!]);
  asLongAgo();
  load([first!, second!]);
  expect(rows()).toEqual([{ id: first!.id, version: 1, updated_at: 1 }, { id: second!.id, version: 1, updated_at: 1 }]);
  db.query("UPDATE quiz SET data = json_set(data, '$.title.ro', 'Al meu'), version = 2 WHERE id = ?").run(first!.id);
  load([{ ...first!, quiz: { ...first!.quiz, title: { ro: "Altul", en: "Other" } } }, third!]);
  expect(rows()).toEqual([{ id: first!.id, version: 2, updated_at: 1 }, { id: third!.id, version: 1, updated_at: expect.any(Number) }]);
  expect(db.query("SELECT data ->> '$.title.ro' AS title FROM quiz WHERE id = ?").get(first!.id)).toEqual({ title: "Al meu" });
  expect(db.query("SELECT count(*) AS n FROM quiz_search").get()).toEqual({ n: 2 });
  asLongAgo();
  load([{ ...third!, quiz: { ...third!.quiz, title: { ro: "Nou", en: "New" } } }]);
  expect(rows()).toEqual([{ id: first!.id, version: 2, updated_at: 1 }, { id: third!.id, version: 1, updated_at: expect.any(Number) }]);
  expect(db.query("SELECT updated_at > 1 AS later, data ->> '$.title.ro' AS title FROM quiz WHERE id = ?").get(third!.id)).toEqual({ later: 1, title: "Nou" });
  // with many more than one statement can name, each that is gone goes, and only those
  const many = Array.from({ length: 1201 }, (_, n) => ({ ...first!, id: `rc-many-${n}` }));
  load(many);
  const kept = many.filter((_, n) => n % 2);
  load(kept);
  expect((db.query("SELECT id FROM quiz WHERE id LIKE 'rc-many-%'").all() as { id: string }[]).map((r) => r.id).sort()).toEqual(kept.map((m) => m.id).sort());
  expect(db.query("SELECT count(*) AS n FROM ready_part").get()).toEqual({ n: 0 });
  expect(Math.max(...sql(kept).split("\n").map((line) => Buffer.byteLength(line)))).toBeLessThan(100_000);
});

test("a ready quiz that comes back with other questions starts its leaderboard again, one with another title does not", async () => {
  const db = new Database(":memory:");
  db.run("CREATE TABLE user (id TEXT PRIMARY KEY)");
  for (const file of ["0002_quizzes", "0005_results", "0007_search", "0013_plays"]) db.run(await Bun.file(`migrations/${file}.sql`).text());
  const [first, second, third] = made;
  db.exec(sql([first!, second!, third!], true));
  db.query("UPDATE quiz SET version = 2 WHERE id = ?").run(third!.id); // the owner's own now: it stays, and so do its results
  for (const { id } of [first!, second!, third!]) db.query("INSERT INTO result VALUES (?, 'someone', 'Miriam27', 900, 1, 1)").run(id);
  const other = (m: typeof first) => ({ ...m!, quiz: { ...m!.quiz, slides: m!.quiz.slides.slice(1) } });
  db.exec(sql([{ ...first!, quiz: { ...first!.quiz, title: { ro: "Nou", en: "New" } } }, other(second), other(third)], true));
  expect((db.query("SELECT quiz_id AS id FROM result").all() as { id: string }[]).map((r) => r.id).sort()).toEqual([first!.id, third!.id].sort());
});
