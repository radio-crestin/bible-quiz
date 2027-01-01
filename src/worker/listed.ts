/**
 * What a search, a chat and an assistant read of the site: each public quiz and the lists of them, as a page and as Markdown, the sitemap, llms.txt and robots.txt.
 * All of it is asked of the database anew, or checked against it, each time: a quiz that is not public any more is nowhere here from the next request on.
 */
import { sql } from "drizzle-orm";
import { quiz as quizzes } from "../db/schema";
import type { Database } from "../host/db";
import { addressIn } from "../shared/address";
import { EBIBLIA, MADE, THEMES, isEbibliaSite } from "../shared/limits";
import {
  type Group, HOME_LEAD, LISTS, type QuizFacts, type Subjects, type Theme, asksClosed, groupsOf, homeTitle, inList, isTheme, keptIn, linksTo, listAt, nameIn, questionsIn, quizLead, quizTitle, sharePicture, quizzesIn, safe, sourcesOf,
  themesOf, titled, underTitle, wordIn,
} from "../shared/listed";
import { PAPERS, isPaper, paperAsMarkdown, wordsOf as paperWords } from "../shared/papers";
import type { Question, Quiz } from "../shared/quiz";
import { isGeneral } from "../shared/random";
import { type Lang, type Text, pick } from "../shared/text";
import { type About, SITE } from "./head";
import { pictureFor } from "./pictures";
import { type Linked, type QuizCard, Quizzes, Refused } from "./quizzes";

const LANGS: Lang[] = ["ro", "en"];
const PLAIN_PAGES = ["/assistants", "/privacy", "/terms"] as const;

// ---------------------------------------------------------------- what is public now

interface Row { id: string; title: Text; about: Text | null; theme: string | null; questions: number; updatedAt: number }
interface All { mark: string; rows: Row[]; made: Map<string, string> }
const known = new WeakMap<Database, All>(); // each domain has its own

/** All public quizzes, in the order of the list. They are read again only when one of them has changed, came or went, and that is asked each time. */
async function everything(db: Database): Promise<All> {
  // Before the quizzes themselves: a change in between is then seen the next time.
  const [now] = await db.often("their mark", (read) => read.select({ mark: sql<string | null>`md5(string_agg(${quizzes.id} || ' ' || ${quizzes.version} || ' ' || ${quizzes.updatedAt}, ',' ORDER BY ${quizzes.id}))` }).from(quizzes).where(sql`${quizzes.public} = 1`));
  const mark = now?.mark ?? "", last = known.get(db);
  if (last?.mark === mark) return last;
  const rows = await db.often("all public", (read) => read.select({ id: quizzes.id, theme: quizzes.theme, about: quizzes.about, questions: quizzes.questions, updatedAt: quizzes.updatedAt, title: sql<string>`(${quizzes.card}::json -> 'title')::text` })
    .from(quizzes).where(sql`${quizzes.public} = 1`).orderBy(quizzes.position, sql`${quizzes.n} DESC`));
  const all: All = { mark, rows: rows.map((r) => ({ ...r, title: JSON.parse(r.title), about: r.about ? JSON.parse(r.about) : null })), made: new Map() };
  known.set(db, all);
  return all;
}
/** Text made of all of them, written once for each time they change. Few are kept, as their names have the address that was asked for in them. */
function once(all: All, name: string, make: () => string): string {
  const had = all.made.get(name);
  if (had !== undefined) return had;
  return keep(all, name, make());
}
function keep(all: All, name: string, text: string): string {
  if (all.made.size >= 120) all.made.clear(); // more than one site has of them, so that nobody can have them all written again and again
  all.made.set(name, text);
  return text;
}
/** A whole page made of all of them, kept in the same way: to write one takes the server long enough that many at once would hold up the games. */
export async function pageOnce(db: Database, name: string, make: () => Promise<string | null>): Promise<string | null> {
  const all = await everything(db), had = all.made.get(name);
  if (had !== undefined) return had;
  const text = await make(); // read after the mark: never older than it says
  return text === null ? null : keep(all, name, text);
}

