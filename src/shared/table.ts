import { FORMAT, LIMITS, USUAL_POINTS, whole } from "./limits";
import type { Question, Quiz, Slide } from "./quiz";
import { type Lang, type Text, filled } from "./text";
import { type Typed, numberIn } from "./typed";

/** A quiz as a table, for Excel and CSV: a few lines about the quiz, then the columns' names, then one slide on each row. */

/** What a reader gives for a cell that is worked out: it is never run, nor taken. */
export const FORMULA = "\u0000=";
/** `n` is the row's number as a spreadsheet shows it. */
export interface Row { n: number; cells: string[] }
/** `out`: the row was left out. Else it came in, and there is something to look at. */
export interface Note { row: number; why: "formula" | "options" | "long" | "seconds" | "points" | "show" | "correct" | "which" | "cut" | "auto" | "leaderboard" | "icons" | "link"; what: string; out: boolean }
/** `rows`: the row that each slide came from. `more`: slides past the most a quiz can have. */
export interface Found { quiz: Quiz; rows: number[]; notes: Note[]; empty: number; more: number }

type Two = readonly [ro: string, en: string];
type Name = "text" | "option" | "correct" | "seconds" | "points" | "reference" | "explanation" | "show" | "type" | "body";
interface Column { field: Name; name: Two; about: Two; worded?: boolean; also: Two }

/** `also`: other names that are understood, plain (see `plain`) and with | between them. */
export const COLUMNS: Column[] = [
  { field: "text", worded: true, name: ["Întrebare", "Question"], about: [`Textul întrebării, cel mult ${LIMITS.question} de caractere.`, `The question, ${LIMITS.question} characters at most.`], also: ["intrebarea|intrebari|text intrebare", "questions|question text"] },
  { field: "option", worded: true, name: ["Varianta", "Option"], about: ["Două, trei sau patru variante de răspuns, fiecare în coloana ei. Dacă jucătorii scriu ei răspunsul: doar răspunsul corect sau, la un text, formele lui acceptate.", "Two, three or four answers to choose from, each in its own column. Where players type the answer: only the right one or, for a text, the ways to write it."], also: ["variante|varianta de raspuns|optiunea|optiune|raspuns|raspunsul", "answer|choice"] },
  { field: "correct", name: ["Răspuns corect", "Right answer"], about: ["Numărul sau litera variantei corecte, de exemplu 2 sau B. Dacă sunt mai multe: 1, 3 sau A, C.", "The number or letter of the right option, for example 2 or B. When there are more: 1, 3 or A, C."], also: ["raspunsul corect|raspunsuri corecte|raspunsurile corecte|varianta corecta|corect", "right answers|correct answer|correct answers|correct|right"] },
  { field: "seconds", name: ["Secunde", "Seconds"], about: ["5–240 de secunde. Dacă lași gol, contează numărul de cuvinte din întrebare și variante.", "5 to 240 seconds. If left blank, time depends on the word count of the question and options."], also: ["timp|timp de raspuns|timpul", "time|time limit|time to answer"] },
  { field: "points", name: ["Puncte", "Points"], about: [`Punctajul maxim pentru un răspuns corect, de la 0 la ${LIMITS.points}. Dacă nu scrii nimic: ${USUAL_POINTS}.`, `The most a right answer earns, from 0 to ${LIMITS.points}. If you write nothing: ${USUAL_POINTS}.`], also: ["punctaj", "score"] },
  { field: "reference", worded: true, name: ["Verset", "Bible verse"], about: ["Apare după răspuns. E opțional.", "Shown after the answer. It may stay empty."], also: ["versetul|referinta|referinta biblica", "verse|reference|bible reference"] },
  { field: "explanation", worded: true, name: ["Explicație", "Explanation"], about: [`Explică în cel mult ${LIMITS.explanation} de caractere de ce e corect răspunsul. Explicația e opțională și apare după răspuns.`, `Why the answer is right, ${LIMITS.explanation} characters at most. Read after the answer. It may stay empty.`], also: ["explicatia|explicatii|explicatia raspunsului", "explanations|answer explanation"] },
  { field: "show", name: ["Arată întrebarea", "Show the question"], about: ["nu: apar doar variantele, iar tu citești întrebarea cu voce tare. Dacă nu scrii nimic: da.", "no: only the options appear, and you read the question aloud. If you write nothing: yes."], also: ["arata intrebarea pe ecran|se vede intrebarea", "show question|show the question on the screen"] },
  { field: "type", name: ["Tip", "Type"], about: ["Dacă nu scrii nimic: o întrebare cu variante. număr sau scris: jucătorii scriu ei răspunsul, un număr sau un text. text: un slide fără variante, cu titlul în coloana Întrebare.", "If you write nothing: a question with options. number or typed: players type the answer themselves, a number or a text. text: a slide with no options, its title in the Question column."], also: ["tipul|felul", "kind|slide type"] },
  { field: "body", worded: true, name: ["Detalii", "Details"], about: ["Textul de sub titlu, doar la slide-urile cu text.", "Only for a slide of the type text: the words under its title."], also: ["textul de sub titlu|continut", "body|content"] },
];
const TITLE: Two = ["Titlu", "Title"];
const DESCRIPTION: Two = ["Descriere", "Description"];
const AUTO: Two = ["Jocul merge singur", "The game moves on by itself"];
const EVERY: Two = ["Clasament la câte întrebări", "Leaderboard after how many questions"]; // 0: only at the end
const ICONS: Two = ["Iconițe pe variante", "Icons on the options"];
const AUTO_ONCE: Two = ["jocul merge singur", "the game moves by itself"]; // in files made before
const SOURCE: Two = ["Sursa", "Source"];
const YES: Two = ["da", "yes"];
const NO: Two = ["nu", "no"];
/** The type of a question whose answer players write, and other names for it that are understood. */
const TYPES: Record<Typed, Two> = { number: ["număr", "number"], text: ["scris", "typed"] };
const TYPES_ALSO: Record<Typed, string[]> = { number: ["numar", "number", "numeric", "un numar", "numere", "a number", "slider"], text: ["scris", "typed", "raspuns scris", "text scris", "de scris", "typed answer", "type answer", "written", "open"] };
const OTHER: Record<Lang, Two> = { ro: ["română", "Romanian"], en: ["engleză", "English"] };

