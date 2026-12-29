import type { Quiz } from "../shared/quiz";
import { COLUMNS, FORMULA, type Found, type Row, fromTables, toTable, wellCut } from "../shared/table";
import type { Lang } from "../shared/text";

/** Reads and writes quiz files, in the browser alone: the site only ever gets the quiz that was found in them. */

export type Format = "xlsx" | "csv" | "json";
export type Trouble = "large" | "unpacks" | "old" | "kind" | "header" | "json" | "browser" | "damaged";
export class Unread extends Error {
  constructor(readonly why: Trouble) {
    super(why);
  }
}

const MAX_FILE = 2_000_000;
const MAX_UNPACKED = 12_000_000; // of all that is read from one file: a small zip can hold gigabytes
const ROWS = 2000;
/** Counts the letters of all the cells: a small file can show one long text in thousands of them. */
const meter = (left = MAX_UNPACKED) => (cells: string[], times = 1) => {
  for (const cell of cells) left -= cell.length * times;
  if (left < 0) throw new Unread("unpacks");
};
const CELLS = 200;

/** `lost`: letters that were already gone from the file, as Excel's plain CSV loses ș and ț. */
export type Read = { quiz: unknown; found?: Found; lost?: boolean };

export async function readFile(file: Blob & { name?: string }): Promise<Read> {
  if (file.size > MAX_FILE) throw new Unread("large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Unread("old"); // Excel's older kind, and any with a password
  if (starts(0x50, 0x4b)) return whatIsIn(await zipped(bytes), file.name);
  if (bytes.subarray(0, 1000).some((b, i) => b === 0 && !(starts(0xff, 0xfe) || starts(0xfe, 0xff)) && i >= 0)) throw new Unread("kind");
  const text = decoded(bytes);
  if (/^\s*[[{]/.test(text)) {
    try {
      return { quiz: JSON.parse(text) };
    } catch {
      throw new Unread("json");
    }
  }
  const cut = [";", ",", "\t"].map((mark) => fromCsv(text, mark)).sort((a, b) => wellCut(b) - wellCut(a))[0]!;
  return { ...whatIsIn([cut], file.name), lost: /\p{L}\?\p{Ll}/u.test(text.replace(/(?:https?:\/\/|www\.)[^\s;,"]+/gi, "")) }; // an address has its own "?"
}

function whatIsIn(tables: Row[][], name = ""): Read {
  const found = fromTables(tables);
  if (!found) throw new Unread("header");
  const { title } = found.quiz;
  if (!title.ro && !title.en) {
    const said = name.replace(/\.\w+$/, "").replace(/[-_]+/g, " ").trim().slice(0, 80);
    title.ro = title.en = said && said[0]!.toUpperCase() + said.slice(1);
  }
  return { quiz: found.quiz, found };
}

/** UTF-8, or what Excel writes in this part of the world. The older ş and ţ become the right ones. */
function decoded(bytes: Uint8Array): string {
  const as = (name: string, fatal = false) => new TextDecoder(name, { fatal }).decode(bytes);
  let text: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = as("utf-16le");
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = as("utf-16be");
  else
    try {
      text = as("utf-8", true);
    } catch {
      text = as("windows-1250");
    }
  return commas(text);
}
const commas = (s: string) => s.replace(/[şţŞŢ]/g, (c) => ({ ş: "ș", ţ: "ț", Ş: "Ș", Ţ: "Ț" })[c]!);

export function fromCsv(text: string, mark: string): Row[] {
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let wasQuoted = false;
  const endCell = () => {
    if (cells.length < CELLS) cells.push(!wasQuoted && cell.startsWith("=") ? FORMULA : /^'+[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell);
    [cell, wasQuoted] = ["", false];
  };
  const endRow = () => {
    endCell();
    rows.push({ n: rows.length + 1, cells });
    cells = [];
  };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length && rows.length < ROWS; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell) [quoted, wasQuoted] = [true, true];
    else if (c === mark) endCell();
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  if (cell || cells.length) endRow();
  return rows;
}

// ── Excel and OpenDocument: a zip with XML inside ──

async function zipped(bytes: Uint8Array): Promise<Row[][]> {
  if (typeof DecompressionStream === "undefined") throw new Unread("browser");
  const files = contents(bytes);
  let left = MAX_UNPACKED;
  const text = async (name: string) => {
    const entry = files.get(name);
    if (!entry) return "";
    const data = await unpacked(bytes, entry, left);
    left -= data.length;
    return new TextDecoder().decode(data);
  };
  if (files.has("xl/workbook.xml")) {
    const strings = sharedStrings(await text("xl/sharedStrings.xml"));
    const sheets = [...files.keys()].filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    const tables: Row[][] = [];
    for (const name of sheets.slice(0, 5)) tables.push(sheetRows(await text(name), strings));
    return tables;
  }
  if (files.has("content.xml")) return openTables(await text("content.xml"));
  throw new Unread("kind");
}

interface Entry { method: number; size: number; full: number; at: number }

/** The zip's own list of what it holds, from its end. */
function contents(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 66_000 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Unread("damaged");
  const files = new Map<string, Entry>();
  try {
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new Unread("damaged");
      const [name, extra, note] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
      if (view.getUint16(at + 8, true) & 1) throw new Unread("old"); // locked with a password
      files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), full: view.getUint32(at + 24, true), at: view.getUint32(at + 42, true) });
      at += 46 + name + extra + note;
    }
  } catch (e) {
    throw e instanceof Unread ? e : new Unread("damaged");
  }
  return files;
}

async function unpacked(bytes: Uint8Array, { method, size, full, at }: Entry, left: number): Promise<Uint8Array> {
  if (full > left) throw new Unread("unpacks");
  if (at + 30 > bytes.length) throw new Unread("damaged");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const from = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  const data = bytes.slice(from, from + size);
  if (method === 0) return data;
  if (method !== 8) throw new Unread("damaged");
  // A little at a time, counting what comes out: the size that the file says it has may be a lie.
  let sent = 0;
  const slowly = new ReadableStream<Uint8Array<ArrayBuffer>>({ pull: (c) => (sent < data.length ? c.enqueue(data.subarray(sent, (sent += 1024))) : c.close()) }, { highWaterMark: 0 });
  const reader = slowly.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Unread("damaged"); });
    if (done) break;
    length += value.length;
    if (length > left) {
      void reader.cancel().catch(() => {});
      throw new Unread("unpacks");
    }
    parts.push(value);
  }
  const whole = new Uint8Array(length);
  let put = 0;
  for (const part of parts) whole.set(part, (put += part.length) - part.length);
  return whole;
}