const themeOf = (theme: string | null): Theme => (theme && isTheme(theme) ? theme : MADE);
/** What there is of each theme. */
export async function subjects(db: Database): Promise<Subjects[]> {
  const { rows } = await everything(db);
  return THEMES.flatMap((theme) => {
    const its = rows.filter((r) => themeOf(r.theme) === theme);
    return its.length ? [{ theme, quizzes: its.length, about: [...new Map(its.flatMap((r) => (r.about ? [[r.about.ro, r.about] as const] : []))).values()] }] : [];
  });
}
/** The quizzes of one theme; null when it has none. */
export async function groups(db: Database, theme: string): Promise<Group[] | null> {
  if (!isTheme(theme)) return null;
  const by = new Map<string, Group>();
  for (const { id, title, questions, about, theme: its } of (await everything(db)).rows) {
    if (themeOf(its) !== theme) continue;
    const key = about ? about.ro || about.en : "";
    if (!by.has(key)) by.set(key, { about, quizzes: [] });
    by.get(key)!.quizzes.push({ id, title, questions });
  }
  return by.size ? [...by.values()] : null;
}

/** ebiblia.pro lets only our site use its questions, so they stay in the game: whoever reads these pages may keep them. */
const isEbiblia = (q: Question, quiz: Quiz) => [q.source, quiz.source].some((s) => s && (s.name === EBIBLIA.name || /(^|\/\/|\.)ebiblia\.pro\b/i.test(s.url))) || Boolean(q.id?.startsWith("eb-"));
const bare = (text: string) => Bun.hash(text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim());
const theirs = new WeakMap<All, Promise<Set<number | bigint>>>();
/** The words of all their questions. A question keeps no word of where it is from on its way through a table, so in a quiz that somebody made it is known by its own. */
function ebibliaWords(db: Database, all: All) {
  const had = theirs.get(all);
  if (had) return had;
  const words = db.often("ebiblia's words", (read) => read.select({ texts: sql<string>`jsonb_path_query_array(${quizzes.data}::jsonb, '$.slides[*].text')::text` }).from(quizzes).where(sql`${quizzes.id} >= 'eb-' AND ${quizzes.id} < 'eb.' AND ${quizzes.public} = 1`))
    .then((rows) => new Set(rows.flatMap(({ texts }) => (JSON.parse(texts) as Text[]).flatMap((t) => LANGS.flatMap((l) => (t[l] ? [bare(t[l])] : []))))));
  theirs.set(all, words);
  words.catch(() => theirs.delete(all));
  return words;
}
const NEXT = 12;
/** A public quiz as anybody may read it; null for one that is not public, or not there, which look the same. */
export async function factsOf(db: Database, id: string): Promise<(QuizFacts & { updatedAt: number }) | null> {
  const desk = new Quizzes(db, null);
  const [card] = await desk.some([id]);
  if (!card) return null;
  const { theme, about } = card;
  const [whole, like] = await Promise.all([
    desk.toPlay(id).catch((error) => { if (error instanceof Refused) return null; throw error; }), // it went meanwhile
    theme ? desk.list({ theme, about: about?.ro }) : ([] as QuizCard[]),
  ]);
  if (!whole?.public) return null;
  const known = /^(rc|eb)-/.test(id) ? null : await ebibliaWords(db, await everything(db)), isTheirs = (q: Question) => isEbiblia(q, whole.quiz) || LANGS.some((l) => q.text[l] && known?.has(bare(q.text[l])));
  const drawn = isGeneral(id), asks = drawn ? [] : whole.quiz.slides.filter((s) => s.type === "question"), open = asks.filter((q) => !isTheirs(q));
  const sources = card.sources ?? [], kept = asks.length - open.length;
  const at = like.findIndex((q) => q.id === id), rest = like.filter((q) => q.id !== id), from = Math.max(0, Math.min(at - NEXT / 2, rest.length - NEXT));
  return {
    id, title: card.title, description: card.description, questions: card.questions, theme, about, sources: kept && !sources.some((s) => s.name === EBIBLIA.name) ? [...sources, EBIBLIA] : sources, updatedAt: card.updatedAt, drawn, kept,
    asks: open.map(({ text, options, typed }) => ({ text, options: typed ? [] : options.map((o) => o.text) })),
    others: rest.slice(from, from + NEXT).map(({ id, title, questions }) => ({ id, title, questions })),
  };
}
/** The same of a quiz that is in no list, for whoever has its link. */
export const byLink = (quiz: Linked): QuizFacts => ({ ...quiz, byLink: true, sources: [], asks: [], kept: 0, drawn: false, others: [] });
/** The languages that a quiz is named in. A page in the other one would only say the same. */
const langsOf = (title: Text): Lang[] => { const some = LANGS.filter((l) => title[l]); return some.length ? some : ["ro"]; };