const LANGS = ["ro", "en"] as const;
const nth = (lang: Lang) => (lang === "ro" ? 0 : 1);
/** Small letters without their marks, and nothing but words. */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const empty = (): Text => ({ ro: "", en: "" });

/** The languages that the quiz has words in, the person's own first. */
function spoken(quiz: Quiz, lang: Lang): Lang[] {
  const texts = [quiz.title, quiz.description, ...quiz.slides.flatMap((s) => (s.type === "video" ? [s.text] : s.type === "info" ? [s.text, s.body] : [s.text, s.reference, ...(s.explanation ? [s.explanation] : []), ...(s.typed === "number" ? [] /* the same in each */ : s.options.map((o) => o.text))]))];
  const used = [lang, lang === "ro" ? "en" as const : "ro" as const].filter((l) => texts.some((t) => t[l]));
  return used.length ? used : [lang];
}

/** `head`: at which of the rows the columns' names stand. */
export function toTable(quiz: Quiz, lang: Lang): { rows: (string | number)[][]; head: number } {
  const me = nth(lang);
  const langs = spoken(quiz, lang);
  const named = (name: string, l: Lang) => (l === lang ? name : `${name} (${OTHER[l][me]})`);
  // A table has one line for the source: the quiz's own, or else that of the questions that were taken from somewhere.
  const source = quiz.source ?? quiz.slides.flatMap((s) => (s.type === "question" && s.source) || [])[0];
  const rows: (string | number)[][] = [
    ...langs.map((l) => [named(TITLE[me], l), quiz.title[l]]),
    ...langs.filter((l) => quiz.description[l]).map((l) => [named(DESCRIPTION[me], l), quiz.description[l]]),
    [AUTO[me], (quiz.autoAdvance ? YES : NO)[me]],
    ...(quiz.leaderboardEvery === undefined ? [] : [[EVERY[me], quiz.leaderboardEvery]]),
    ...(quiz.icons ? [[ICONS[me], YES[me]]] : []),
    ...(source ? [[SOURCE[me], source.name, source.url]] : []),
    [],
  ];
  const columns = COLUMNS.flatMap((c) => (c.field === "option" ? [1, 2, 3, 4] : [0]).flatMap((n) => (c.worded ? langs : [lang]).map((l) => ({ field: c.field, n, l, name: named(n ? `${c.name[me]} ${n}` : c.name[me], l) }))));
  const cell = (s: Exclude<Slide, { type: "video" }>, { field, n, l }: (typeof columns)[number]): string | number => {
    if (field === "text") return s.text[l];
    if (s.type === "info") return field === "body" ? s.body[l] : field === "type" ? "text" : "";
    switch (field) {
      case "option": return s.options[n - 1]?.text[l] ?? "";
      case "type": return s.typed ? TYPES[s.typed][me] : "";
      case "correct": {
        if (s.typed) return ""; // all that stand there are
        // By number; by letter where an option itself says a number. Never what an option says, so that nobody takes one for the other.
        const words = s.options.flatMap((o) => LANGS.map((l) => plain(o.text[l])));
        const ways = ["1234", "ABCD"].map((names) => s.options.flatMap((o, i) => (o.correct ? [names[i]!] : [])));
        if (words.some((w) => /^[1-9]( [1-9])*$/.test(w))) ways.reverse();
        return (ways.find((way) => ![...way, way.join(" ")].some((said) => words.includes(said.toLowerCase()))) ?? ways[0]!).join(", ");
      }
      case "seconds": return s.seconds ?? "";
      case "points": return s.points;
      case "reference": return s.reference[l];
      case "explanation": return s.explanation?.[l] ?? "";
      case "show": return (s.showText ? YES : NO)[me];
      default: return "";
    }
  };
  const head = rows.length;
  return { rows: [...rows, columns.map((c) => c.name), ...quiz.slides.flatMap((s) => (s.type === "video" ? [] : [columns.map((c) => cell(s, c))]))], head };
}

