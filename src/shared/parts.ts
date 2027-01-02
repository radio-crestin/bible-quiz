import { placesOf } from "./bible";
import type { Text } from "./text";

/**
 * What people choose their questions from: parts of the Bible, by the book of the verse that a question's answer is in, so that each question is in one of them.
 * `to`: where each ends in the list of its books. `is`: its letter in the name of a game ("random-15-of-jk"). `picture`: a subject that the site has a picture of.
 */
export const PARTS = [
  { is: "b", to: 5, picture: "people-noah" },
  { is: "k", to: 17, picture: "people-david" },
  { is: "w", to: 22, picture: "books-psalms" },
  { is: "p", to: 39, picture: "people-daniel" },
  { is: "j", to: 43, picture: "people-jesus" },
  { is: "c", to: 66, picture: "people-paul" },
] as const;
export type Part = (typeof PARTS)[number]["is"];
const LETTERS = PARTS.map((part) => part.is) as readonly Part[];
export const EVERY: readonly Part[] = LETTERS;
/** The two Testaments, each as all of its parts: Malachi, the last book of the Old one, is the 39th. */
export const TESTAMENTS = { old: PARTS.filter((part) => part.to <= 39).map((part) => part.is), new: PARTS.filter((part) => part.to > 39).map((part) => part.is) } satisfies Record<string, Part[]>;
export type Testament = keyof typeof TESTAMENTS;
/** The Testament that these parts are, neither more nor less of it; null where they are anything else. */
export const testamentOf = (parts: readonly Part[]): Testament | null => (["old", "new"] as const).find((one) => TESTAMENTS[one].length === parts.length && TESTAMENTS[one].every((part) => parts.includes(part))) ?? null;

/** Those letters in the order of the Bible, each once; null where one of them is none, or there are none. */
export function partsIn(letters: unknown): Part[] | null {
  const all = typeof letters === "string" ? [...letters] : Array.isArray(letters) ? letters : [];
  return all.length && all.every((one) => LETTERS.includes(one)) ? LETTERS.filter((one) => all.includes(one)) : null;
}
export const common = (a: readonly Part[], b: readonly Part[]) => LETTERS.filter((one) => a.includes(one) && b.includes(one));

/** Where a question is from, by its verse: "1 Samuel 17:4". Of more than one, the first. */
export function partOf({ ro, en }: Text): Part | null {
  const at = [ro, en].flatMap((said) => (said ? placesOf(said) : []))[0]?.book;
  return at === undefined ? null : PARTS.find((part) => at < part.to)!.is;
}

const NAMES: Record<Part, Text> = {
  b: { ro: "Începuturile", en: "The Beginnings" }, k: { ro: "Eroi și regi", en: "Heroes and Kings" }, w: { ro: "Psalmi și înțelepciune", en: "Psalms and Wisdom" },
  p: { ro: "Profeții", en: "The Prophets" }, j: { ro: "Viața Domnului Isus", en: "The Life of Jesus" }, c: { ro: "Apostolii și Biserica", en: "The Apostles and the Church" },
};
export const partName = (part: Part): Text => NAMES[part];
export const TESTAMENT: Record<Testament, Text> = { old: { ro: "Vechiul Testament", en: "The Old Testament" }, new: { ro: "Noul Testament", en: "The New Testament" } };
/** What a game about some of them is called: a whole Testament by its name, else both names, or how many there are. */
export const partsTitle = (parts: readonly Part[]): Text => {
  const [one, two] = parts.map(partName), whole = testamentOf(parts);
  return whole ? TESTAMENT[whole] : parts.length === 1 ? one! : parts.length === 2 ? { ro: `${one!.ro}, ${two!.ro}`, en: `${one!.en}, ${two!.en}` } : { ro: `${parts.length} categorii`, en: `${parts.length} categories` };
};
