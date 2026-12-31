/**
 * The ready quizzes made from the questions of Resurse Creștine (content/resurse-crestine/questions.jsonl).
 * Always the same quizzes from the same questions. Only questions in both languages are used.
 */
import { type CATEGORIES, LIMITS, RESURSE_CRESTINE, THEMES } from "../../src/shared/limits";
import type { Text } from "../../src/shared/text";
import { BOOKS as BIBLE } from "../../src/shared/bible";
import { type Quiz, quizSchema } from "../../src/shared/quiz";
import { EVENTS, FEASTS, PEOPLE, TOPICS } from "../../src/worker/tags";

export type Words = { q: string; o: string[] };
export interface Ready {
  id: string;
  /** Where it was asked: year, month and number there. More than one: the copies that were joined into it. */
  from: string[];
  ro: Words;
  en?: Words;
  /** The right options, as they marked them. None: none of the options is right. */
  right: number[];
  refs: Text[];
  /** "ours": they gave no verse; this one was found later, and checked against the Bible text. */
  refsBy?: "source" | "ours";
  // What it is about: worked out by us, not given by them.
  kind?: string;
  people?: string[];
  events?: string[];
  topics?: string[];
  /** Why its marked answer is in doubt. */
  note?: string;
}
export type Done = Ready & Required<Pick<Ready, "en" | "people" | "events" | "topics">>;
export interface Made { id: string; questions: string[]; quiz: Quiz }

export const CONTENT = `${import.meta.dir}/../../content`;
export const collection = async (of = "resurse-crestine"): Promise<Ready[]> => (await Bun.file(`${CONTENT}/${of}/questions.jsonl`).text()).trim().split("\n").map((l) => JSON.parse(l));

const LENGTH = 15; // about ten minutes of play
export const LEAST = 8;
/** The most quizzes about one person, event or topic. Every question is in the quizzes of its book anyway. */
const MOST = 8;

/** The same number between 0 and 1 for the same words, on every run. */
export const chance = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

const ALL = { ro: "Toate trei", en: "All three" };
const NONE = { ro: "Niciunul dintre acestea", en: "None of these" };
/** One of their own options already says it: "Niciunul", "Nici un răspuns nu este corect", "Ambele răspunsuri sunt corecte". */
const SAYS = /^(niciun(ul|a)|nici un(ul|a))$|^(niciunul|nici unul) din|^(nici ?un|nici ?o|toate|ambele) (răspuns|raspuns|variant)/i;
/**
 * They also ask questions with all of the options right, or none, and people take one option here. Those get a fourth option that says so.
 * It would give itself away if it were always right, so about as many of the other questions get it as a wrong one.
 */
function extra(q: Done): { text: Text; correct: boolean } | null {
  const [right, of] = [q.right.length, q.ro.o.length];
  if (of !== 3) return null;
  if (right === of) return { text: ALL, correct: true };
  if (!right) return { text: NONE, correct: true };
  if (q.ro.o.some((o) => SAYS.test(o.trim()))) return null;
  if (right === 2 && chance(q.id) < 0.6) return { text: ALL, correct: false };
  if (right === 1 && chance(q.id) < 0.04) return { text: NONE, correct: false };
  return null;
}

const bilingual = (ro: string, en: string): Text => ({ ro, en });
const flat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/**
 * "What does chapter 6 say about the altars?": their site had a book for each month, a quiz here has many, so the book goes in front.
 * Not where the book is named already, or is what is asked.
 */
export function asked(q: Done): Text {
  const [ro, ref] = [flat(q.ro.q), q.refs[0]];
  if (!ref || !/capitol(ul|ului)? \d|\bcap\. ?\d|primul capitol|(care|ce) capitol/.test(ro) || /(care|ce) carte|psalm|genesa|evanghel|epistol|scrisoar/.test(ro)) return bilingual(q.ro.q, q.en.q);
  const book = (s: string) => s.replace(/ \d+([:-].*)?$/, "");
  const named = flat(book(ref.ro)).replace(/^\d /, "").slice(0, 4);
  if (ro.includes(named) || q.ro.o.some((o) => flat(o).includes(named))) return bilingual(q.ro.q, q.en.q);
  return bilingual(`${book(ref.ro)}: ${q.ro.q}`, `${book(ref.en)}: ${q.en.q}`);
}
export function slide(q: Done) {
  const more = extra(q);
  const every = more?.correct && q.right.length > 0; // then only the option that says so is right
  const long = Math.max(...[q.ro, q.en].map((w) => w.q.length + w.o.join("").length));
  return {
    type: "question" as const,
    id: q.id,
    text: asked(q),
    options: [...q.ro.o.map((ro, i) => ({ text: bilingual(ro, q.en.o[i]!), correct: !every && q.right.includes(i) })), ...(more ? [more] : [])],
    // The site does not go by this time any more (quizOf in src/worker/quizzes.ts). It stays only because without it all the quizzes would be written anew, which takes the live database a day.
    seconds: Math.min(45, Math.max(20, 5 * Math.round((10 + long / 14) / 5))),
    reference: refs(q),
    category: q.kind as (typeof CATEGORIES)[number],
    tags: tagged(q),
  };
}
/** What it is about, in our words: the people, the events with their feast, the topics. */
export const tagged = ({ people = [], events = [], topics = [] }: Pick<Ready, "people" | "events" | "topics">): Text[] =>
  [...people.map((k) => PEOPLE.get(k)!), ...events.flatMap((k) => [EVENTS.get(k)!, ...(FEASTS[k] ? [FEASTS[k]] : [])]), ...topics.map((k) => TOPICS.get(k)!)].slice(0, LIMITS.tags);
