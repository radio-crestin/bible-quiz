import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { type Format, Unread, fileOf, readFile, toCsv, toXlsx, zip } from "../src/client/sheets";
import { isEmpty, quizProblems } from "../src/shared/check";
import { LIMITS } from "../src/shared/limits";
import { type Quiz, quizSchema } from "../src/shared/quiz";
import { sample } from "../src/shared/sample";
import { COLUMNS } from "../src/shared/table";

const FORMATS = ["xlsx", "csv", "json"] as const satisfies Format[];
const named = (data: BlobPart, name = "noe-si-corabia.csv") => Object.assign(new Blob([data]), { name });
const read = async (data: BlobPart, name?: string) => {
  const { quiz, found, lost } = await readFile(named(data, name));
  return { quiz: quiz as Quiz, notes: found?.notes.map((n) => `${n.row} ${n.why}${n.out ? " out" : ""}`), rows: found?.rows, empty: found?.empty, more: found?.more, lost };
};
const refused = (data: BlobPart, name?: string) => readFile(named(data, name)).then(() => "taken", (e) => (e instanceof Unread ? e.why : String(e)));
const rightOnes = (quiz: Quiz) => quiz.slides.map((s) => (s.type === "question" ? s.options.flatMap((o, i) => (o.correct ? [i + 1] : [])).join() : "text"));

