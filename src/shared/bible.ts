/** The books of the Bible in their order, as the references name them: Romanian | English. */
export const BOOKS = `Geneza|Genesis,Exodul|Exodus,Leviticul|Leviticus,Numeri|Numbers,Deuteronomul|Deuteronomy,Iosua|Joshua,Judecătorii|Judges,Rut|Ruth,1 Samuel|1 Samuel,2 Samuel|2 Samuel,1 Împărați|1 Kings,2 Împărați|2 Kings,1 Cronici|1 Chronicles,2 Cronici|2 Chronicles,Ezra|Ezra,Neemia|Nehemiah,Estera|Esther,Iov|Job,Psalmii|Psalms,Proverbele|Proverbs,Eclesiastul|Ecclesiastes,Cântarea Cântărilor|Song of Songs,Isaia|Isaiah,Ieremia|Jeremiah,Plângerile lui Ieremia|Lamentations,Ezechiel|Ezekiel,Daniel|Daniel,Osea|Hosea,Ioel|Joel,Amos|Amos,Obadia|Obadiah,Iona|Jonah,Mica|Micah,Naum|Nahum,Habacuc|Habakkuk,Țefania|Zephaniah,Hagai|Haggai,Zaharia|Zechariah,Maleahi|Malachi,Matei|Matthew,Marcu|Mark,Luca|Luke,Ioan|John,Faptele Apostolilor|Acts,Romani|Romans,1 Corinteni|1 Corinthians,2 Corinteni|2 Corinthians,Galateni|Galatians,Efeseni|Ephesians,Filipeni|Philippians,Coloseni|Colossians,1 Tesaloniceni|1 Thessalonians,2 Tesaloniceni|2 Thessalonians,1 Timotei|1 Timothy,2 Timotei|2 Timothy,Tit|Titus,Filimon|Philemon,Evrei|Hebrews,Iacov|James,1 Petru|1 Peter,2 Petru|2 Peter,1 Ioan|1 John,2 Ioan|2 John,3 Ioan|3 John,Iuda|Jude,Apocalipsa|Revelation`
  .split(",").map((pair) => pair.split("|") as [string, string]);
/** Other names people use, where the beginning of the book's own name is not enough. */
const ALSO: Record<string, string> = { "1 regi": "1 kings", "2 regi": "2 kings", regi: "kings", psalmul: "psalms", "song of solomon": "song of songs", canticles: "song of songs", plangerile: "lamentations", "acts of the apostles": "acts", revelations: "revelation", "songs of solomon": "song of songs" };

/** The short names of two letters that people write. "In" for John is left out, and "Is" counts only with its dot: both are words. */
const SHORT = "ps psalms,gn genesis,ex exodus,lv leviticus,nm numbers,dt deuteronomy,is isaiah,mt matthew,mc mark,mk mark,lc luke,lk luke,jn john,fp acts,rm romans,ap revelation,rv revelation,1 co 1 corinthians,2 co 2 corinthians,1 ts 1 thessalonians,2 ts 2 thessalonians,1 tm 1 timothy,2 tm 2 timothy,1 pt 1 peter,2 pt 2 peter,1 jn 1 john,2 jn 2 john,3 jn 3 john";
for (const [, short, name] of SHORT.matchAll(/((?:\d )?[a-z]{2}) ([^,]+)/g)) ALSO[short!] = name!;

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const NAMES = BOOKS.map(([ro, en]) => ({ ro, names: [plain(ro), plain(en)] }));

function books(typed: string): string[] {
  const name = ALSO[typed] ?? typed;
  // "Corinthians" is both letters; "John" is the Gospel, which has just that name.
  for (const same of [(n: string) => n === name, (n: string) => n.replace(/^\d /, "") === name, (n: string) => name.length > 1 && n.startsWith(name)]) {
    const found = NAMES.filter(({ names }) => names.some(same));
    if (found.length && new Set(found.map(({ ro }) => ro.replace(/^\d /, ""))).size === 1) return found.map(({ ro }) => ro);
  }
  return [];
}

/** Both names of a book: a reference may spell one of them in its own way. */
export const inBoth = (ro: string) => [...new Set(BOOKS.find((b) => b[0] === ro)!)];

