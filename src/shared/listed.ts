/**
 * The pages about the public quizzes: one for each quiz, and the lists of them. The browser draws them, and the server puts the same words in the page it sends,
 * so that a search, a chat and an assistant read them without running any script: src/worker/listed.ts.
 */
import { addressIn } from "./address";
import { MADE, THEMES } from "./limits";
import type { Quiz } from "./quiz";
import { type Lang, type Text, pick } from "./text";

export type Theme = (typeof THEMES)[number];
export interface Titled { id: string; title: Text; questions: number }
/** The quizzes about one book, person, event or topic; null: about none in particular. */
export interface Group { about: Text | null; quizzes: Titled[] }
export interface Subjects { theme: Theme; quizzes: number; about: Text[] }

/** What anybody may know of a public quiz. Never which option is right, nor the verse or the explanation, which would tell. */
export interface QuizFacts extends Titled {
  description: Text;
  theme?: Theme;
  about?: Text;
  sources: NonNullable<Quiz["source"]>[];
  asks: { text: Text; options: Text[] }[]; // no options where players write the answer: they would be the right ones
  /** In no list: whoever came has its link. Its page then has nothing of its questions. */
  byLink?: true;
  /** How many of its questions are read only in the game: those of ebiblia.pro. */
  kept: number;
  /** Each game of it has other questions. */
  drawn: boolean;
  /** Others about the same, those next to it in the list first. */
  others: Titled[];
}

type Pair = readonly [ro: string, en: string];
const say = (pair: Pair, lang: Lang) => pair[lang === "ro" ? 0 : 1];

/** What the site calls itself. `ro`: its Romanian name, which each domain may have for itself: APP_NAME in src/settings.ts. In English all have the same. */
export const nameIn = (lang: Lang, ro: string) => (lang === "ro" ? ro : "Bible Quiz");
/** What a shared link shows. The name is drawn in it, so a site with another name has another picture, or the one without a name. */
export const sharePicture = (ro: string) => (({ "Concurs Biblic": "/share.png", "Joc Biblic": "/share-joc.png" }) as Record<string, string>)[ro] ?? "/share-plain.png";
/** The first page's title, for a search: the name alone says too little there, and nothing in it is said twice. */
export const homeTitle = (lang: Lang, ro: string) => (lang === "ro" ? `${ro}: ${/^joc/i.test(ro) ? "concursuri" : "jocuri"} cu întrebări din Biblie` : `${nameIn(lang, ro)}: free games with Bible questions`);
export const HOME_LEAD: Pair = ["Jocuri biblice pentru tine și prietenii tăi", "Bible games for you and your friends"];
/** A page's title in the browser and in a search. */
export const titled = (title: string, lang: Lang, ro: string) => `${title} · ${nameIn(lang, ro)}`;

