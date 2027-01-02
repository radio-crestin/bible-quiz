import type { Lang } from "./text";

/** The most letters in a name: it must fit on a phone and on the podium. */
export const NAME_MOST = 20;

/** Spaces of any kind count as one; what cannot be seen, or turns the words around it, goes; so do marks heaped on a letter. */
const UNSEEN = /[\p{C}\u115f\u1160\u2800\u3164\uffa0]/gu;
const HEAPED = /(\p{M}{2})\p{M}+/gu;

/** A name as it is kept, or null where nothing that can be read was typed. The pages and the server both ask here. */
export function nameOf(typed: unknown): string | null {
  if (typeof typed !== "string") return null;
  const clean = typed.slice(0, 200).normalize("NFC").replace(/\s+/gu, " ").replace(UNSEEN, "").replace(HEAPED, "$1").replace(/ +/g, " ").trim();
  const name = [...clean].slice(0, NAME_MOST).join("").trim();
  return /[\p{L}\p{N}]/u.test(name) ? name : null;
}

/** Two names that look alike in a list count as one. */
export const sameName = (a: string, b: string) => small(a) === small(b);
export const small = (name: string) => name.toLowerCase();
/** Only the site's own players are robots (src/worker/robots.ts): no person says of themselves that they are one, with the word or its sign. */
export const likeRobot = (name: string) => /^\P{L}*robot(?!\p{L})|🤖/iu.test(name);

/** Animals and things of the Bible, never its people: a joke is on none of them. Each brings its own gender in Romanian, so nobody is asked for theirs. */
export const THINGS: [ro: string, kind: "m" | "f", en: string][] = [
  ["Cămila", "f", "Camel"], ["Măgarul", "m", "Donkey"], ["Lăcusta", "f", "Locust"], ["Corbul", "m", "Raven"], ["Berbecul", "m", "Ram"], ["Oița", "f", "Sheep"],
  ["Furnica", "f", "Ant"], ["Broscuța", "f", "Frog"], ["Vulpița", "f", "Fox"], ["Vrabia", "f", "Sparrow"], ["Cocoșul", "m", "Rooster"], ["Peștele", "m", "Fish"],
  ["Albina", "f", "Bee"], ["Vițelul", "m", "Calf"], ["Iepurele", "m", "Hare"], ["Struțul", "m", "Ostrich"], ["Barza", "f", "Stork"], ["Pelicanul", "m", "Pelican"],
  ["Ursul", "m", "Bear"], ["Catârul", "m", "Mule"], ["Toiagul", "m", "Staff"], ["Sandala", "f", "Sandal"], ["Coșul", "m", "Basket"], ["Trâmbița", "f", "Trumpet"],
  ["Harpa", "f", "Harp"], ["Barca", "f", "Boat"], ["Smochina", "f", "Fig"], ["Rodia", "f", "Pomegranate"], ["Măslina", "f", "Olive"], ["Lintea", "f", "Lentil"],
  ["Praștia", "f", "Sling"], ["Sicomorul", "m", "Sycamore"], ["Ulciorul", "m", "Jug"], ["Cortul", "m", "Tent"], ["Năvodul", "m", "Net"], ["Muștarul", "m", "Mustard"],
];
export const SAID: [m: string, f: string, en: string][] = [
  ["Grăbit", "Grăbită", "Hasty"], ["Somnoros", "Somnoroasă", "Sleepy"], ["Vorbăreț", "Vorbăreață", "Chatty"], ["Flămând", "Flămândă", "Hungry"],
  ["Curios", "Curioasă", "Curious"], ["Vesel", "Veselă", "Cheerful"], ["Încurcat", "Încurcată", "Puzzled"], ["Uituc", "Uitucă", "Forgetful"],
  ["Dansator", "Dansatoare", "Dancing"], ["Pufos", "Pufoasă", "Fluffy"], ["Ciufulit", "Ciufulită", "Scruffy"], ["Isteț", "Isteață", "Clever"],
  ["Zăpăcit", "Zăpăcită", "Dizzy"], ["Mofturos", "Mofturoasă", "Fussy"], ["Rătăcit", "Rătăcită", "Lost"], ["Punctual", "Punctuală", "Punctual"],
  ["Sprinten", "Sprintenă", "Nimble"], ["Zglobiu", "Zglobie", "Bouncy"], ["Visător", "Visătoare", "Dreamy"], ["Harnic", "Harnică", "Busy"],
  ["Răsfățat", "Răsfățată", "Pampered"], ["Leneș", "Leneșă", "Lazy"], ["Timid", "Timidă", "Shy"], ["Modern", "Modernă", "Modern"],
  ["Faimos", "Faimoasă", "Famous"], ["Bărbos", "Bărboasă", "Bearded"], ["Parfumat", "Parfumată", "Perfumed"], ["Elegant", "Elegantă", "Elegant"],
  ["Gălăgios", "Gălăgioasă", "Noisy"], ["Răgușit", "Răgușită", "Hoarse"], ["Supersonic", "Supersonică", "Supersonic"], ["Turbo", "Turbo", "Turbo"],
];

const oneOf = <T>(some: T[]) => some[Math.floor(Math.random() * some.length)]!;

/** "Cămila Grăbită", "Sleepy Camel". `not`: the one shown now, so that each press brings another; every name is short enough to be kept whole. */
export function funnyName(lang: Lang, not = ""): string {
  for (;;) {
    const [ro, kind, en] = oneOf(THINGS), [m, f, said] = oneOf(SAID);
    const name = lang === "en" ? `${said} ${en}` : `${ro} ${kind === "m" ? m : f}`;
    if (name.length <= NAME_MOST && !sameName(name, not)) return name;
  }
}

/** What robots are called: everyday first names, and none of a well-known person of the Bible. The pages put the sign of a robot right beside each. */
export const ROBOTS: Record<Lang, string[]> = {
  ro: ["Adrian", "Aurel", "Cristian", "Emil", "Horia", "Liviu", "Marius", "Mircea", "Octavian", "Radu", "Sorin", "Victor", "Alina", "Carmen", "Corina", "Diana", "Elena", "Irina", "Laura", "Mirela", "Monica", "Roxana", "Silvia", "Simona"],
  en: ["Albert", "Arthur", "Charles", "Edward", "Frank", "George", "Henry", "Oliver", "Robert", "Walter", "William", "Victor", "Alice", "Charlotte", "Clara", "Eleanor", "Emma", "Florence", "Grace", "Helen", "Laura", "Margaret", "Rose", "Victoria"],
};
export const robotName = (lang: Lang) => oneOf(ROBOTS[lang]);

/** Put around a robot's name in a sentence, where the pages then draw the sign of one. Nobody can type it: nameOf takes it out. */
const SIGNED = "\u2063";
export const signed = (name: string) => `${SIGNED}${name}${SIGNED}`;
/** The same sentence where nothing can be drawn in it, as in what a screen reader is told. */
export const unsigned = (text: string) => text.replaceAll(SIGNED, "");
/** A sentence in parts: every second one is a robot's name. */
export const partsOfSigned = (text: string) => text.split(SIGNED);
