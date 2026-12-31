/**
 * The whole Bible in our own database, one translation for each language: to read a verse where it stands, and to find questions by the words of their verses (seek.ts).
 * All domains share it. English comes with each version of the site. Romanian is in no file here, as nobody says that it may be given to everyone (docs/licences.md):
 * the site asks versete-biblice.ro for it, about a hundred times in all, and has it from then on.
 */
import { and, between, eq, sql } from "drizzle-orm";
import { site, verse } from "../db/schema";
import { type Database, list } from "../host/db";
import { BOOKS, chaptersIn } from "../shared/bible";
import type { Lang } from "../shared/text";
import { type Chapter, TRANSLATIONS, readEnglish, someChapters } from "./chapters";

/** A verse's place as one number, in their order. `book`: from 0, as in BOOKS. */
export const placeOf = (book: number, chapter: number, verse = 0) => ((book + 1) * 1000 + chapter) * 1000 + verse;

type Row = [at: number, said: string];
const put = (db: Database, lang: Lang, rows: Row[]) => db.write((orm) => orm.execute(sql`
    INSERT INTO ${verse} (lang, at, said) SELECT ${lang}, * FROM unnest(${list(rows.map(([at]) => at))}::int[], ${list(rows.map(([, said]) => said))}::text[])
    ON CONFLICT (lang, at) DO UPDATE SET said = excluded.said WHERE ${verse}.said <> excluded.said`));

const PART = 4000;
/** False when it is there already, word for word. `db`: the main part of the database. */
export async function putEnglish(db: Database): Promise<boolean> {
  const rows = [...(await readEnglish())].flatMap(([at, verses]) => {
    const [book, chapter] = at.split(" ").map(Number) as [number, number];
    return verses.map((words, n): Row => [placeOf(book - 1, chapter, n + 1), words]);
  });
  const mark = new Bun.CryptoHasher("sha256").update(rows.join("\n")).digest("hex").slice(0, 16);
  if ((await db.read.select({ value: site.value }).from(site).where(eq(site.key, "bible")))[0]?.value === mark) return false;
  for (let from = 0; from < rows.length; from += PART) await put(db, "en", rows.slice(from, from + PART));
  await db.write((orm) => orm.insert(site).values({ key: "bible", value: mark }).onConflictDoUpdate({ target: site.key, set: { value: mark } }));
  return true;
}

/** A chapter from the database, or null while it is not there. */
export async function chapterIn(db: Database, lang: Lang, book: number, chapter: number): Promise<Chapter | null> {
  const verses = await db.read.select({ at: verse.at, said: verse.said }).from(verse).where(and(eq(verse.lang, lang), between(verse.at, placeOf(book, chapter), placeOf(book, chapter, 999)))).orderBy(verse.at);
  return verses.length ? { source: TRANSLATIONS[lang], verses: verses.map(({ at, said }) => [at % 1000, said]) } : null;
}

/** The chapters that are not there yet, each as its book (from 0) and number. */
export async function missingIn(db: Database, lang: Lang): Promise<[book: number, chapter: number][]> {
  const there = new Set((await db.read.selectDistinct({ at: sql<number>`${verse.at} / 1000` }).from(verse).where(eq(verse.lang, lang))).map((r) => r.at));
  return BOOKS.flatMap((_, book) => Array.from({ length: chaptersIn(book) }, (_, i): [number, number] => [book, i + 1]).filter(([, chapter]) => !there.has(placeOf(book, chapter) / 1000)));
}

/**
 * Brings the Romanian text, once: a few hundred verses at a time, with a breath in between, as others read there too. It ends when every chapter is there; the site works meanwhile.
 * Several may do it at once, as while a new version takes over: each goes on with what is missing then, wherever chance puts it. `going`: false stops it.
 */
export async function bringRomanian(db: Database, from: string, { ask, wait = Bun.sleep, going = () => true }: { ask?: Parameters<typeof someChapters>[4]; wait?: (ms: number) => Promise<unknown>; going?: () => boolean } = {}): Promise<void> {
  for (let failed = 0; going(); ) {
    let next = 350;
    try {
      const missing = await missingIn(db, "ro");
      if (!missing.length) return;
      const [book] = missing[Math.floor(Math.random() * missing.length)]!, there = missing.filter(([b]) => b === book).map(([, chapter]) => chapter);
      const last = there.findLast((chapter, i) => chapter === there[0]! + i)!;
      const some = await someChapters(from, book, there[0]!, last, ask);
      if ("wait" in some) next = some.wait;
      else await put(db, "ro", [...some].flatMap(([chapter, verses]) => verses.map(([n, said]): Row => [placeOf(book, chapter, n), said])));
      failed = 0;
    } catch (error) {
      if (!going()) return;
      if (!failed++) console.error(`The Romanian Bible is not all here yet, and is tried again: ${(error as Error).message}`);
      next = Math.min(3600, 5 * 2 ** failed) * 1000;
    }
    await wait(next);
  }
}