// ---------------------------------------------------------------- where it stands

/** Where a page is asked for. `main`: the main site, where this is another domain: the ready quizzes are on all of them, and a search should know one address for each. */
export interface Place { env: Env; home: string }
const mainOf = ({ env }: Place) => (env.MAIN ? { db: env.MAIN.DB, home: env.MAIN.MOVED_TO } : null);
/** A list of ready quizzes is the same on every domain; the one of those that people made is each domain's own. */
const listHome = (place: Place, theme: Theme | "all") => (theme === MADE ? null : mainOf(place))?.home ?? place.home;
async function homeFor(place: Place, id: string): Promise<string> {
  const main = mainOf(place);
  return main && (await new Quizzes(main.db, null).some([id])).length ? main.home : place.home;
}

/** What the site at that address is called: this one, or the main one. */
const calledAt = ({ env, home }: Place, at: string, lang: Lang) => nameIn(lang, (at !== home && env.MAIN ? env.MAIN : env).APP_NAME);
const crumbs = (home: string, lang: Lang, steps: [name: string, page: string][]) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: steps.map(([name, page], i) => ({ "@type": "ListItem", position: i + 1, name, item: home + addressIn(lang, page) })),
});
const band = (title: string, lead: string, lang: Lang, ro: string) => `<header class="top"><a href="${addressIn(lang, "/")}" class="top-logo"><span class="logo"><img src="/logo.svg" alt="" width="40" height="40" /><span>${safe(nameIn(lang, ro))}</span></span></a></header><main><div class="band"><div class="band-in"><div><h1>${safe(title)}</h1><p>${safe(lead)}</p></div></div></div>`;