/** As many of its verses as fit. */
const refs = (q: Ready): Text => q.refs.reduce((all, r) => (all.ro.length + r.ro.length > 76 || all.en.length + r.en.length > 76 ? all : { ro: all.ro ? `${all.ro}; ${r.ro}` : r.ro, en: all.en ? `${all.en}; ${r.en}` : r.en }), bilingual("", ""));

/** Where it stands in the Bible, to sort by; those without a verse come last. */
const BOOKS = BIBLE.map(([ro]) => ro);
const place = (q: Ready) => {
  const [, book, chapter, verse] = q.refs[0]?.ro.match(/^(.*?)(?: (\d+)(?:-\d+)?(?::(\d+).*)?)?$/) ?? [];
  const at = BOOKS.indexOf(book ?? "");
  return at < 0 ? null : { book: at, chapter: Number(chapter ?? 0), verse: Number(verse ?? 0), name: bilingual(BOOKS[at]!, q.refs[0]!.en.replace(/ \d+([:-].*)?$/, "")) };
};
const order = (q: Ready) => { const p = place(q); return p ? p.book * 1e6 + p.chapter * 1e3 + p.verse : 1e9; };
export const inOrder = <T extends Ready>(some: T[]) => [...some].sort((a, b) => order(a) - order(b) || (a.id < b.id ? -1 : 1));

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** What a quiz's questions are about, the most telling first: said often in it, and not everywhere else. */
function about(some: Done[], everywhere: Map<string, number>, total: number, not: string[]): Text[] {
  const count = new Map<string, number>();
  for (const q of some) for (const k of tags(q)) count.set(k, (count.get(k) ?? 0) + 1);
  return [...count]
    .filter(([k, n]) => n >= Math.max(2, some.length * 0.13) && !not.includes(k))
    .map(([k, n]) => [k, (n / some.length) * Math.log((total + 1) / everywhere.get(k)!)] as const)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([k]) => nameOf(k)).slice(0, 5);
}
/** Kinds of question rather than subjects: a quiz about them is fun, but as a keyword they say nothing. */
const FORMS = ["who-said", "complete-verse", "where-written", "numbers"];
const tags = (q: Done) => [...q.people.map((k) => `p:${k}`), ...q.events.map((k) => `e:${k}`), ...q.topics.filter((k) => !FORMS.includes(k)).map((k) => `t:${k}`)];
const LISTS = { p: PEOPLE, e: EVENTS, t: TOPICS };
const nameOf = (k: string): Text => LISTS[k[0] as "p"].get(k.slice(2))!;

