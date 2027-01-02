import type { Question } from "./quiz";

/** How a right answer begins that is a number: "40 de ani", "12.000", "30 de mii", "3,000 men". */
const LEADS = /^(\d{1,3}(?:[.,\s]\d{3})+|\d+)(?![\d:])\s*(?:(?:de )?(mii|thousand)\b)?/;
/** The number that an answer begins with, or null. */
export function leading(said: string): number | null {
  const [, digits, thousands] = LEADS.exec(said.trim()) ?? [];
  return digits ? Number(digits.replace(/\D/g, "")) * (thousands ? 1000 : 1) : null;
}

/** The same question without its options, where the right one is a number: whoever is closer knew it better. Null where it has none, or not the same in both languages. */
export function asNumber(q: Question): Question | null {
  const [right, ...more] = q.options.filter((o) => o.correct);
  const [ro, en] = [leading(right?.text.ro ?? ""), leading(right?.text.en ?? "")];
  if (q.typed === "number") return q;
  if (q.typed || more.length || ro === null || ro !== en) return null;
  return { ...q, typed: "number", options: [{ text: { ro: String(ro), en: String(ro) }, correct: true }] };
}

/** How the ids of the site's own ones begin (content/numbers.tsv): they stand in no quiz, so nobody could correct them there, and no page offers to report them. */
export const OWN = "nr-";
export const isOwnNumber = (id: string) => id.startsWith(OWN);
