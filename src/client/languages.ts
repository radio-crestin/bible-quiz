import type { Lang } from "../shared/text";

/** The languages that the site speaks, each by its own name, so that whoever landed in a wrong one finds theirs; `also`: how else people look for it. */
export const LANGUAGES: { id: Lang; name: string; also: string[] }[] = [
  { id: "ro", name: "Română", also: ["Romanian", "Limba română", "ro", "Rumänisch", "Roumain", "Rumano", "Rumeno", "Román", "Румынский", "Румунська"] },
  { id: "en", name: "English", also: ["Engleză", "Limba engleză", "en", "Englisch", "Anglais", "Inglés", "Inglese", "Angol", "Английский", "Англійська"] },
];

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Those that what was typed fits, with or without its accents: by the start of a word, the best first; all of them while nothing is typed. */
export function matching(typed: string) {
  const asked = plain(typed);
  if (!asked) return LANGUAGES;
  const fit = (name: string) => {
    const words = plain(name);
    return words.startsWith(asked) ? 0 : words.split(/\s+/).some((word) => word.startsWith(asked)) ? 1 : asked.length > 2 && words.includes(asked) ? 2 : 3;
  };
  return LANGUAGES.map((one) => ({ one, how: Math.min(...[one.name, ...one.also].map(fit)) }))
    .filter(({ how }) => how < 3)
    .sort((a, b) => a.how - b.how)
    .map(({ one }) => one);
}