type Piece = { open: string; attrs: (name: string) => string | undefined; alone: boolean } | { close: string } | { text: string };

/** XML, piece by piece and without its prefixes. Nothing it declares is followed: only the five entities every XML has. */
function* pieces(xml: string): Generator<Piece> {
  // The name ends where its letters do: else one that never ends would be tried at every length, for minutes.
  for (const [, close, name, attrs, alone, text] of xml.matchAll(/<(\/?)(?:[\w.-]+:)?([\w.-]+)(?![\w.-])((?:[^<>"'/]|"[^"]*"|'[^']*'|\/(?!>))*)(\/?)>|([^<]+)/g)) {
    if (text !== undefined) yield { text: unescaped(text) };
    else if (close) yield { close: name! };
    else yield { open: name!, alone: Boolean(alone), attrs: (wanted) => { const m = new RegExp(`(?:^|[\\s:])${wanted}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs!); return m ? unescaped(m[1] ?? m[2]!) : undefined; } };
  }
}
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const char = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const unescaped = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, dec, name) => (hex ? char(parseInt(hex, 16)) : dec ? char(Number(dec)) : (ENTITIES[name] ?? all)));

function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let now = "";
  let inText = false;
  let aside = false; // how a word is read out, in Japanese files
  for (const p of pieces(xml)) {
    if ("text" in p) inText && !aside && (now += p.text);
    else if ("open" in p) {
      if (p.open === "t") inText = !p.alone;
      else if (p.open === "rPh") aside = !p.alone;
      else if (p.open === "si" && p.alone) strings.push("");
    } else if (p.close === "t") inText = false;
    else if (p.close === "rPh") aside = false;
    else if (p.close === "si") {
      strings.push(tidy(now));
      now = "";
    }
  }
  return strings;
}

const tidy = (s: string) => commas(s.replace(/_x([0-9A-F]{4})_/g, (_, hex) => char(parseInt(hex, 16))).replace(/\r\n?/g, "\n"));
/** The columns' letters as a number from 0: A, B, … Z, AA. */
const columnOf = (ref: string) => [.../^[A-Z]{1,3}/.exec(ref)?.[0] ?? ""].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function sheetRows(xml: string, strings: string[]): Row[] {
  const rows: Row[] = [];
  const count = meter();
  let n = 0;
  let at = -1;
  let cells: string[] = [];
  let kind = "";
  let value = "";
  let formula = false;
  let inValue = false;
  const put = () => {
    if (at < 0 || at >= CELLS) return;
    while (cells.length < at) cells.push("");
    cells[at] = formula || kind === "e" ? FORMULA
      : kind === "s" ? (strings[Number(value)] ?? "")
      : kind === "b" ? (value === "1" ? "true" : "false")
      : kind === "" || kind === "n" ? (value.trim() && Number.isFinite(Number(value)) ? String(Number(value)) : value)
      : tidy(value);
  };
  for (const p of pieces(xml)) {
    if ("text" in p) inValue && (value += p.text);
    else if ("open" in p) {
      if (p.open === "row") {
        n = Number(p.attrs("r")) || n + 1;
        [cells, at] = [[], -1];
      } else if (p.open === "c") {
        const ref = columnOf(p.attrs("r") ?? "");
        at = ref >= 0 ? ref : at + 1;
        [kind, value, formula] = [p.attrs("t") ?? "", "", false];
        if (p.alone) continue;
      } else if (p.open === "f") formula = true;
      else if (p.open === "v" || p.open === "t") inValue = !p.alone;
    } else if (p.close === "v" || p.close === "t") inValue = false;
    else if (p.close === "c") put();
    else if (p.close === "row") {
      count(cells);
      // Rows never written to are not in the file: they count as empty ones.
      if (rows.push({ n, cells }) >= ROWS) break;
    }
  }
  return withGaps(rows);
}

/** Puts back the empty rows between those that hold something, so that they can be counted. */
function withGaps(rows: Row[]): Row[] {
  const all: Row[] = [];
  for (const row of rows) {
    const last = all.at(-1)?.n ?? 0;
    for (let n = last + 1; n < row.n && all.length < ROWS && row.n - last < 200; n++) all.push({ n, cells: [] });
    all.push(row);
  }
  return all;
}

function openTables(xml: string): Row[][] {
  const tables: Row[][] = [];
  const count = meter();
  let n = 0;
  let again = 1; // how many times this row stands there
  let cells: string[] = [];
  let same = 1; // and this cell
  let value: string | undefined;
  let lines: string[] = [];
  let depth = 0; // inside a paragraph
  let aside = 0; // inside a comment on a cell
  const put = () => {
    const cell = value ?? tidy(lines.join("\n"));
    for (let i = 0; i < same && cells.length < CELLS; i++) cells.push(cell);
  };
  for (const p of pieces(xml)) {
    if ("text" in p) {
      if (depth && !aside) lines[lines.length - 1] += p.text;
    } else if ("open" in p) {
      if (p.open === "table") [tables[tables.length], n] = [[], 0];
      else if (p.open === "table-row") [again, cells] = [Number(p.attrs("number-rows-repeated")) || 1, []];
      else if (p.open === "table-cell" || p.open === "covered-table-cell") {
        same = Number(p.attrs("number-columns-repeated")) || 1;
        lines = [];
        const type = p.attrs("value-type");
        value = p.attrs("formula") !== undefined ? FORMULA : type === "float" ? p.attrs("value") : type === "boolean" ? p.attrs("boolean-value") : undefined;
        if (p.alone) put();
      } else if (p.open === "annotation") aside += p.alone ? 0 : 1;
      else if (p.open === "p" && !aside) {
        lines.push("");
        depth = p.alone ? 0 : 1;
      } else if (depth && !aside && (p.open === "s" || p.open === "tab")) lines[lines.length - 1] += " ".repeat(Math.min(Number(p.attrs("c")) || 1, 100));
      else if (depth && !aside && p.open === "line-break") lines.push("");
    } else if (p.close === "p") depth = aside ? depth : 0;
    else if (p.close === "annotation") aside--;
    else if (p.close === "table-cell" || p.close === "covered-table-cell") put();
    else if (p.close === "table-row" && tables.length) {
      const table = tables.at(-1)!;
      const empty = !cells.some(Boolean);
      count(cells, Math.min(again, ROWS));
      for (let i = 0; i < Math.min(again, empty ? 200 : ROWS) && table.length < ROWS; i++) table.push({ n: n + i + 1, cells });
      n += again;
    }
  }
  return tables;
}

// ── Writing ──

export function fileOf(quiz: Quiz, format: Format, lang: Lang): Blob {
  if (format === "json") return new Blob([JSON.stringify(quiz, null, 2)], { type: "application/json" });
  return format === "csv" ? new Blob([toCsv(quiz, lang)], { type: "text/csv;charset=utf-8" }) : new Blob([toXlsx(quiz, lang)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

/** With semicolons for a Romanian Excel, which wants them, and with the mark that tells Excel it is UTF-8. */
export function toCsv(quiz: Quiz, lang: Lang): string {
  const mark = lang === "ro" ? ";" : ",";
  // A cell that starts like a formula would be run by Excel: the ' says that it is text. Reading takes it off again.
  const cell = (value: string | number) => {
    const s = typeof value === "string" && /^'*[=+\-@\t\r]/.test(value) && !/^[+-]?[\d.,]+$/.test(value) ? `'${value}` : String(value);
    return /[";,\t\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `\ufeff${toTable(quiz, lang).rows.map((row) => row.map(cell).join(mark)).join("\r\n")}\r\n`;
}

const escaped = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const letter = (n: number): string => (n < 26 ? "" : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACK = "http://schemas.openxmlformats.org/package/2006";

/** Two sheets: the quiz, and what each column takes. Words are kept as text, so that Excel makes no date of 3:16 and no number of 1,3. */
export function toXlsx(quiz: Quiz, lang: Lang): Uint8Array<ArrayBuffer> {
  const me = lang === "ro" ? 0 : 1;
  const { rows, head } = toTable(quiz, lang);
  const names = rows[head]!.map(String);
  const TEXT = 0, NUMBER = 1, HEAD = 2, WRAP = 3;
  const cell = (value: string | number, col: number, row: number, style: number) => {
    const at = `r="${letter(col)}${row + 1}"`;
    if (typeof value === "number") return `<c ${at} s="${NUMBER}"><v>${value}</v></c>`;
    return value ? `<c ${at} s="${style}" t="inlineStr"><is><t xml:space="preserve">${escaped(value)}</t></is></c>` : `<c ${at} s="${style}"/>`;
  };
  const sheet = (rows: (string | number)[][], head: number, widths: number[], wrap: boolean, numbers: number[] = []) => `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${head + 1}" topLeftCell="A${head + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" style="${numbers.includes(i) ? NUMBER : wrap ? WRAP : TEXT}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, c, r, r === head ? HEAD : wrap || r > head ? WRAP : TEXT)).join("")}</row>`).join("")}</sheetData><ignoredErrors><ignoredError sqref="A1:Z500" numberStoredAsText="1"/></ignoredErrors></worksheet>`;
  const wide = (name: string) => (new RegExp(`^(${[COLUMNS[0]!, COLUMNS.at(-1)!].map((c) => c.name[me]).join("|")})`).test(name) ? 46 : Math.max(14, name.length + 3));
  const numbers = names.flatMap((name, i) => (COLUMNS.some((c) => (c.field === "seconds" || c.field === "points") && c.name[me] === name) ? [i] : []));
  const help = [[["Coloana", "Column"][me]!, ["Ce scrii în ea", "What to write in it"][me]!], ...COLUMNS.map((c) => [`${c.name[me]}${c.field === "option" ? " 1–4" : ""}`, c.about[me]])];
  const sheets = [[["Concurs", "Quiz"][me]!, sheet(rows, head, names.map(wide), false, numbers)], [["Cum se scrie", "How to write it"][me]!, sheet(help, 0, [24, 90], true)]] as const;
  const font = (bold: boolean) => `<font>${bold ? "<b/>" : ""}<sz val="11"/>${bold ? '<color rgb="FFFFFFFF"/>' : ""}<name val="Calibri"/><family val="2"/></font>`;
  const top = '<alignment vertical="top" wrapText="1"/>';
  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PACK}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId9" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2">${font(false)}${font(true)}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2432BD"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">${top}</xf><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1">${top}</xf><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">${top}</xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ...Object.fromEntries(sheets.map(([, xml], i) => [`xl/worksheets/sheet${i + 1}.xml`, xml])),
  });
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

/** The files as they are, one after another: they are small, so nothing is packed. */
export function zip(files: Record<string, string | Uint8Array>): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const parts: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  const numbers = (...of: [number, 2 | 4][]) => {
    const out = new Uint8Array(of.reduce((n, [, size]) => n + size, 0));
    const view = new DataView(out.buffer);
    let i = 0;
    for (const [n, size] of of) (size === 2 ? view.setUint16(i, n, true) : view.setUint32(i, n, true), (i += size));
    return out;
  };
  for (const [name, file] of Object.entries(files)) {
    const [path, data] = [encode.encode(name), typeof file === "string" ? encode.encode(file) : file];
    const crc = ~data.reduce((c, b) => CRC[(c ^ b) & 255]! ^ (c >>> 8), -1) >>> 0;
    const about: [number, 2 | 4][] = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [data.length, 4], [data.length, 4], [path.length, 2], [0, 2]];
    const head = numbers([0x04034b50, 4], ...about);
    list.push(numbers([0x02014b50, 4], [20, 2], ...about, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), path);
    parts.push(head, path, data);
    at += head.length + path.length + data.length;
  }
  const size = list.reduce((n, p) => n + p.length, 0);
  const count = Object.keys(files).length;
  const all = [...parts, ...list, numbers([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2])];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let put = 0;
  for (const part of all) out.set(part, (put += part.length) - part.length);
  return out;
}