/** A page that anybody finds: what it says of itself, and its words. Null: there is none, or it is nobody else's business. `reads`: the language of whoever opens it, which its words are in until the script runs. */
export async function pageFor(place: Place, page: string, lang: Lang, reads: Lang): Promise<About | null> {
  const { env, home } = place;
  if (page === "/") {
    // The most asked for of all pages, so it asks the database for nothing: the ready quizzes have these themes in any case.
    const { about } = SITE[lang], themes = THEMES.filter((theme) => theme !== MADE).map((theme) => `<li><a href="${addressIn(reads, listAt(theme))}">${inList(theme, "title", reads)}</a></li>`).join("");
    const words = `<main><div class="band home-band"><section class="hero"><div class="hero-says"><h1>${HOME_LEAD[reads === "ro" ? 0 : 1]}</h1><p>${SITE[reads].about}</p></div></section></div><div class="home"><h2><a href="${addressIn(reads, "/quizzes")}">${inList("all", "name", reads)}</a></h2><ul class="subject-links">${themes}</ul>${isEbibliaSite(env.SITE) ? "" : `<p>${PLAIN_PAGES.map((p) => `<a href="${addressIn(reads, p)}">${PAPERS[p].title[reads === "ro" ? 0 : 1]}</a>`).join(" · ")}</p>`}</div></main>`;
    return {
      title: homeTitle(lang, env.APP_NAME), lead: about, look: "page", words,
      facts: [{ "@context": "https://schema.org", "@type": "WebSite", name: nameIn(lang, env.APP_NAME), alternateName: nameIn(other(lang), env.APP_NAME), url: home + addressIn(lang, "/"), inLanguage: LANGS, description: about, publisher: { "@type": "Organization", name: env.CONTROLLER } }],
    };
  }
  const theme = page === "/quizzes" ? "all" : /^\/quizzes\/([a-z]+)$/.exec(page)?.[1];
  if (theme) {
    const given = theme === "all" ? await subjects(env.DB) : await groups(env.DB, theme);
    if (!given) return null;
    const list = theme as Theme | "all", [title, lead] = [inList(list, "title", lang), inList(list, "lead", lang)];
    const words = theme === "all" ? themesOf(given as Subjects[], reads) : groupsOf(given as Group[], reads);
    return {
      title: titled(title, lang, env.APP_NAME), lead, look: "page", home: listHome(place, theme as Theme | "all"), given: { page, what: given },
      words: `${band(inList(list, "title", reads), inList(list, "lead", reads), reads, env.APP_NAME)}<div class="page-in listed">${words}</div></main>`,
      facts: [crumbs(listHome(place, theme as Theme | "all"), lang, [[calledAt(place, listHome(place, theme as Theme | "all"), lang), "/"], [inList("all", "name", lang), "/quizzes"], ...(list === "all" ? [] : [[inList(list, "name", lang), page] as [string, string]])])],
    };
  }
  const id = /^\/quiz\/([\w-]+)$/.exec(page)?.[1];
  const quiz = id && (await factsOf(env.DB, id));
  if (!quiz) {
    const linked = id ? await new Quizzes(env.DB, null).linked(id) : null;
    if (!linked) return null;
    const given = byLink(linked);
    return {
      title: titled(quizTitle(given, lang), lang, env.APP_NAME), lead: quizLead(given, lang), look: "page", langs: langsOf(given.title), byLink: true, given: { page, what: given },
      words: `${band(pick(given.title, reads), underTitle(given, reads), reads, env.APP_NAME)}</main>`,
    };
  }
  const { updatedAt, ...given } = quiz, at = await homeFor(place, quiz.id), langs = langsOf(quiz.title), name = pick(quiz.title, lang), lead = quizLead(quiz, lang), its = quiz.theme ?? MADE, drawn = pictureFor(quiz.id), picture = drawn ? { src: at + drawn, alt: name } : undefined;
  return {
    title: titled(quizTitle(quiz, lang), lang, env.APP_NAME), lead, look: "page", home: at, langs, picture, given: { page, what: given },
    words: `${band(pick(quiz.title, reads), underTitle(quiz, reads), reads, env.APP_NAME)}<div class="page-in quiz-page">${detailsOf(isEbibliaSite(env.SITE) ? { ...quiz, sources: [] } : quiz, reads)}</div></main>`,
    facts: [
      {
        "@context": "https://schema.org", "@type": "Quiz", name, description: lead, url: at + addressIn(langs.includes(lang) ? lang : langs[0]!, page), inLanguage: langs, image: picture?.src ?? at + sharePicture(env.APP_NAME),
        isAccessibleForFree: true, ...(updatedAt && { dateModified: new Date(updatedAt).toISOString() }), ...(quiz.about && { about: { "@type": "Thing", name: pick(quiz.about, lang) } }),
        ...(quiz.sources.length && { isBasedOn: quiz.sources.filter((s) => s.url).map((s) => s.url) }), ...(quiz.sources.length === 1 && quiz.sources[0]!.license?.url && { license: quiz.sources[0]!.license.url }),
        publisher: { "@type": "Organization", name: env.CONTROLLER, url: home },
      },
      crumbs(at, lang, [[calledAt(place, at, lang), "/"], [inList("all", "name", lang), "/quizzes"], [inList(its, "name", lang), listAt(its)], [name, page]]),
    ],
  };
}
/** What the page of a quiz says besides the ways to play it. The browser draws the same: src/client/pages/quiz.tsx. */
function detailsOf(quiz: QuizFacts, lang: Lang): string {
  const { kept, drawn, others, sources, theme = MADE } = quiz;
  const drawing = pictureFor(quiz.id);
  return (drawing ? `<section class="card quiz-play"><img class="picture" src="${drawing}" alt="" width="768" height="512" /></section>` : "")
    + `<section class="card quiz-asks">${drawn ? `<p>${wordIn("drawn", lang)}</p>` : ""}${asksClosed(quiz, lang)}${kept ? `<p>${keptIn(kept, lang)}</p>` : ""}${sources.length ? `<p class="fine">${wordIn("source", lang)} ${sourcesOf(quiz)}</p>` : ""}</section>`
    + `<section class="card"><h2>${wordIn("others", lang)}</h2>${others.length ? linksTo(others, lang) : ""}<p><a href="${addressIn(lang, listAt(theme))}">${inList(theme, "title", lang)}</a></p></section>`;
}

// ---------------------------------------------------------------- as Markdown

/** Words that people wrote, on one line, with nothing in them that Markdown would take for its own. */
const plain = (text: string) => text.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>#|~]/g, "\\$&");
const link = (words: string, to: string) => `[${plain(words)}](${to.replace(/[()\s]/g, encodeURIComponent)})`;
const md = (home: string, lang: Lang, page: string) => `${home}${addressIn(lang, page === "/" ? "/index" : page)}.md`;
const linkList = (home: string, lang: Lang, some: { id: string; title: Text; questions: number }[]) => some.map((q) => `- ${link(pick(q.title, lang), md(home, lang, `/quiz/${q.id}`))}: ${questionsIn(q.questions, lang)}`).join("\n");
const other = (lang: Lang): Lang => (lang === "ro" ? "en" : "ro");
const OTHER = { ro: "În engleză", en: "In Romanian" };

