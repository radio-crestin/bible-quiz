import { z } from "zod";
import { BOOKS } from "../shared/bible";
import type { Lang } from "../shared/text";

/** A chapter as it is read: its verses in their order, each with its number, and the translation's name. */
export interface Chapter { source: string; verses: [number, string][] }
type Ask = (url: string, init: RequestInit) => Promise<Response>;

/** One chapter to a line, "43 3", then its verses, each after a tab: scripts/bible.py. Read when somebody first wants it. */
let english: Promise<Map<string, string[]>> | null = null;
const readEnglish = async () => new Map((await Bun.file(`${import.meta.dir}/../../content/bible/en.txt`).text()).trimEnd().split("\n").map((line) => { const [at, ...verses] = line.split("\t"); return [at!, verses]; }));

const said = z.object({ verses: z.array(z.object({ verse: z.number(), text: z.string().min(1) })).min(1) });
/** The older letters with a cedilla become the ones with a comma, as everywhere else here: the font for reading has only those. */
const COMMAS: Record<string, string> = { ş: "ș", Ş: "Ș", ţ: "ț", Ţ: "Ț" };

/**
 * The chapters of the Bible. English is kept here. Romanian comes from versete-biblice.ro, whose text it is to change, and each chapter is asked for once: the Bible has 1,189, and a whole hall may open the same one at the same moment.
 * This site asks, not the visitor's browser, so nobody there learns who reads.
 */
export function chapters(ask: Ask = (url, init) => fetch(url, init)) {
  const kept = new Map<string, Promise<Chapter>>();
  const romanian = async (from: string, book: number, chapter: number): Promise<Chapter> => {
    const slug = BOOKS[book]![1].toLowerCase().replace("song of songs", "song of solomon").replaceAll(" ", "-");
    const answer = await ask(`${from}/passage?book=${slug}&chapter=${chapter}&verse=1&endVerse=200`, { headers: { "user-agent": "bible-reader" }, signal: AbortSignal.timeout(6000) });
    if (!answer.ok) throw new Error(`the Bible's text: ${answer.status} for ${slug} ${chapter}`);
    const { verses } = said.parse(await answer.json());
    return { source: "Versiunea Dumitru Cornilescu Corectată", verses: verses.map((v) => [v.verse, v.text.replace(/[şŞţŢ]/g, (letter) => COMMAS[letter]!)]) };
  };
  return async (lang: Lang, book: number, chapter: number, from: string): Promise<Chapter> => {
    if (lang === "en") {
      const verses = (await (english ??= readEnglish())).get(`${book + 1} ${chapter}`)!;
      return { source: "Berean Standard Bible", verses: verses.flatMap((words, n): [number, string][] => (words ? [[n + 1, words]] : [])) };
    }
    const at = `${book} ${chapter}`;
    const known = kept.get(at);
    if (known) return known;
    const asked = romanian(from, book, chapter);
    kept.set(at, asked);
    asked.catch(() => kept.delete(at)); // the next one to ask tries again
    return asked;
  };
}