interface Place { field: Name; n: number; lang: Lang | null; at: number; name: string }

const named = (said: string, names: Two, also?: Two): Lang | null => LANGS.find((l) => plain(names[nth(l)]) === said || also?.[nth(l)].split("|").includes(said)) ?? null;
const inBrackets = (cell: string): Lang | null => {
  const said = plain(/\(([^)]*)\)/.exec(cell)?.[1] ?? "");
  return LANGS.find((l) => said && (l === said || OTHER[l].some((name) => plain(name) === said))) ?? null;
};
/** Also as other quiz makers write it: "Answer 1 - max 75 characters", "Time limit (sec)". */
function placeOf(cell: string, at: number): Place | null {
  if (cell.length > 100) return null; // no column has such a name
  const said = plain(cell.replace(/\(.*/s, "").split(/\s[-–—]\s/)[0]!);
  const [, word, letter] = /^(.*?)(?: ([1-9]|[a-f]))?$/.exec(said)!;
  const n = !letter ? 0 : letter < "a" ? Number(letter) : letter.charCodeAt(0) - 96;
  for (const { field, name, also, worded } of COLUMNS) {
    const own = named(field === "option" ? word! : said, name, also);
    if (own && (field === "option") === n > 0) return { field, n, at, name: cell.trim(), lang: worded ? inBrackets(cell) || own : null };
  }
  return null;
}

/** The first table with the columns' names in it, or null. */
export function fromTables(tables: Row[][]): Found | null {
  for (const table of tables) {
    for (const [i, { cells }] of table.slice(0, 30).entries()) {
      const places = cells.slice(0, 60).flatMap((cell, at) => placeOf(cell, at) ?? []);
      if (places.some((p) => p.field === "text") && places.some((p) => p.field === "option")) return read(table.slice(0, i), table.slice(i + 1), places);
    }
  }
  return null;
}

/** How well these rows were cut: the most column names found in one of them. */
export const wellCut = (table: Row[]) => Math.max(0, ...table.slice(0, 30).map(({ cells }) => cells.slice(0, 60).filter((cell, at) => placeOf(cell, at)).length));

const yes = (said: string): boolean | null => (["da", "yes", "y", "true", "adevarat", "1", "x"].includes(said) ? true : ["nu", "no", "n", "false", "fals", "0"].includes(said) ? false : null);

function read(above: Row[], below: Row[], places: Place[]): Found {
  const quiz: Quiz = { format: FORMAT, title: empty(), description: empty(), autoAdvance: true, slides: [] };
  const found: Found = { quiz, rows: [], notes: [], empty: 0, more: 0 };
  const short = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);
  const clean = (cell: string | undefined) => (cell === undefined || cell === FORMULA ? "" : cell.trim());
  for (const { n: row, cells } of above) {
    const name = clean(cells[0]).slice(0, 100);
    const value = clean(cells[1]);
    const said = plain(name.replace(/\(.*/s, ""));
    const about = (names: Two, also?: Two) => { const own = named(said, names, also); return own && (inBrackets(name) || own); };
    const note = (why: Note["why"], what: string) => void found.notes.push({ row, why, what: short(what), out: false });
    const upTo = (max: number) => {
      if (value.length > max) note("cut", name);
      return value.slice(0, max).trim();
    };
    const [title, description] = [about(TITLE), about(DESCRIPTION)];
    if (title) quiz.title[title] = upTo(LIMITS.title);
    else if (description) quiz.description[description] = upTo(LIMITS.question);
    else if (about(AUTO, AUTO_ONCE)) {
      const on = yes(plain(value));
      if (value && on === null) note("auto", value);
      quiz.autoAdvance = on ?? true;
    } else if (about(EVERY)) {
      const every = whole(value);
      if (every !== null && every <= LIMITS.slides) quiz.leaderboardEvery = every;
      else if (value) note("leaderboard", value);
    } else if (about(ICONS)) {
      const on = yes(plain(value));
      if (value && on === null) note("icons", value);
      if (on) quiz.icons = true;
    } else if (about(SOURCE)) {
      const link = clean(cells[2]);
      const good = /^https?:\/\/\S+$/.test(link) && URL.canParse(link);
      if (link && !good) note("link", link);
      if (value || good) quiz.source = { name: upTo(120), url: good ? link : "" };
    }
  }

  let blank = 0;
  for (const { n: row, cells } of below) {
    if (!places.some((p) => cells[p.at]?.trim())) {
      blank++;
      continue;
    }
    found.empty += blank; // those after the last slide are not worth a word
    blank = 0;
    if (quiz.slides.length === LIMITS.slides) {
      found.more++;
      continue;
    }
    const notes: Note[] = [];
    const slide = slideOf(cells, places, notes, (why, what, out = true) => void notes.push({ row, why, what: short(what), out }));
    const reason = notes.find((x) => x.out); // one is enough to say why a row stays out
    found.notes.push(...(reason ? [reason] : notes));
    if (reason || !slide) continue;
    quiz.slides.push(slide);
    found.rows.push(row);
  }
  return found;
}

type Say = (why: Note["why"], what: string, out?: boolean) => void;
function slideOf(cells: string[], places: Place[], notes: Note[], note: Say): Slide | null {
  const formula = places.find((p) => cells[p.at] === FORMULA);
  if (formula) note("formula", formula.name);
  const get = (field: Name, n = 0) => {
    const cell = places.find((p) => p.field === field && p.n === n);
    return cell ? (cells[cell.at] ?? "").replace(FORMULA, "").trim().slice(0, 1000) : "";
  };
  const words = (field: Name, max: number, n = 0): Text => {
    const text = empty();
    for (const p of places.filter((p) => p.field === field && p.n === n)) {
      const value = (cells[p.at] ?? "").replace(FORMULA, "").trim();
      if (value.length > max) note("long", p.name);
      if (value) text[p.lang!] = field === "body" ? value : value.replace(/\s+/g, " ");
    }
    return text;
  };

  const text = words("text", LIMITS.question);
  const options: Question["options"] = [];
  for (let n = 1; n <= 9; n++) {
    const option = words("option", LIMITS.option, n);
    if (n > LIMITS.options && filled(option)) note("options", "");
    else if (n <= LIMITS.options) options.push({ text: option, correct: false });
  }
  const body = words("body", LIMITS.body);
  if (notes.length) return null; // it stays out: its answers, however long, are not worth reading
  const correct = get("correct");
  const type = plain(get("type"));
  const none = !options.some((o) => filled(o.text)) && !correct;
  const typed = (["number", "text"] as const).find((kind) => TYPES_ALSO[kind].includes(type));
  if (none && (["text", "info", "slide"].includes(type) || filled(body))) return { type: "info", text, body };

  while (options.length > 2 && !filled(options.at(-1)!.text)) options.pop();
  if (typed) {
    // Its answer may stand among the options, or where the right one is said. "2" is then the number, and not the second of them.
    let right = options.map((o) => o.text).filter(filled);
    const said = correct.slice(0, LIMITS.option), lang = places.find((p) => p.field === "text")!.lang!;
    if (!right.length || (typed === "number" && right.length > 1 && numberIn(said) !== null)) right = said ? [typed === "number" ? { ro: said, en: said } : { ...empty(), [lang]: said }] : [empty()];
    options.splice(0, options.length, ...right.map((text) => ({ text: typed === "number" ? { ro: text.ro || text.en, en: text.en || text.ro } : text, correct: filled(text) })));
  } else for (const i of rightOnes(correct, options, note)) options[i]!.correct = true;
  const number = <T extends number | undefined>(field: "seconds" | "points", usual: T, from: number, to: number): number | T => {
    const cell = get(field);
    if (!cell) return usual;
    const value = whole(field === "seconds" ? cell.replace(/\s*s[a-z]*\.?$/i, "") : cell);
    if (value !== null && value >= from && value <= to) return value;
    note(field, cell);
    return usual;
  };
  const explanation = words("explanation", LIMITS.explanation);
  const time = number("seconds", undefined, 5, 240), seconds = time !== undefined && { seconds: time };
  const shown = plain(get("show"));
  if (shown && yes(shown) === null) note("show", get("show"));
  return {
    type: "question", text, options, ...(typed && { typed }), reference: words("reference", LIMITS.title), ...(filled(explanation) && { explanation }), showText: yes(shown) ?? true,
    ...seconds, points: number("points", USUAL_POINTS, 0, LIMITS.points),
  };
}

/** Which options the cell says are right: by number (2 or 1, 3), by letter (b), or by an option's own words. */
function rightOnes(cell: string, options: Question["options"], note: Say): number[] {
  if (!cell) return [];
  const words = options.map((o) => LANGS.map((l) => plain(o.text[l])).filter(Boolean));
  const byWords = (s: string) => words.findIndex((said) => said.includes(plain(s)));
  const byPlace = (s: string) => {
    const at = /^[1-9]$/.test(s) ? Number(s) - 1 : /^[a-f]$/i.test(s) ? s.toLowerCase().charCodeAt(0) - 97 : -1;
    return words[at]?.length ? at : -1;
  };
  const one = (s: string): number => {
    const [at, same] = [byPlace(s), byWords(s)];
    if (at < 0) return same;
    if (same >= 0 && same !== at) note("which", s, false); // "3" may be the third option, or the one that says 3
    return at;
  };
  // A list of places, before the words: "1, 3" is the first and the third, also where an option says 1:3. A spreadsheet may have made it 1.3.
  if (/^[1-9a-f](\s*[.,;/|+&]\s*[1-9a-f])+$/i.test(cell)) {
    const places = cell.split(/[^1-9a-f]+/i).map(byPlace);
    if (!places.includes(-1)) {
      if (byWords(cell) >= 0) note("which", cell, false);
      return places;
    }
  }
  const all = one(cell);
  const right = all >= 0 ? [all] : cell.split(/[,;/|+&]|\s(?:și|si|and)\s/i).map((s) => s.trim()).filter(Boolean).map(one);
  if (!right.length || right.includes(-1)) {
    note("correct", cell, false);
    return [];
  }
  return right;
}
