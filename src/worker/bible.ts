/** The books of the Bible in their order, as the references name them: Romanian | English. */
export const BOOKS = `Geneza|Genesis,Exodul|Exodus,Leviticul|Leviticus,Numeri|Numbers,Deuteronomul|Deuteronomy,Iosua|Joshua,Judecătorii|Judges,Rut|Ruth,1 Samuel|1 Samuel,2 Samuel|2 Samuel,1 Împărați|1 Kings,2 Împărați|2 Kings,1 Cronici|1 Chronicles,2 Cronici|2 Chronicles,Ezra|Ezra,Neemia|Nehemiah,Estera|Esther,Iov|Job,Psalmii|Psalms,Proverbele|Proverbs,Eclesiastul|Ecclesiastes,Cântarea Cântărilor|Song of Songs,Isaia|Isaiah,Ieremia|Jeremiah,Plângerile lui Ieremia|Lamentations,Ezechiel|Ezekiel,Daniel|Daniel,Osea|Hosea,Ioel|Joel,Amos|Amos,Obadia|Obadiah,Iona|Jonah,Mica|Micah,Naum|Nahum,Habacuc|Habakkuk,Țefania|Zephaniah,Hagai|Haggai,Zaharia|Zechariah,Maleahi|Malachi,Matei|Matthew,Marcu|Mark,Luca|Luke,Ioan|John,Faptele Apostolilor|Acts,Romani|Romans,1 Corinteni|1 Corinthians,2 Corinteni|2 Corinthians,Galateni|Galatians,Efeseni|Ephesians,Filipeni|Philippians,Coloseni|Colossians,1 Tesaloniceni|1 Thessalonians,2 Tesaloniceni|2 Thessalonians,1 Timotei|1 Timothy,2 Timotei|2 Timothy,Tit|Titus,Filimon|Philemon,Evrei|Hebrews,Iacov|James,1 Petru|1 Peter,2 Petru|2 Peter,1 Ioan|1 John,2 Ioan|2 John,3 Ioan|3 John,Iuda|Jude,Apocalipsa|Revelation`
  .split(",").map((pair) => pair.split("|") as [string, string]);
/** Other names people use, where the beginning of the book's own name is not enough. */
const ALSO: Record<string, string> = { "1 regi": "1 kings", "2 regi": "2 kings", regi: "kings", psalmul: "psalms", "song of solomon": "song of songs", canticles: "song of songs", plangerile: "lamentations", "acts of the apostles": "acts", revelations: "revelation" };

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
