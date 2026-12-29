import { expect, test } from "bun:test";
import { LANGUAGES, matching } from "../src/client/languages";

const found = (typed: string) => matching(typed).map((l) => l.id);

test("a language is found by a part of its name, in either language, with or without its accents", () => {
  for (const typed of ["română", "romana", "ROM", "  român ", "romanian", "limba rom", "ro", "Rumänisch", "румын"]) expect([typed, found(typed)]).toEqual([typed, ["ro"]]);
  for (const typed of ["english", "Engl", "engleza", "engleză", "en", "ingles", "anglais"]) expect([typed, found(typed)]).toEqual([typed, ["en"]]);
});

test("nothing typed shows them all; what fits none shows none", () => {
  for (const typed of ["", "   "]) expect(found(typed)).toEqual(LANGUAGES.map((l) => l.id));
  for (const typed of ["klingon", "xx", "română2", "(", "\\"]) expect([typed, found(typed)]).toEqual([typed, []]);
});

test("every language is found by each letter more of its own name", () => {
  for (const { id, name } of LANGUAGES) for (let n = 1; n <= name.length; n++) expect(found(name.slice(0, n))).toContain(id);
});
