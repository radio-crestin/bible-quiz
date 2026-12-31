import { z } from "zod";
import { BOOKS } from "../shared/bible";
import type { Lang } from "../shared/text";
import { Refused } from "./quizzes";

/** A chapter as it is read: its verses in their order, each with its number, and the translation's name. One that the translation leaves out, as John 5:4 in newer ones, has no words. */
export interface Chapter { source: string; verses: [number, string][] }
type Ask = (url: string, init: RequestInit) => Promise<Response>;

/** One chapter to a line, "43 3", then its verses, each after a tab: scripts/make/bible.py. Read when somebody first wants it. */
let english: Promise<Map<string, string[]>> | null = null;
const readEnglish = async () => new Map((await Bun.file(`${import.meta.dir}/../../content/bible/en.txt`).text()).trimEnd().split("\n").map((line) => { const [at, ...verses] = line.split("\t"); return [at!, verses]; }));

const said = z.object({ verses: z.array(z.object({ verse: z.number(), text: z.string().min(1) })).min(1) });
/** The older letters with a cedilla become the ones with a comma, as everywhere else here: the font for reading has only those. */
const COMMAS: Record<string, string> = { ş: "ș", Ş: "Ș", ţ: "ț", Ţ: "Ț" };

/** So many chapters may be on their way from versete-biblice.ro at once. More is nobody's reading, and it would turn our readers away too. */
const AT_ONCE = 12;

/**
 * The chapters of the Bible. English is kept here. Romanian comes from versete-biblice.ro, whose text it is to change, and each chapter is asked for once: the Bible has 1,189, and a whole hall may open the same one at the same moment.
 * This site asks, not the visitor's browser, so nobody there learns who reads.
 */
export function chapters(ask: Ask = (url, init) => fetch(url, init), wait: (ms: number) => Promise<void> = Bun.sleep) {
  const kept = new Map<string, Promise<Chapter>>();
  let coming = 0;
  const romanian = async (from: string, book: number, chapter: number): Promise<Chapter> => {
    const slug = BOOKS[book]![1].toLowerCase().replace("song of songs", "song of solomon").replaceAll(" ", "-");
    const get = () => ask(`${from}/passage?book=${slug}&chapter=${chapter}&verse=1&endVerse=200`, { headers: { "user-agent": "bible-reader" }, signal: AbortSignal.timeout(6000) });
    let answer = await get();
    // It takes about 30 questions in ten seconds, and says when to come again: many people may open their first verse at once.
    for (let tries = 0; answer.status === 429 && tries < 3; tries++) {
      await wait(Math.min(5, Math.max(1, Number(answer.headers.get("retry-after")) || 2)) * 1000);
      answer = await get();
    }
    if (!answer.ok) throw new Error(`the Bible's text: ${answer.status} for ${slug} ${chapter}`);
    const { verses } = said.parse(await answer.json());
    return { source: "Versiunea Dumitru Cornilescu Corectată", verses: verses.map((v) => [v.verse, v.text.replace(/[şŞţŢ]/g, (letter) => COMMAS[letter]!)]) };
  };
  const bring = async (from: string, book: number, chapter: number, may: () => Promise<boolean>) => {
    if (!(await may()) || coming >= AT_ONCE) throw new Refused("slow");
    coming++;
    try {
      return await romanian(from, book, chapter);
    } finally {
      coming--;
    }
  };
  /** `may`: whether this visitor may have one more brought. Only for a chapter that nobody had before: a hall that opens the same one counts once. */
  return async (lang: Lang, book: number, chapter: number, from: string, may: () => Promise<boolean> = async () => true): Promise<Chapter> => {
    if (lang === "en") {
      const verses = (await (english ??= readEnglish())).get(`${book + 1} ${chapter}`)!;
      return { source: "Berean Standard Bible", verses: verses.map((words, n) => [n + 1, words]) };
    }
    const at = `${book} ${chapter}`;
    const known = kept.get(at);
    if (known) return known;
    const asked = bring(from, book, chapter, may);
    kept.set(at, asked);
    asked.catch(() => kept.delete(at)); // the next one to ask tries again
    return asked;
  };
}