/** The lists: all of them, and those of each theme. */
export const LISTS: Record<Theme | "all", { name: Pair; title: Pair; lead: Pair }> = {
  all: {
    name: ["Toate concursurile", "All quizzes"], title: ["Toate concursurile biblice", "All Bible quizzes"],
    lead: ["Alege o carte a Bibliei, un om, o întâmplare sau o temă, apoi joacă online, cu prietenii sau doar tu.", "Pick a book of the Bible, a person, an event or a topic, then play online, with friends or alone."],
  },
  general: {
    name: ["Generale", "General"], title: ["Concursuri din toată Biblia", "Quizzes on the whole Bible"],
    lead: ["Întrebări alese la întâmplare din toată Biblia, altele la fiecare joc.", "Questions picked at random from the whole Bible, different ones in each game."],
  },
  books: {
    name: ["Cărți ale Bibliei", "Books of the Bible"], title: ["Concursuri pe cărți ale Bibliei", "Quizzes on the books of the Bible"],
    lead: ["Întrebări din cărțile Bibliei, pe capitole, de la Geneza la Apocalipsa.", "Questions from the books of the Bible, chapter by chapter, from Genesis to Revelation."],
  },
  people: {
    name: ["Oameni", "People"], title: ["Concursuri despre oameni din Biblie", "Quizzes about people in the Bible"],
    lead: ["Cât de bine îi cunoști pe Avraam, Moise, David sau Pavel? Alege un om din Biblie și joacă.", "How well do you know Abraham, Moses, David or Paul? Pick a person from the Bible and play."],
  },
  events: {
    name: ["Întâmplări", "Events"], title: ["Concursuri despre întâmplări din Biblie", "Quizzes about events in the Bible"],
    lead: ["De la Creație la călătoriile lui Pavel: alege o întâmplare din Biblie și joacă.", "From the creation to Paul’s journeys: pick an event from the Bible and play."],
  },
  topics: {
    name: ["Teme", "Topics"], title: ["Concursuri pe teme biblice", "Quizzes on Bible topics"],
    lead: ["Minuni, pilde, rugăciune, profeți și multe altele: alege o temă biblică și joacă.", "Miracles, parables, prayer, prophets and many more: pick a Bible topic and play."],
  },
  [MADE]: {
    name: ["De la jucători", "From players"], title: ["Concursuri făcute de jucători", "Quizzes made by players"],
    lead: ["Concursuri biblice pe care jucătorii le-au creat aici din întrebările noastre.", "Bible quizzes that players put together here from our questions."],
  },
};
export const isTheme = (name: string): name is Theme => (THEMES as readonly string[]).includes(name);
export const listAt = (theme: Theme | "all") => (theme === "all" ? "/quizzes" : `/quizzes/${theme}`);
export const inList = (theme: Theme | "all", what: "name" | "title" | "lead", lang: Lang) => say(LISTS[theme][what], lang);

export const PAGE_WORDS = {
  asks: ["Întrebările", "The questions"],
  seeAsks: ["Vezi întrebările", "See the questions"],
  noAnswers: ["Răspunsul corect îl afli doar în joc, după fiecare întrebare.", "You find out the right answer only in the game, after each question."],
  drawn: ["La fiecare joc sunt alte întrebări.", "Each game has different questions."],
  others: ["Alte concursuri", "Other quizzes"],
  source: ["Sursa întrebărilor:", "Where the questions come from:"],
  play: ["Joacă", "Play"],
  about: ["Subiect", "About"],
} as const satisfies Record<string, Pair>;
export const wordIn = (word: keyof typeof PAGE_WORDS, lang: Lang) => say(PAGE_WORDS[word], lang);

const ofMany = (n: number, lang: Lang, one: string, many: string) => `${n.toLocaleString(lang === "ro" ? "ro-RO" : "en-GB")} ${n === 1 ? one : lang === "ro" && n >= 20 && (n % 100 === 0 || n % 100 >= 20) ? `de ${many}` : many}`;
export const questionsIn = (n: number, lang: Lang) => (lang === "ro" ? ofMany(n, lang, "întrebare", "întrebări") : ofMany(n, lang, "question", "questions"));
export const quizzesIn = (n: number, lang: Lang) => (lang === "ro" ? ofMany(n, lang, "concurs", "concursuri") : ofMany(n, lang, "quiz", "quizzes"));
export const keptIn = (n: number, lang: Lang) =>
  lang === "ro" ? `${n === 1 ? "O întrebare este" : `${questionsIn(n, lang)} sunt`} de la ebiblia.pro și ${n === 1 ? "apare" : "apar"} doar în joc.` : `${questionsIn(n, lang)} from ebiblia.pro ${n === 1 ? "is" : "are"} shown only in the game.`;

