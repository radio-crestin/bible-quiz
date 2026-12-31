/** What is looked for, in PostgreSQL's own language for searches. The words are kept by migrations/0003_search.sql. */

/** Without capitals and marks, as the database keeps words: its plain() does the same. */
export const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const wordsOf = (s: string) => plain(s).match(/[\p{Alphabetic}0-9]+/gu) ?? [];

/** Where a word is looked for: any of a search's four places, such as "AB". */
export type Places = string;

/** "Crăciun", from its fifth letter on. The site says "Nașterea Domnului Isus" instead, but people still type it: it also finds what is "Christmas" in English. */
const isChristmas = (word: string) => word.startsWith("craciun") || (word.length > 4 && "craciun".startsWith(word));

/** What someone typed: every word must be there, whole or as the beginning of a longer one. Only words are left of it, so nothing typed is ever a command. */
export function matching(typed: string, places: Places, loose = false): string {
  // Loose: without its last vowel, a word also finds its other endings (minune, minunile; parabola, parabole).
  return wordsOf(typed.slice(0, 100)).slice(0, 8).map((w) => {
    const word = `'${loose && w.length > 4 ? w.replace(/[aeiou]$/u, "") : w}':*${places}`;
    return isChristmas(w) ? any([word, `'christmas':*${places}`]) : word;
  }).join(" & ");
}

/** Something a question or a verse may say, in any of its endings: "numără zilele" also finds "numere zile". Small words that stand beside others are left out, as nearly every verse has them. Nothing where no word is left. */
export function saying(typed: string, places: Places): string {
  const words = wordsOf(typed.slice(0, 100)).filter((w) => !w.startsWith("xq")), long = words.filter((w) => w.length > 3);
  return (long.length ? long : words).slice(0, 4).map((w) => {
    const word = w.length > 3 ? `'${w.length > 4 ? w.replace(/[aeiou]{1,2}$/u, "") : w}':*${places}` : `'${w}':${places}`;
    return isChristmas(w) ? any([word, `'christmas':*${places}`]) : word;
  }).join(" & ");
}

/** These words next to each other, whole. */
export const phrase = (said: string, places: Places) => wordsOf(said).map((w) => `'${w}':${places}`).join(" <-> ");
export const any = (parts: string[]) => `(${parts.join(" | ")})`;
export const all = (parts: string[]) => parts.map((p) => `(${p})`).join(" & ");