/** The same page as Markdown, for an assistant. `main`: the address of the page itself that a search should know. */
export async function markdownFor(place: Place, page: string, lang: Lang): Promise<{ text: string; main: string } | null> {
  const { env, home } = place, ro = lang === "ro", web = (at: string) => home + addressIn(lang, at);
  const head = (title: string, lead: string, links = [`- ${ro ? "Pagina" : "The page"}: ${web(page)}`]) => `# ${plain(title)}\n\n> ${plain(lead)}\n\n${[...links, `- ${OTHER[lang]}: ${md(home, other(lang), page)}`].join("\n")}\n`;
  if (page === "/") {
    const all = await subjects(env.DB);
    const text = [
      head(nameIn(lang, env.APP_NAME), SITE[lang].about),
      `## ${inList("all", "name", lang)}\n\n${all.map(({ theme, quizzes }) => `- ${link(inList(theme, "title", lang), md(home, lang, listAt(theme)))}: ${quizzesIn(quizzes, lang)}`).join("\n")}\n`,
      `## ${ro ? "Alte pagini" : "Other pages"}\n\n${PLAIN_PAGES.map((p) => `- ${link(PAPERS[p].title[ro ? 0 : 1], md(home, lang, p))}`).join("\n")}\n- [llms.txt](${home}/llms.txt)\n`,
    ].join("\n");
    return { text, main: web("/") };
  }
  if (isPaper(page)) return { text: `${head(PAPERS[page].title[ro ? 0 : 1], PAPERS[page].lead[ro ? 0 : 1])}\n${page === "/assistants" ? `MCP: \`${home}/mcp\`\n\n` : ""}${paperAsMarkdown(paperWords(PAPERS[page], lang, { name: env.APP_NAME, site: home, controller: env.CONTROLLER, contact: env.CONTACT }), web(page))}`, main: web(page) };
  const theme = page === "/quizzes" ? "all" : /^\/quizzes\/([a-z]+)$/.exec(page)?.[1];
  if (theme) {
    const all = await everything(env.DB), some = theme === "all" ? [] : await groups(env.DB, theme), each = await subjects(env.DB);
    if (!some) return null;
    const list = theme as Theme | "all";
    const text = once(all, `md ${home} ${lang} ${page}`, () => `${head(inList(list, "title", lang), inList(list, "lead", lang))}\n${theme === "all"
      ? `${each.map((s) => `- ${link(inList(s.theme, "title", lang), md(home, lang, listAt(s.theme)))}: ${quizzesIn(s.quizzes, lang)}${s.about.length ? `. ${s.about.map((a) => plain(pick(a, lang))).join(", ")}` : ""}`).join("\n")}\n`
      : some.map(({ about, quizzes }) => `${about ? `## ${plain(pick(about, lang))}\n\n` : ""}${linkList(home, lang, quizzes)}\n`).join("\n")}`);
    return { text, main: listHome(place, list) + addressIn(lang, page) };
  }
  const id = /^\/quiz\/([\w-]+)$/.exec(page)?.[1], quiz = id && (await factsOf(env.DB, id));
  if (!quiz) return null;
  const its = quiz.theme ?? MADE, langs = langsOf(quiz.title);
  const text = [
    head(pick(quiz.title, lang), pick(quiz.description, lang) || questionsIn(quiz.questions, lang), [
      `- ${wordIn("play", lang)}: ${web(page)}`, `- ${wordIn("about", lang)}: ${link(inList(its, "name", lang), md(home, lang, listAt(its)))}${quiz.about ? `, ${plain(pick(quiz.about, lang))}` : ""}`,
      ...(quiz.sources.length ? [`- ${wordIn("source", lang)} ${quiz.sources.map(({ name, url, license }) => (url ? link(name, url) : plain(name)) + (license ? ` (${license.url ? link(license.name, license.url) : plain(license.name)})` : "")).join(", ")}`] : []),
    ]),
    `## ${wordIn("asks", lang)}\n\n${[
      quiz.drawn && wordIn("drawn", lang), quiz.asks.length > 0 && wordIn("noAnswers", lang),
      quiz.asks.map((q, i) => `${i + 1}. ${[plain(pick(q.text, lang)), ...q.options.map((o) => `   - ${plain(pick(o, lang))}`)].join("\n")}`).join("\n"),
      quiz.kept > 0 && keptIn(quiz.kept, lang),
    ].filter(Boolean).join("\n\n")}\n`,
    ...(quiz.others.length ? [`## ${wordIn("others", lang)}\n\n${linkList(home, lang, quiz.others)}\n`] : []),
  ].join("\n");
  return { text, main: (await homeFor(place, quiz.id)) + addressIn(langs.includes(lang) ? lang : langs[0]!, page) };
}

// ---------------------------------------------------------------- for the whole site

/** What the site is and where everything stands, for an assistant: https://llmstxt.org. In English, as they are, with the ways into both languages. */
export async function llmsTxt({ env, home }: Place): Promise<string> {
  const all = await subjects(env.DB), count = all.reduce((n, s) => n + s.quizzes, 0);
  const both = (page: string, name: string, more = "") => `- [${name}](${md(home, "en", page)})${more && `: ${more}`} ([in Romanian](${md(home, "ro", page)}))`;
  return `# ${nameIn("en", env.APP_NAME)} (${plain(env.APP_NAME)})

> A free live game with Bible questions, in Romanian and English: one screen and everybody's phones, online with other people, or alone in the browser. It has ${count.toLocaleString("en-GB")} public quizzes. Playing needs no account and no app.

- Every page is in Romanian at its address and in English under /en/, and each one listed here is also Markdown: its address with .md after it.
- A quiz is played on its page, ${home}/en/quiz/<id>. That page has its questions and options, but not which answer is right: people find that out in the game.
- To join a game that is already going on, people open ${home}/en/ and type its six-digit code.
- Most questions are from Resurse Creștine (CC BY-NC-SA 3.0: name them with a link, not for money, the same licence). Each quiz names its source.

## Public quizzes

${both("/quizzes", LISTS.all.title[1], "what each list has in it")}
${all.map((s) => both(listAt(s.theme), LISTS[s.theme].title[1], quizzesIn(s.quizzes, "en"))).join("\n")}

## For assistants

- [Tools (MCP)](${home}/mcp): search the public quizzes and questions, and make quizzes for a person who connects their account
${both("/assistants", PAPERS["/assistants"].title[1], "how a person connects ChatGPT, Claude or another assistant")}

## About the site

${both("/", "First page")}
${both("/privacy", PAPERS["/privacy"].title[1])}
${both("/terms", PAPERS["/terms"].title[1])}
- [Sitemap](${home}/sitemap.xml): every public page
`;
}

/** Everything may be read but what the tools and other programs ask for. The pages themselves ask at another address, which a search needs to see them as people do. */
export const robotsTxt = (home: string, trial = false) => `User-agent: *\nDisallow: /api/\n${trial ? "" : `\nSitemap: ${home}/sitemap.xml\n`}`;

const xml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Every page that a search may show, in both languages. At another domain without the ready quizzes and the lists of them, whose address is at the main one. */
export async function sitemap(place: Place): Promise<string> {
  const { env, home } = place, main = mainOf(place), all = await everything(env.DB), there = main && (await everything(main.db));
  return once(all, `sitemap ${home} ${there?.mark}`, () => {
    const taken = new Set(there?.rows.map((r) => r.id)), own = all.rows.filter((r) => !taken.has(r.id));
    const last = (rows: Row[]) => rows.reduce((n, r) => Math.max(n, r.updatedAt), 0);
    const url = (page: string, langs: Lang[], at = 0) => langs.map((l) => `<url><loc>${xml(home + addressIn(l, page))}</loc>${at ? `<lastmod>${new Date(at).toISOString()}</lastmod>` : ""}</url>\n`).join("");
    const themes = main ? [] : THEMES.map((theme) => ({ theme, rows: all.rows.filter((r) => themeOf(r.theme) === theme) })).filter(({ rows }) => rows.length);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
      url("/", LANGS), ...(main ? [] : [url("/quizzes", LANGS, last(all.rows))]), ...themes.map(({ theme, rows }) => url(listAt(theme), LANGS, last(rows))),
      ...PLAIN_PAGES.map((p) => url(p, LANGS)), ...own.map((r) => url(`/quiz/${r.id}`, langsOf(r.title), r.updatedAt)),
    ].join("")}</urlset>\n`;
  });
}