describe("a quiz as a file", () => {
  test("the samples come back unchanged, ready to be played, and show every kind of slide and setting", async () => {
    for (const lang of ["ro", "en"] as const) {
      const quiz = sample(lang);
      expect(quizSchema.parse(quiz)).toEqual(quiz);
      expect(quizProblems(quiz)).toEqual([]);
      for (const format of FORMATS) expect((await readFile(named(fileOf(quiz, format, lang)))).quiz).toEqual(quiz);
      const questions = quiz.slides.filter((s) => s.type === "question");
      expect(questions.length).toBeLessThan(quiz.slides.length);
      expect(questions.some((q) => !q.showText) && questions.some((q) => q.options.filter((o) => o.correct).length > 1)).toBe(true);
      expect(new Set(questions.map((q) => q.points)).size).toBeGreaterThan(2);
      expect(new Set(questions.filter((q) => !q.typed).map((q) => q.options.length)).size).toBe(3);
      expect(questions.flatMap((q) => q.typed ?? [])).toEqual(["number", "text"]);
      expect(toCsv(quiz, lang)).not.toContain(lang === "ro" ? "engleză" : "Romanian"); // in one language, also where the answer is a number
      expect(questions.filter((q) => q.explanation)).toHaveLength(1);
    }
  });

  test("any quiz comes back the same from Excel and CSV, in one language or two", async () => {
    let seed = 7;
    const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const WORDS = ["Ștefan", "țară", "în", "=1+1", "@tag", "-5", "+7", "'=x", "a;b", "a,b", 'spune: "da"', "<b>&amp;</b>", "3:16", "1.000", "Avel", "da", "2"];
    const words = (n: number) => Array.from({ length: 1 + roll(n) }, () => WORDS[roll(WORDS.length)]!).join(" ");
    for (let i = 0; i < 150; i++) {
      const both = roll(2) === 1;
      const lang = roll(2) ? "ro" : "en";
      const text = (n = 3) => ({ ro: both || lang === "ro" ? words(n) : "", en: both || lang === "en" ? words(n) : "" });
      const quiz: Quiz = {
        format: "bible-quiz/1", title: text(), description: roll(2) ? text() : { ro: "", en: "" }, autoAdvance: roll(2) === 1,
        ...(roll(2) && { icons: true }),
        ...(roll(2) && { leaderboardEvery: roll(101) }),
        ...(roll(2) && { source: { name: words(2), url: roll(2) ? "https://example.org/a" : "" } }),
        slides: Array.from({ length: 1 + roll(5) }, () => roll(4) === 0
          ? { type: "info" as const, text: text(), body: { ro: text().ro && `${words(3)}\n${words(3)}`, en: text().en && words(3) } }
          : { type: "question" as const, text: text(), showText: roll(2) === 1, seconds: 5 + roll(236), points: roll(5001), reference: roll(2) ? text(2) : { ro: "", en: "" }, ...(roll(2) && { explanation: text(9) }), options: Array.from({ length: 2 + roll(3) }, () => ({ text: text(2), correct: roll(3) === 0 })) }),
      };
      for (const format of ["xlsx", "csv"] as const) {
        const { quiz: back, notes } = await read(fileOf(quiz, format, roll(2) ? "ro" : "en"));
        expect(notes).toEqual([]);
        expect(back).toEqual(quiz);
      }
    }
  });

  test("what would run in a spreadsheet is written as text", () => {
    const quiz = sample("en");
    quiz.title.en = '=HYPERLINK("https://example.org")';
    quiz.slides[0]!.text.en = "@SUM(1)";
    for (const cell of toCsv(quiz, "en").split(/[\r\n,]+/)) expect(cell).not.toMatch(/^"?[=@]/);
    expect(new TextDecoder().decode(toXlsx(quiz, "en"))).not.toMatch(/<f[ >]/);
  });
});

describe("a table that a person wrote", () => {
  const HEAD = "Întrebare;Varianta 1;Varianta 2;Varianta 3;Varianta 4;Varianta 5;Răspuns corect;Secunde;Puncte;Arată întrebarea\n";

  test("says what is wrong by the row's own number, and takes the rest", async () => {
    const { quiz, notes, rows, empty } = await read(`${HEAD}Q2;a;b;;;;2;20;1.000;da\n\n;;;\nQ5;a;b;;;;;;;\nQ6;a;b;c;d;e;1;;;\nQ7;a;b;;;;1;3;;\nQ8;a;b;;;;1;;5001;\nQ9;=1+1;b;;;;1;;;\nQ10;a;b;;;;Ana;;;\nQ11;a;b;;;;1;;;poate\nQ12;${"a".repeat(LIMITS.option + 1)};b;;;;1;;;\n;;;\n`);
    expect(notes).toEqual(["6 options out", "7 seconds out", "8 points out", "9 formula out", "10 correct", "11 show out", "12 long out"]);
    expect(rows).toEqual([2, 5, 10]);
    expect(empty).toBe(2);
    expect(quiz.title.ro).toBe("Noe si corabia"); // from the file's name
    expect(quizProblems(quiz)).toEqual([{ slide: 1, problem: "correct" }, { slide: 2, problem: "correct" }]);
  });

  test("the right answer may be a number, a letter or the option's own words", async () => {
    const { quiz, notes } = await read(`${HEAD}Q;a;b;c;;;2;;;\nQ;a;b;c;;;1, 3;;;\nQ;a;b;c;;;1.3;;;\nQ;a;b;c;;;B;;;\nQ;Moise;Noe și fiii;;;;noe și fiii;;;\nQ;Petru;Ana;Andrei;;;Petru și Andrei;;;\nQ;5;7;12;40;;12;;;\nQ;3;7;12;40;;3;;;\n`);
    expect(rightOnes(quiz)).toEqual(["2", "1,3", "1,3", "2", "2", "1,3", "3", "3"]);
    expect(notes).toEqual(["9 which"]); // 3: the third option, or the one that says 3?
    // A list of places stays one, also where an option reads the same.
    const verse = await read(`${HEAD}Q;Geneza;1:3;Exodul;;;1, 3;;;\nQ;1,5;2,5;3,5;;;1,5;;;\n`);
    expect([rightOnes(verse.quiz), verse.notes]).toEqual([["1,3", "1"], ["2 which"]]);
    const slide = { ...sample("ro").slides.find((s) => s.type === "question")!, options: ["Geneza", "1:3", "Exodul"].map((ro, i) => ({ text: { ro, en: "" }, correct: i !== 1 })) };
    for (const format of ["xlsx", "csv"] as const) expect(await read(fileOf({ ...sample("ro"), slides: [slide] }, format, "ro"))).toMatchObject({ notes: [], quiz: { slides: [{ options: slide.options }] } });
  });

  test("what is said above the table is taken, or it says why not", async () => {
    const about = (title: string, auto: string, source: string) => read(`Titlu;${title}\nJocul merge singur;${auto}\nSursa;${source}\n\n${HEAD}Q;a;b;;;;1;;;\n`);
    for (const [said, icons, notes] of [["da", true, []], ["nu", undefined, []], ["", undefined, []], ["poate", undefined, ["1 icons"]]] as const) {
      const found = await read(`Iconițe pe variante;${said}\n\n${HEAD}Q;a;b;;;;1;;;\n`);
      expect([found.quiz.icons, found.notes]).toEqual([icons, [...notes]]);
    }
    for (const [said, every, notes] of [["5", 5, []], ["0", 0, []], ["", undefined, []], ["101", undefined, ["1 leaderboard"]], ["des", undefined, ["1 leaderboard"]]] as const) for (const name of ["Clasament la câte întrebări", "Leaderboard after how many questions"]) {
      const found = await read(`${name};${said}\n\n${HEAD}Q;a;b;;;;1;;;\n`);
      expect([found.quiz.leaderboardEvery, found.notes]).toEqual([every, [...notes]]);
    }
    expect(await about("Noe", "nu", ";https://example.org/a")).toMatchObject({ notes: [], quiz: { title: { ro: "Noe" }, autoAdvance: false, source: { name: "", url: "https://example.org/a" } } });
    for (const name of ["The game moves on by itself", "The game moves by itself"]) expect((await read(`${name};no\n\n${HEAD}Q;a;b;;;;1;;;\n`)).quiz.autoAdvance).toBe(false);
    const { quiz, notes } = await about("a".repeat(200), "poate", "Cartea;www.example.org");
    expect(notes).toEqual(["1 cut", "2 auto", "3 link"]);
    expect(quiz).toMatchObject({ autoAdvance: true, source: { name: "Cartea", url: "" } });
    expect(quizSchema.safeParse(quiz).success).toBe(true);
  });

  test("columns are known in both languages, in any order, and by the names that Kahoot gives them", async () => {
    const mixed = await read("Right answer,Option 2,Question,Option 2 (Romanian),Option 1,Question (Romanian)\n2,Noah,Who?,Noe,Lot,Cine?\n");
    expect(mixed.quiz.slides[0]).toMatchObject({ text: { ro: "Cine?", en: "Who?" }, options: [{ text: { ro: "", en: "Lot" }, correct: false }, { text: { ro: "Noe", en: "Noah" }, correct: true }], points: 1000, showText: true });
    const kahoot = await read('Quiz template\n\nQuestion - max 120 characters,Answer 1 - max 75 characters,Answer 2 - max 75 characters,"Time limit (sec) – 5, 10, 20, 30, 60, 90, 120, or 240 secs",Correct answer(s) - choose at least one\nWho?,A,B,30,"1,2"\n');
    expect(kahoot.quiz.slides).toMatchObject([{ seconds: 30, options: [{ correct: true }, { correct: true }] }]);
    for (const { name, field } of COLUMNS) expect(name.every((n) => !/quiz/i.test(n)) && field.length > 0).toBe(true);
  });

  test("Excel's own CSV is read whole: with semicolons or commas, in UTF-8, UTF-16 or the older Romanian letters", async () => {
    const rows = "Întrebare;Varianta 1;Varianta 2;Răspuns corect\r\nȘi țara, pământ în?;Ț;ă;1\r\n";
    for (const text of [rows, `\ufeff${rows}`, "Întrebare,Varianta 1,Varianta 2,Răspuns corect\n\"Și țara, pământ în?\",Ț,ă,1"]) expect((await read(text)).quiz.slides[0]!.text.ro).toBe("Și țara, pământ în?");
    const wide = new Uint8Array(new Uint16Array([0xfeff, ...rows.replaceAll(";", "\t")].map((c) => (typeof c === "string" ? c.charCodeAt(0) : c))).buffer);
    expect((await read(wide)).quiz.slides[0]!.text.ro).toBe("Și țara, pământ în?");
    const old = Uint8Array.from("Intrebare;Varianta 1;Varianta 2;Raspuns corect\n\xaai \xfeara, p\xe3m\xe2nt \xeen?;a;b;1\n", (c) => c.charCodeAt(0));
    expect(await read(old)).toMatchObject({ quiz: { slides: [{ text: { ro: "Și țara, pământ în?" } }] }, lost: false });
    expect((await read(Uint8Array.from("Intrebare;Varianta 1;Varianta 2\nCite?te ast\xe3zi;a;b\n", (c) => c.charCodeAt(0)))).lost).toBe(true);
    for (const source of ["https://www.youtube.com/watch?v=abc", "www.exemplu.ro/film?id=5"]) {
      expect((await read(`Sursa;Un film;${source}\n${rows}`)).lost).toBe(false); // the "?" of an address
      expect((await read(`Sursa;Un film;${source}\n${rows}Cite?te;a;b;1\n`)).lost).toBe(true);
    }
  });

  test("Excel's and OpenDocument's cells: shared words, numbers, prefixes, gaps and repeats", async () => {
    const c = (r: string, s: string) => `<x:c r="${r}" t="inlineStr"><x:is><x:t>${s}</x:t></x:is></x:c>`;
    const xlsx = zip({
      "xl/workbook.xml": "<workbook/>", "xl/sharedStrings.xml": '<sst><si><r><t>Ie</t></r><r><t xml:space="preserve">rihon </t></r><rPh><t>no</t></rPh></si></sst>',
      "xl/worksheets/sheet1.xml": `<x:worksheet xmlns:x="m"><x:sheetData><x:row r="2">${c("A2", "Question")}${c("B2", "Option 1")}${c("C2", "Option 2")}${c("D2", "Right answer")}</x:row><x:row r="5">${c("A5", "R &amp; B &#x219;&#355; &lt;b&gt;")}<x:c r="B5"><x:v>3.0</x:v></x:c><x:c r="C5" t="s"><x:v>0</x:v></x:c><x:c r="D5"><x:v>2</x:v></x:c></x:row><x:row r="6">${c("A6", "F")}<x:c r="B6"><x:f>1+1</x:f><x:v>2</x:v></x:c>${c("C6", "x")}</x:row></x:sheetData></x:worksheet>`,
    });
    expect(await read(xlsx, "a.xlsx")).toMatchObject({ rows: [5], empty: 2, notes: ["6 formula out"], quiz: { slides: [{ text: { en: "R & B șț <b>" }, options: [{ text: { en: "3" }, correct: false }, { text: { en: "Ierihon" }, correct: true }] }] } });
    const cell = (s: string) => `<table:table-cell office:value-type="string"><text:p>${s}</text:p></table:table-cell>`;
    const ods = zip({ "content.xml": `<office:document-content><table:table><table:table-row>${["Question", "Option 1", "Option 2", "Right answer"].map(cell).join("")}</table:table-row><table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="1024"/></table:table-row><table:table-row>${cell("Who<text:s text:c=\"1\"/>built?")}<table:table-cell office:value-type="float" office:value="12"><text:p>12,0</text:p></table:table-cell>${cell("Noah")}<table:table-cell office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="1048570"><table:table-cell table:number-columns-repeated="1024"/></table:table-row></table:table></office:document-content>` });
    expect(await read(ods, "a.ods")).toMatchObject({ rows: [4], empty: 2, notes: [], quiz: { slides: [{ text: { en: "Who built?" }, options: [{ text: { en: "12" } }, { text: { en: "Noah" }, correct: true }] }] } });
  });

  test("a quiz has a hundred slides at most: the rest are counted", async () => {
    const { quiz, more } = await read(HEAD + Array.from({ length: 130 }, (_, i) => `Q${i};a;b;;;;1;;;`).join("\n"));
    expect([quiz.slides.length, more]).toEqual([100, 30]);
  });
});

test("a file that cannot be taken says why, at once, whatever is in it", async () => {
  const start = performance.now();
  expect(await refused(new Uint8Array(2_000_001))).toBe("large");
  expect(await refused(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))).toBe("old");
  expect(await refused(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]))).toBe("kind");
  expect(await refused(zip({ "a.txt": "x" }))).toBe("kind");
  expect(await refused(toXlsx(sample("ro"), "ro").slice(0, 5000))).toBe("damaged");
  expect(await refused('{"title": ')).toBe("json");
  for (const words of ["", "Bună ziua!\n", "a;b;c\n1;2;3\n"]) expect(await refused(words)).toBe("header");
  // A small zip that unpacks to 100 MB, and one that says it is small when it isn't.
  const SHEET = "xl/worksheets/sheet1.xml";
  for (const lie of [false, true]) {
    const packed = deflateRawSync(Buffer.alloc(100_000_000, 32));
    const bomb = Buffer.from(zip({ "xl/workbook.xml": "", [SHEET]: packed.toString("latin1").replace(/[^\0]/g, "x").slice(0, packed.length) }));
    // The same zip, with the packed bytes in the sheet's place.
    const data = bomb.indexOf(SHEET) + SHEET.length;
    packed.copy(bomb, data);
    bomb.writeUInt16LE(8, data - SHEET.length - 22);
    const list = bomb.lastIndexOf(SHEET) - 46;
    bomb.writeUInt16LE(8, list + 10);
    bomb.writeUInt32LE(lie ? 100 : 100_000_000, list + 24);
    expect(await refused(bomb)).toBe("unpacks");
  }
  for (const evil of ["<a ".repeat(300_000), '<a b="'.repeat(150_000), "<si><t>".repeat(130_000)]) expect(await refused(zip({ "xl/workbook.xml": "", "xl/sharedStrings.xml": evil, [SHEET]: evil }))).toBe("header");
  expect(await refused('"'.repeat(1_900_001))).toBe("header");
  // One long text, shown by thousands of cells.
  const long = "a ".repeat(40_000);
  const row = (n: number) => `<row r="${n}">${'<c t="s"><v>0</v></c>'.repeat(40)}</row>`;
  expect(await refused(zip({ "xl/workbook.xml": "", "xl/sharedStrings.xml": `<sst><si><t>${long}</t></si></sst>`, [SHEET]: Array.from({ length: 2000 }, (_, i) => row(i + 1)).join("") }))).toBe("unpacks");
  expect(await refused(zip({ "content.xml": `<table:table><table:table-row table:number-rows-repeated="2000"><table:table-cell table:number-columns-repeated="200"><text:p>${long}</text:p></table:table-cell></table:table-row></table:table>` }))).toBe("unpacks");
  expect(performance.now() - start).toBeLessThan(10_000);
});

test("only a quiz in which nothing is written yet takes a file without a warning", () => {
  const none = { ro: "", en: "" }, some = { ro: "", en: "x" };
  const question = { type: "question" as const, id: "a", text: none, showText: true, points: 1000, reference: none, options: [0, 1, 2, 3].map(() => ({ text: none, correct: false })) };
  const fresh = quizSchema.parse({ format: "bible-quiz/1", title: none, slides: [question] });
  expect(isEmpty(fresh)).toBe(true);
  expect(isEmpty({ ...fresh, slides: [] })).toBe(true);
  const [first] = fresh.slides as Extract<Quiz["slides"][number], { type: "question" }>[];
  const written: Quiz[] = [
    { ...fresh, title: some }, { ...fresh, description: some }, { ...fresh, source: { name: "x", url: "" } },
    ...[{ text: some }, { reference: some }, { explanation: some }, { options: [{ text: some, correct: false }] }, { options: [{ text: none, correct: true }] }].map((part) => ({ ...fresh, slides: [first!, { ...first!, ...part }] })),
    { ...fresh, slides: [first!, { type: "info", text: none, body: some }] },
  ];
  for (const quiz of written) expect({ quiz, empty: isEmpty(quiz) }).toEqual({ quiz, empty: false });
});