export interface Passage { books: string[]; chapters?: [number, number]; verses?: [number, number] }
/** "John", "Ioan 3", "1 Samuel 16-18", "John 3:16", "John 3:16-18". Nothing when there is no such book, or it could be several. */
export function passage(typed: string): Passage | null {
  const [, nth, name, from, to, verse, until] = plain(typed).match(/^(?:([1-3]|i{1,3}) ?(?=[a-z]))?([a-z][a-z ]*?)\.?(?: (\d{1,3})(?: ?[-–] ?(\d{1,3}))?(?: ?[:.,] ?(\d{1,3})(?: ?[-–] ?(\d{1,3}))?\b.*)?)?$/) ?? [];
  if (!name) return null;
  const number = nth && /i/.test(nth) ? String(nth.length) : nth;
  const found = books(number ? `${number} ${name}` : name);
  // "Iona" and "Isaia" begin with an i of their own.
  const some = found.length || !nth || !/i/.test(nth) ? found : books(`${nth}${name}`);
  if (!some.length) return null;
  const chapter = Number(from);
  return { books: some, ...(from && { chapters: [chapter, Math.max(chapter, Math.min(Number(to ?? from), chapter + 150))] }), ...(verse && !to && { verses: [Number(verse), Math.max(Number(verse), Number(until ?? verse))] }) };
}

/** Whether one of these references has any of the verses in it: "John 3:14-17", "Daniel 6:10,16". Not all of them have to be in this chapter. */
export function covers(refs: string, { books: some, chapters, verses }: Passage): boolean {
  const starts = some.flatMap(inBoth).map((book) => `${plain(book)} ${chapters![0]}:`);
  return plain(refs).split("xqx").map((r) => r.trim()).some((r) => {
    const start = starts.find((s) => r.startsWith(s));
    return start !== undefined && r.slice(start.length).split(",").some((part) => {
      const [a, b] = part.split(/[-–]/).map((n) => parseInt(n, 10));
      return a! <= verses![1] && verses![0] <= (b || a!);
    });
  });
}

/** How many chapters each book has, in the same order. */
const CHAPTERS = "50,40,27,36,34,24,21,4,31,24,22,25,29,36,10,13,10,42,150,31,12,8,66,52,5,48,12,14,3,9,1,4,7,3,3,3,2,14,4,28,16,24,21,28,16,16,13,6,6,4,4,5,3,6,4,3,1,13,5,5,3,5,1,1,1,22".split(",").map(Number);
export const chaptersIn = (book: number) => CHAPTERS[book] ?? 0;

type At = [chapter: number, verse: number];
/** Where to open the Bible: a chapter of a book (its number in BOOKS, from 0), and the verses that are meant, from one to another, maybe in a later chapter. None: the whole chapter, or all of them up to `last`. */
export interface Place { book: number; chapter: number; last?: number; verses: [At, At][] }
/** Whether this is a place, whoever says so: there is such a chapter, and few enough verses are named. */
export function isPlace(said: unknown): said is Place {
  const { book, chapter, last, verses } = (said ?? {}) as Place, whole = (n: unknown, most: number) => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= most;
  const isAt = (at: unknown) => Array.isArray(at) && at.length === 2 && whole(at[0], chaptersIn(book)) && whole(at[1], 200);
  return Number.isInteger(book) && whole(chapter, chaptersIn(book)) && (last === undefined || whole(last, chaptersIn(book)))
    && Array.isArray(verses) && verses.length <= 20 && verses.every((v) => Array.isArray(v) && v.length === 2 && v.every(isAt));
}
export const isMeant = ({ verses }: Place, chapter: number, verse: number) => {
  const n = (at: At) => at[0] * 1000 + at[1];
  return verses.some(([from, to]) => n(from) <= n([chapter, verse]) && n([chapter, verse]) <= n(to));
};
/** "Ioan 3:16-18,20": the same place, named in either language. */
export function nameOf({ book, chapter, last, verses }: Place, lang: "ro" | "en"): string {
  const some = verses.map(([a, b]) => `${a[0] === chapter ? "" : `${a[0]}:`}${a[1]}${b[0] !== a[0] ? `-${b[0]}:${b[1]}` : b[1] !== a[1] ? `-${b[1]}` : ""}`).join(",");
  return `${BOOKS[book]![lang === "ro" ? 0 : 1]} ${chapter}${last ? `-${last}` : ""}${some && `:${some}`}`;
}

const LONG_NAMES = [...NAMES.flatMap(({ names }) => names), ...Object.keys(ALSO)].filter((name) => /[a-z] /.test(name)).sort((a, b) => b.length - a.length);
const NAMED = String.raw`(?<![\p{L}\d])(${LONG_NAMES.join("|")}|(?:(?:[1-3]|i{1,3})[ .]{1,2}|[1-3])?[a-z]{2,})\.? ?`;
const DASH = "(?: ?[-–—] ?", UNTIL = String.raw`${DASH}(\d{1,3})(?: ?: ?(\d{1,3}))?)?`;
const first = (sign: string) => String.raw`(\d{1,3})(?: ?: ?|${sign})(\d{1,3})${UNTIL}(?!\d)`, FIRST = first(String.raw`[.,](?=\d)`);
/** "John 3, 16" is a verse where nothing but verses is written; in a sentence the 16 may be of something else. */
const WITH_VERSES = new RegExp(NAMED + FIRST, "gu"), ONLY_VERSES = new RegExp(NAMED + first("[.,] ?"), "gu"), WITH_CHAPTER = new RegExp(String.raw`${NAMED}(\d{1,3})${DASH}(\d{1,3}))?(?![\d:])`, "gu");
/** After "John 3:16": ",18" is one more verse, but in ", 1 John 4:9" the number is a book's. Then "; 5:8" is another place in the same book. */
const MORE = new RegExp(String.raw` ?, ?(\d{1,3})${UNTIL}(?![\d:]| ?:| (?!si |and )\p{L})`, "uy"), THEN = new RegExp(String.raw` ?[;,] ?${FIRST}`, "uy");