const listed = (names: string[], and: string) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}`);

/** Those that can be in a quiz: in both languages, and we know what they are about. */
export const whole = (all: Ready[]) => all.filter((q): q is Done => Boolean(q.en && q.people && q.events && q.topics));

export function compose(all: Ready[]): Made[] {
  const ready = whole(all);
  const everywhere = new Map<string, number>();
  for (const q of ready) for (const k of tags(q)) everywhere.set(k, (everywhere.get(k) ?? 0) + 1);
  const made: Made[] = [];
  const used = new Set<string>();
  const taken = new Map<string, Set<string>>();

  const make = (id: string, theme: (typeof THEMES)[number], title: Text, subject: Text, some: Done[], own: Text[], not: string[] = []) => {
    const more = about(some, everywhere, ready.length, not).filter((k) => own.every((o) => o.ro !== k.ro));
    const told = (l: "ro" | "en") => (more.length ? `: ${more.slice(0, 3).map((k) => k[l]).join(", ")}.` : ".");
    const quiz = quizSchema.parse({
      title, theme, about: subject, keywords: [...own, ...more].slice(0, 7), source: RESURSE_CRESTINE,
      description: bilingual(`${some.length}${some.length < 20 ? "" : " de"} întrebări${told("ro")}`, `${some.length} questions${told("en")}`),
      slides: some.map(slide),
    });
    made.push({ id: `rc-${id}`, questions: some.map((q) => q.id), quiz });
    taken.set(`rc-${id}`, new Set(some.map((q) => q.id)));
    for (const q of some) used.add(q.id);
  };
  /** Near copies of a quiz are refused: at most half of its questions may be together in another one. */
  const fresh = (some: Done[]) => [...taken.values()].every((other) => some.filter((q) => other.has(q.id)).length <= Math.min(some.length, other.size) / 2);

  // The books: every question with a verse, chapter by chapter. Short books are joined with their neighbours.
  const placed = inOrder(ready.filter((q) => place(q)));
  const books = new Map<number, Done[]>();
  for (const q of placed) (books.get(place(q)!.book) ?? books.set(place(q)!.book, []).get(place(q)!.book)!).push(q);
  let small: Done[] = [];
  const range = (some: Done[]) => { const c = some.map((q) => place(q)!.chapter).filter(Boolean); const [a, b] = [Math.min(...c), Math.max(...c)]; return !c.length ? "" : a === b ? ` ${a}` : ` ${a}–${b}`; };
  const several = () => {
    if (!small.length) return;
    const names = [...new Map(small.map((q) => [place(q)!.book, place(q)!.name])).values()];
    const of = (l: "ro" | "en", and: string) => { const s = listed(names.map((n) => n[l]), and); return s.length <= 80 ? s : `${names[0]![l]} – ${names.at(-1)![l]}`; };
    const title = bilingual(of("ro", "și"), of("en", "and"));
    make(`books-${plain(names[0]!.en)}-${plain(names.at(-1)!.en)}`, "books", title, names.length === 1 ? names[0]! : bilingual(title.ro.slice(0, 40), title.en.slice(0, 40)), small, names.slice(0, 6));
    small = [];
  };
  for (const [, some] of [...books].sort((a, b) => a[0] - b[0])) {
    const name = place(some[0]!)!.name;
    if (some.length < LEAST) {
      small.push(...some);
      if (small.length >= LEAST) several();
      continue;
    }
    for (const [i, part] of chapters(some).entries()) {
      const span = range(part);
      const same = chapters(some).filter((p) => range(p) === span);
      const nth = same.length > 1 ? ` (${same.findIndex((p) => p[0] === part[0]) + 1})` : "";
      make(`books-${plain(name.en)}-${i + 1}`, "books", bilingual(name.ro + span + nth, name.en + span + nth), name, part, [name]);
    }
  }
  if (small.length >= LEAST) several();

  // A person, an event, a topic: each quiz goes through the whole story, so it takes every k-th question.
  const subjects = (theme: "people" | "events" | "topics", letter: "p" | "e" | "t", list: Map<string, Text>) => {
    for (const [key, name] of list) {
      const theirs = inOrder(ready.filter((q) => q[theme].includes(key)));
      if (theirs.length < LEAST) continue;
      const parts = Math.max(1, Math.round(theirs.length / LENGTH));
      const kept = Math.min(parts, MOST);
      let number = 0;
      for (let k = 0; k < kept; k++) {
        const some = theirs.filter((_, i) => i % parts === k).slice(0, 20);
        if (some.length < LEAST || !fresh(some)) continue;
        number++;
        const title = kept > 1 ? bilingual(`${name.ro} (${number})`, `${name.en} (${number})`) : name;
        make(`${theme}-${key}${kept > 1 ? `-${number}` : ""}`, theme, title, name, some, theme === "events" && FEASTS[key] ? (key === "nativity" ? [FEASTS[key]] : [name, FEASTS[key]]) : [name] /* the feast's name says that event's again */, [`${letter}:${key}`]);
      }
    }
  };
  subjects("people", "p", PEOPLE);
  subjects("events", "e", EVENTS);
  subjects("topics", "t", TOPICS);

  // Whatever is in none of them yet: the whole Bible, mixed.
  const byChance = [...ready].sort((a, b) => chance(a.id) - chance(b.id));
  const rest = byChance.filter((q) => !used.has(q.id));
  if (rest.length && rest.length < LEAST) rest.push(...byChance.filter((q) => used.has(q.id)).slice(0, LENGTH - rest.length)); // too few for a quiz: with some of the others
  const mixed = bilingual("Din toată Biblia", "From the whole Bible");
  const parts = Math.max(1, Math.round(rest.length / LENGTH));
  for (let k = 0; rest.length && k < parts; k++) {
    const some = rest.filter((_, i) => i % parts === k);
    make(`topics-mixed-${k + 1}`, "topics", parts > 1 ? bilingual(`${mixed.ro} (${k + 1})`, `${mixed.en} (${k + 1})`) : mixed, mixed, some, [mixed]);
  }
  // People first in the list, then events, topics and the books of the Bible in their order.
  const shelf = ["people", "events", "topics", "books"];
  return shelf.flatMap((theme) => made.filter((m) => m.quiz.theme === theme));
}

/** One book's questions in quizzes of about LENGTH, cut between chapters where that comes out well. */
function chapters(some: Done[]): Done[][] {
  const parts = Math.max(1, Math.round(some.length / LENGTH));
  const cuts = [0];
  for (let k = 1; k < parts; k++) {
    const ideal = Math.round((k * some.length) / parts);
    let best = ideal;
    for (let d = 0; d <= 3; d++) {
      const at = [ideal - d, ideal + d].find((i) => i > cuts.at(-1)! && i < some.length && place(some[i]!)!.chapter !== place(some[i - 1]!)!.chapter);
      if (at) { best = at; break; }
    }
    cuts.push(best);
  }
  return cuts.map((c, i) => some.slice(c, cuts[i + 1])).filter((p) => p.length);
}