/** What a ready quiz says it is about, without the number of its questions, which stands beside it. */
export const uncounted = (about: string) => about.replace(/^\d+ (?:de )?(?:întreb[aă]r[ei]|questions?): (?=\S)/, "");
/** The line under its name on its page. A quiz with other questions each time says their number itself. */
export function underTitle({ description, questions, drawn }: Pick<QuizFacts, "description" | "questions" | "drawn">, lang: Lang): string {
  const about = uncounted(pick(description, lang));
  return drawn && about ? about : questionsIn(questions, lang) + (about && ` · ${about}`);
}
/** "David (1): 20 de întrebări biblice". */
export const quizTitle = ({ title, questions }: Titled, lang: Lang) =>
  `${pick(title, lang)}: ${lang === "ro" ? questionsIn(questions, lang) + (questions === 1 ? " biblică" : " biblice") : `${questions.toLocaleString("en-GB")} Bible ${questions === 1 ? "question" : "questions"}`}`;
/** The two lines under it in a search. The quiz's name is in it, as many say the same of themselves. */
export function quizLead(quiz: Pick<QuizFacts, "title" | "description" | "questions">, lang: Lang): string {
  const about = pick(quiz.description, lang).trim(), name = pick(quiz.title, lang);
  const whole = about && !/[.!?…]$/.test(about) ? `${about}.` : about;
  return lang === "ro" ? `Concurs biblic „${name}”. ${whole || `${questionsIn(quiz.questions, lang)}.`} Joacă gratuit, online, cu prietenii sau doar tu.` : `Bible quiz “${name}”. ${whole || `${questionsIn(quiz.questions, lang)}.`} Play for free, online, with friends or alone.`;
}

/** People write these words: none of them is HTML. */
export const safe = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The questions with their options, closed until somebody wants to read them: whoever is about to play may not. */
export const asksClosed = (quiz: Pick<QuizFacts, "asks">, lang: Lang) => (quiz.asks.length ? `<details><summary>${wordIn("seeAsks", lang)}</summary><p class="fine">${wordIn("noAnswers", lang)}</p>${asksOf(quiz, lang)}</details>` : "");
/** A link to each, with how many questions it has. */
export const linksTo = (quizzes: Titled[], lang: Lang) =>
  `<ul class="quiz-links">${quizzes.map((q) => `<li><a href="${addressIn(lang, `/quiz/${q.id}`)}">${safe(pick(q.title, lang) || "…")}</a> <small>${questionsIn(q.questions, lang)}</small></li>`).join("")}</ul>`;
const asksOf = (quiz: Pick<QuizFacts, "asks">, lang: Lang) =>
  `<ol class="quiz-text">${quiz.asks.map((q) => `<li><p>${safe(pick(q.text, lang))}</p>${q.options.length ? `<ul>${q.options.map((o) => `<li>${safe(pick(o, lang))}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ol>`;
export const sourcesOf = (quiz: Pick<QuizFacts, "sources">) => {
  const link = (words: string, to: string) => (/^https?:\/\//.test(to) ? `<a href="${safe(to)}" target="_blank" rel="noopener noreferrer">${safe(words)}</a>` : safe(words));
  return quiz.sources.map(({ name, url, license }) => link(name, url) + (license ? ` (${link(license.name, license.url)})` : "")).join(", ");
};
/** The place of a subject in its theme's list, for a link to it: "/quizzes/books#genesis". */
export const slugOf = (about: Text) => pick(about, "en").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "other";
/** The quizzes of one theme, by what they are about. */
export const groupsOf = (groups: Group[], lang: Lang) =>
  groups.map(({ about, quizzes }) => `<section class="card"${about ? ` id="${slugOf(about)}" tabindex="-1"` : ""}>${about ? `<h2>${safe(pick(about, lang))}</h2>` : ""}${linksTo(quizzes, lang)}</section>`).join("");
/** All themes, each with what its quizzes are about. */
export const themesOf = (all: Subjects[], lang: Lang) =>
  all.map(({ theme, quizzes, about }) => {
    const to = addressIn(lang, listAt(theme));
    return `<section class="card"><h2><a href="${to}">${inList(theme, "name", lang)}</a></h2><p class="fine">${quizzesIn(quizzes, lang)}</p>${about.length ? `<ul class="subject-links">${about.map((a) => `<li><a href="${to}#${slugOf(a)}">${safe(pick(a, lang))}</a></li>`).join("")}</ul>` : ""}</section>`;
  }).join("");