/** Any beginning of a name is enough from three letters on; of two letters only the usual short ones are, or "la 10:30" would be in Lamentations. */
function bookOf(name: string, dot = true): number {
  const nth = name.match(/^([1-3])[ .]*|^(i{1,3})[ .]+/), word = name.slice(nth?.[0].length ?? 0);
  const whole = nth ? `${nth[1] ?? nth[2]!.length} ${word}` : word;
  if (word.length < 3 && !(whole in ALSO && (whole !== "is" || dot))) return -1;
  const found = books(whole);
  return found.length === 1 ? BOOKS.findIndex(([ro]) => ro === found[0]) : -1;
}

/** Every place that is named with its verses in some words. `chapters`: also those that name a chapter only, as "Psalm 23"; and what is left of the words without the places. */
export function placesIn(words: string, chapters = false): { places: Place[]; left: string } {
  const text = plain(words), places: Place[] = [];
  let left = "", done = 0;
  const add = (book: number, chapter: number, from: number, until?: string, then?: string): boolean => {
    const last = then ? Number(until) : chapter, to = Number(then ?? until ?? from);
    if (!chapter || !from || chapter > chaptersIn(book) || last > chaptersIn(book)) return false;
    const span: [At, At] = [[chapter, from], last > chapter || (last === chapter && to > from) ? [last, to] : [chapter, from]];
    const same = places.find((p) => p.book === book && p.chapter === chapter && p.verses.length > 0);
    if (same) same.verses.push(span);
    else places.push({ book, chapter, verses: [span] });
    return true;
  };
  for (const pattern of chapters ? [ONLY_VERSES, WITH_CHAPTER] : [WITH_VERSES]) {
    // A place with verses says more than the chapter it is in: where there is one, the chapters are not looked for.
    if (places.length) break;
    pattern.lastIndex = 0;
    for (let m; (m = pattern.exec(text)); ) {
      const [all, name, first, second, until, then] = m, book = bookOf(name!, text[m.index + name!.length] === ".");
      const chapter = Number(first), from = m.index;
      let end = from + all.length, ok = false;
      if (book >= 0 && pattern !== WITH_CHAPTER) {
        ok = add(book, chapter, Number(second), until, then);
        for (let more, here = chapter; ok; end = more.index + more[0].length) {
          MORE.lastIndex = THEN.lastIndex = end;
          if ((more = MORE.exec(text))) add(book, then && here === chapter ? Number(until) : here, Number(more[1]), more[2], more[3]);
          else if ((more = THEN.exec(text)) && add(book, Number(more[1]), Number(more[2]), more[3], more[4])) here = Number(more[1]);
          else break;
        }
      } else if (book >= 0 && chaptersIn(book) === 1 && (chapter > 1 || second)) ok = add(book, 1, chapter, second); // "Jude 5" is a verse: the book has one chapter
      else if (book >= 0 && chapter && chapter <= chaptersIn(book)) ok = Boolean(places.push({ book, chapter, ...(Number(second) > chapter && Number(second) <= chaptersIn(book) && { last: Number(second) }), verses: [] }));
      if (!ok) { pattern.lastIndex = from + name!.length; continue; } // the number may begin the name of the next book: "in 1 John"
      left += text.slice(done, from);
      pattern.lastIndex = done = end;
    }
  }
  return { places, left: left + text.slice(done) };
}

/** The places of a question's verse, as its maker wrote it. */
export const placesOf = (reference: string) => placesIn(reference, true).places;
const QUOTED = /^[„“"«‘'].{12,}[”“"»’'][\s.,;!?…()–—-]*$/su;
/**
 * The places of an explanation that is a Bible verse. It names its verses; or it is a quote, whose place is the chapter named after it, or else the question's own verse.
 * A chapter alone counts also where nothing else is said, or in brackets: "Daniel 3" in the middle of somebody's own words may be three of something.
 */
export function placesInWhy(explanation: string, reference: string): Place[] {
  const named = placesIn(explanation).places;
  if (named.length) return named;
  const { places, left } = placesIn(explanation, true);
  if (places.length && (!/[\p{L}\d]/u.test(left) || /\(\s*\)/.test(left) || QUOTED.test(left.trim()))) return places;
  return QUOTED.test(explanation.trim()) ? placesOf(reference) : [];
}
