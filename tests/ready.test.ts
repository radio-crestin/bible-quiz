import { Glob } from "bun";
import { describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { quizProblems } from "../src/shared/check";
import { type Made, type Ready, asked, collection, compose } from "../scripts/quizzes/compose";
import { composeEbiblia, ebiblia, pack, second as packed } from "../scripts/quizzes/ebiblia";
import { everyReady } from "../scripts/quizzes/load";
import { hasEbiblia, putReady } from "../src/worker/shelf";
import { table } from "./database";
import { lookAlikes } from "../scripts/quizzes/same";

setDefaultTimeout(30_000); // each test has a PostgreSQL database of its own, and the machine may be busy

const all = await collection();
const made = compose(all);
const translated = all.filter((q) => q.en);
/** The second source: only what the first doesn't have. None where the setting with them is not there, as in the public code. */
const second = packed().questions;
const both = [...all, ...second];
const lines = async (file: string) => (await Bun.file(`content/${file}`).text()).trim().split("\n").map((l) => l.split("\t"));

describe("the questions of Resurse Creștine", () => {
  test("and of ebiblia.pro are the only ones the site offers, each with their name and their options: three, or two where the third was only a dash", async () => {
    const from = { "Resurse Creștine": new Set(all.map((q) => q.id)), "ebiblia.pro": new Set(second.map((q) => q.id)) };
    for (const { id, quiz } of await everyReady()) {
      const name = id.startsWith("rc-") ? "Resurse Creștine" : "ebiblia.pro", theirs = from[name];
      expect([id, quiz.source?.name]).toEqual([id, name]);
      expect([id, quiz.slides.filter((s) => s.type !== "question" || !theirs.has(s.id!))]).toEqual([id, []]);
    }
    expect(both.filter((q) => !q.from.some((at) => q.id === `rc-${at}` || q.id === `eb-${at}`) || !(q.ro.o.length === 3 || (q.ro.o.length === 2 && q.right.length === 1))).map((q) => q.id)).toEqual([]);
  });

  test("are written with the right letters and signs, in both languages", () => {
    // What a machine can see; the words themselves were read one by one.
    const wrong: [string, RegExp][] = [
      ["old letters, straight quotes, or signs of another alphabet", /[şţŞŢ"'`àáãèìòùǎĭ]/], ["two spaces, or one at an edge", /\s\s|^\s|\s$/], ["a space before a sign, or none after it", /\s[,.;:?!”»]|[\p{L}][,;?!][\p{L}]/u],
      ["dots instead of …", /\.\./], ["a gap that is not six underscores", /(?<!_)(_{1,5}|_{7,})(?!_)/], ["a small letter at the start", /^\p{Ll}/u],
    ];
    const said = both.flatMap((q) => [q.ro, q.en!].flatMap((w) => [w.q, ...w.o].map((s) => [q.id, s] as const)));
    for (const [why, sign] of wrong) expect([why, said.filter(([, s]) => sign.test(s))]).toEqual([why, []]);
    expect(both.flatMap((q) => [...q.ro.o, ...q.en!.o].filter((o) => o.endsWith(".")).map((o) => [q.id, o]))).toEqual([]);
    expect(both.filter((q) => q.ro.q.split("______").length !== q.en!.q.split("______").length).map((q) => q.id)).toEqual([]);
    const romanian = both.flatMap((q) => [q.ro.q, ...q.ro.o].map((s) => [q.id, s] as const));
    expect(romanian.filter(([, s]) => /\bcap\. ?\d|\b(V\.T|N\.T|Prov)\.|\b\d{1,3} \d{3}\b|(?<![\d.,])\d{4}/.test(s))).toEqual([]); // capitolul, Vechiul Testament; 10.000
    expect(both.flatMap((q) => [...q.ro.o, ...q.en!.o].filter((o) => !/[\p{L}\d]/u.test(o)).map((o) => [q.id, o]))).toEqual([]); // an option says something
    for (const [open, close] of ["„”", "«»", "“”"].map((s) => [...s] as [string, string])) expect(both.filter((q) => [q[open === "“" ? "en" : "ro"]!].some((w) => [w.q, ...w.o].some((s) => s.split(open).length !== s.split(close).length))).map((q) => [open, q.id])).toEqual([]);
  });

  test("each is there once: what looks like a copy was read, and is another question", async () => {
    expect(new Set(both.map((q) => q.id)).size).toBe(both.length);
    for (const some of [all, second]) expect(new Set(some.flatMap((q) => q.from)).size).toBe(some.flatMap((q) => q.from).length);
    const read = new Set((await lines("resurse-crestine/different.txt")).flat()); // none of ebiblia.pro's looks like another one
    expect(lookAlikes(both).filter((pair) => !read.has(pair))).toEqual([]);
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
    for (const q of both) {
      expect(q.en!.o.length).toBe(q.ro.o.length);
      expect([...q.ro.o, ...q.en!.o, q.ro.q, q.en!.q].every((s) => s.trim())).toBe(true);
      expect(q.right.every((k) => k < q.ro.o.length)).toBe(true);
    }
  });
});

describe("the setting with the quizzes of ebiblia.pro", () => {
  const made = (id: string) => ({ ...all.find((q) => q.en && q.right.length === 1)!, id });
  const two = { questions: [made("eb-1"), made("eb-2")], plans: [{ id: "eb-made-up", theme: "topics" as const, title: { ro: "Unu", en: "One" }, about: { ro: "a", en: "a" }, description: { ro: "b", en: "b" }, keywords: [{ ro: "c", en: "c" }], questions: ["eb-1", "eb-2"] }] };

  test("holds them whole, and without it there are none; one that is cut off counts as none", () => {
    expect(packed(pack(two))).toEqual(two);
    expect(composeEbiblia(packed(pack(two))).map((m) => [m.id, m.quiz.slides.length, m.quiz.source?.name])).toEqual([["eb-made-up", 2, "ebiblia.pro"]]);
    expect(packed("")).toEqual({ questions: [], plans: [] });
    const say = spyOn(console, "warn").mockImplementation(() => {});
    expect(packed(pack(two).slice(0, 80))).toEqual({ questions: [], plans: [] });
    expect(say.mock.calls).toEqual([[expect.stringContaining("EBIBLIA_QUIZZES can't be read")]]);
    say.mockRestore();
  });

  test("when it is forgotten, a new version leaves the quizzes that are online, and their leaderboards", async () => {
    const { db, d1, quizzes } = await table();
    const first = compose(all).slice(0, 2), theirs = composeEbiblia(two), online = async () => (await quizzes.list()).map((q) => q.id).sort();
    await putReady(d1, first);
    expect(await hasEbiblia(d1)).toBe(false);
    await putReady(d1, [...first, ...theirs]);
    await db.query("INSERT INTO result (quiz_id, player, name, score, hits, at) VALUES ('eb-made-up', 'p', 'n', 1, 1, 1)").run();
    await putReady(d1, first.slice(0, 1));
    expect(await online()).toEqual(["eb-made-up", first[0]!.id].sort());
    expect(await hasEbiblia(d1)).toBe(true); // so the page goes on naming them
    expect((await db.query("SELECT 1 FROM result WHERE quiz_id = 'eb-made-up'").all()).length).toBe(1);
    await putReady(d1, [first[0]!, { ...theirs[0]!, id: "eb-another" }]); // it is there again, with another quiz
    expect(await online()).toEqual(["eb-another", first[0]!.id].sort());
  });
});

describe.skipIf(!second.length)("the quizzes with the questions of ebiblia.pro", () => {
  test("have each question once in all, are of a good length, name their source with a link, and share no name with another", async () => {
    const [theirs, title] = [await ebiblia(), new Set(made.flatMap((m) => [m.quiz.title.ro, m.quiz.title.en]))];
    expect(theirs.flatMap((m) => m.questions).sort()).toEqual(second.map((q) => q.id).sort());
    for (const { id, quiz } of theirs) {
      expect([id, quizProblems(quiz)]).toEqual([id, []]);
      expect([id, /^eb-[a-z][a-z-]*[a-z]$/.test(id), quiz.slides.length >= 8 && quiz.slides.length <= 20]).toEqual([id, true, true]);
      expect([id, quiz.source]).toEqual([id, { name: "ebiblia.pro", url: "https://ebiblia.pro/#quiz" }]);
      expect([id, quiz.keywords!.length >= 3, Boolean(quiz.theme && quiz.about)]).toEqual([id, true, true]);
      for (const words of [quiz.title, quiz.description, quiz.about!, ...quiz.keywords!]) expect([id, Boolean(words.ro && words.en)]).toEqual([id, true]);
      for (const words of [quiz.title.ro!, quiz.title.en!]) { expect([words, title.has(words)]).toEqual([words, false]); if (quiz.title.ro !== quiz.title.en || words === quiz.title.ro) title.add(words); }
    }
  });

  test("are found by the words that the site's other quizzes and filters use", async () => {
    const { d1, quizzes } = await table();
    await putReady(d1, await ebiblia());
    for (const [typed, id] of [["profeți isaia ezechiel osea", "eb-wise-words-and-visions"], ["împărații", "eb-solomon-to-exile-and-back"], ["samariteanul milostiv", "eb-words-and-parables-of-jesus"], ["Nașterea Domnului", "eb-from-the-manger-to-the-trial"], ["kings", "eb-solomon-to-exile-and-back"]])
      expect([typed, (await quizzes.search(typed!))[0]?.id]).toEqual([typed!, id]);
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
      expect([id, quiz.slides.length >= 8 && quiz.slides.length <= 24]).toEqual([id, true]);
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

describe("Nașterea Domnului Isus", () => {
  const old = (quiz: unknown) => JSON.stringify(quiz).replaceAll("Nașterea Domnului Isus", "Crăciun");

  test("is what the site says, never the other name for it", async () => {
    const ready = await everyReady();
    expect(JSON.stringify(ready)).toContain("Nașterea Domnului Isus");
    const said = [...ready.map((r) => JSON.stringify(r)), ...(await Promise.all([...new Glob("src/{client,shared}/**/*.{ts,tsx}").scanSync()].map((f) => Bun.file(f).text())))];
    expect(said.filter((s) => /cr[aă]ciun/i.test(s.normalize("NFC")))).toEqual([]);
  });

  test("comes to the quizzes already online too: their links and leaderboards stay, and so does what people wrote", async () => {
    const { db, d1, quizzes } = await table();
    const ready = (await everyReady()).filter((r) => ["rc-events-nativity-1", "rc-events-nativity-2", "rc-events-nativity-3", "rc-events-nativity-4"].includes(r.id));
    expect(ready.length).toBe(4);
    await putReady(d1, ready.map((r) => ({ ...r, quiz: JSON.parse(old(r.quiz)) })));
    const changed = ready.at(-1)!.id; // by the site's owner: the next version leaves it as it is, but for this name
    await db.query("UPDATE quiz SET data = replace(data, '(4)', '(al meu)'), version = 2 WHERE id = ?").run(changed);
    const { id: mine } = await quizzes.create({ title: { ro: "De Crăciun" }, keywords: [{ ro: "Crăciun", en: "Christmas" }], slides: [] });
    const written = async (id: string) => (await db.query("SELECT data FROM quiz WHERE id = ?").get(id)).data as string;
    const before = await written(mine);
    for (const { id } of ready) await db.query("INSERT INTO result (quiz_id, player, name, score, hits, at) VALUES (?, 'p', 'n', 1, 1, 1)").run(id);

    await db.run(await Bun.file("migrations/0005_birth_of_the_lord.sql").text());
    expect(await putReady(d1, ready)).toBe(true);

    for (const { id, quiz } of ready.slice(0, -1)) expect(JSON.parse(await written(id))).toEqual(JSON.parse(JSON.stringify(quiz)));
    expect(await written(changed)).toContain("(al meu)");
    for (const { id } of ready) expect([id, (await written(id)).includes("Crăciun")]).toEqual([id, false]);
    expect(await written(mine)).toBe(before);
    expect(await db.query("SELECT count(*) AS n FROM result").get()).toEqual({ n: 4 });
    for (const typed of ["Crăciun", "craciu", "Crăciunul", "nasterea domnului isus"]) expect([typed, (await quizzes.search(typed)).map((q) => q.id)]).toEqual([typed, expect.arrayContaining(["rc-events-nativity-1", changed])]);
  });
});

describe("the database", () => {
  const ready = (some: typeof made) => some.map(({ id, quiz }) => ({ id, quiz }));
  const titled = (m: Made, ro: string): Made => ({ ...m, quiz: { ...m.quiz, title: { ro, en: ro } } });

  test("gets them once, keeps what the owner changed, and drops those that are no longer made", async () => {
    const { db, d1 } = await table();
    const [first, second, third] = made as [Made, Made, Made];
    const load = (some: typeof made) => putReady(d1, ready(some));
    const rows = () => db.query("SELECT id, version, updated_at FROM quiz ORDER BY position").all();
    const asLongAgo = () => db.run("UPDATE quiz SET updated_at = 1");
    await load([first, second]);
    await asLongAgo();
    await db.run("DELETE FROM site"); // as if it did not know that it has them
    await load([first, second]);
    expect(await rows()).toEqual([{ id: first.id, version: 1, updated_at: 1 }, { id: second.id, version: 1, updated_at: 1 }]);
    await db.query("UPDATE quiz SET data = ?, version = 2 WHERE id = ?").run(JSON.stringify(titled(first, "Al meu").quiz), first.id);
    await load([titled(first, "Altul"), third]);
    expect(await rows()).toEqual([{ id: first.id, version: 2, updated_at: 1 }, { id: third.id, version: 1, updated_at: expect.any(Number) }]);
    expect(await db.query("SELECT data::json #>> '{title,ro}' AS title FROM quiz WHERE id = ?").get(first.id)).toEqual({ title: "Al meu" });
    expect(await db.query("SELECT count(*) AS n FROM quiz_search").get()).toEqual({ n: 2 });
    await asLongAgo();
    await load([titled(third, "Nou")]);
    expect(await rows()).toEqual([{ id: first.id, version: 2, updated_at: 1 }, { id: third.id, version: 1, updated_at: expect.any(Number) }]);
    expect(await db.query("SELECT updated_at > 1 AS later, data::json #>> '{title,ro}' AS title FROM quiz WHERE id = ?").get(third.id)).toEqual({ later: true, title: "Nou" });
    // More than go in at once: each that is gone goes, and only those.
    const many = Array.from({ length: 450 }, (_, n) => ({ ...first, id: `rc-many-${n}` }));
    await load(many);
    const kept = many.filter((_, n) => n % 2);
    await load(kept);
    expect((await db.query("SELECT id FROM quiz WHERE id LIKE 'rc-many-%'").all()).map((r) => r.id).sort()).toEqual(kept.map((m) => m.id).sort());
  });

  test("starts the leaderboard of one that comes back with other questions again, and not that of one with another title", async () => {
    const { db, d1 } = await table();
    const [first, second, third] = made as [Made, Made, Made];
    await putReady(d1, ready([first, second, third]));
    await db.query("UPDATE quiz SET version = 2 WHERE id = ?").run(third.id); // the owner's own now: it stays, and so do its results
    for (const { id } of [first, second, third]) {
      await db.query("INSERT INTO result VALUES (?, 'someone', 'Miriam27', 900, 1, 1)").run(id);
      await db.query("INSERT INTO play VALUES (?, 4, 3, 1500)").run(id);
    }
    const other = (m: Made) => ({ ...m, quiz: { ...m.quiz, slides: m.quiz.slides.slice(1) } });
    await putReady(d1, ready([titled(first, "Nou"), other(second), other(third)]));
    expect((await db.query("SELECT quiz_id AS id FROM result").all()).map((r) => r.id).sort()).toEqual([first.id, third.id].sort());
    expect(await db.query("SELECT games, ended, score FROM play WHERE quiz_id = ?").get(second.id)).toEqual({ games: 4, ended: 0, score: 0 });
    expect(await db.query("SELECT games, ended, score FROM play WHERE quiz_id = ?").get(first.id)).toEqual({ games: 4, ended: 3, score: 1500 });
  });

  test("keeps the leaderboard of one whose words were only corrected or whose questions only changed places, and starts it again where another option is right now", async () => {
    const { db, d1 } = await table();
    const [first, second, third] = made as [Made, Made, Made];
    await putReady(d1, ready([first, second, third]));
    for (const { id } of [first, second, third]) {
      await db.query("INSERT INTO result VALUES (?, 'someone', 'Miriam27', 900, 1, 1)").run(id);
      await db.query("INSERT INTO play VALUES (?, 4, 3, 1500)").run(id);
    }
    const change = (m: Made, to: (s: Extract<Made["quiz"]["slides"][number], { type: "question" }>) => object): Made => ({ ...m, quiz: { ...m.quiz, slides: m.quiz.slides.map((s, i) => (i || s.type !== "question" ? s : { ...s, ...to(s) })) } as Made["quiz"] });
    const words = change(first, (s) => ({ text: { ro: "Altă literă?", en: "Another letter?" }, options: s.options.map((o) => ({ ...o, text: { ro: `${o.text.ro}!`, en: `${o.text.en}!` } })) }));
    const right = change(second, (s) => ({ options: s.options.map((o) => ({ ...o, correct: !o.correct })) }));
    const order = { ...third, quiz: { ...third.quiz, slides: third.quiz.slides.toReversed() } };
    expect(await putReady(d1, ready([words, right, order]))).toBe(true);
    expect((await db.query("SELECT data::json #>> '{slides,0,text,ro}' AS ro FROM quiz WHERE id = ?").get(first.id))).toEqual({ ro: "Altă literă?" });
    expect((await db.query("SELECT quiz_id AS id FROM result ORDER BY quiz_id").all()).map((r) => r.id)).toEqual([first.id, third.id].sort());
    expect((await db.query("SELECT quiz_id AS id FROM play WHERE ended = 3 ORDER BY quiz_id").all()).map((r) => r.id)).toEqual([first.id, third.id].sort());
  });

  test("has all of them, each question once in the search, in the order of the list", async () => {
    const { db, d1, quizzes } = await table();
    const all = await everyReady();
    await putReady(d1, all);
    const n = async (sql: string) => (await db.query(sql).get()).n;
    expect(await n("SELECT count(*) AS n FROM quiz")).toBe(all.length);
    expect(await n("SELECT count(*) AS n FROM question_search")).toBe(new Set(all.flatMap(({ id, quiz }) => quiz.slides.flatMap((s, i) => (s.type === "question" ? [s.id ?? `${id}-${i + 1}`] : [])))).size);
    expect((await quizzes.shelf()).map((q) => q.id)).toEqual(all.map((r) => r.id));
    // The words of each are in its row, but for the few too long for any row: from anywhere else, a search takes twenty times as long.
    const outside = "FROM quiz_search WHERE pg_column_toast_chunk_id(words) IS NOT NULL";
    expect(await n(`SELECT count(*) AS n ${outside} AND pg_column_size(words) < 8000`)).toBe(0);
    expect(await n(`SELECT count(*) AS n ${outside}`)).toBeLessThan(5);
    expect(await n("SELECT count(*) AS n FROM quiz WHERE questions <> (SELECT count(*) FROM asked(id, data))")).toBe(0);
  }, 120_000);
});
