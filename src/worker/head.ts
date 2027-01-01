import { addressIn } from "../shared/address";
import { nameIn, sharePicture } from "../shared/listed";
import type { Lang } from "../shared/text";

/** What the site is, as index.html says it in Romanian. */
export const SITE = {
  ro: { about: "Răspunde la întrebări din Biblie cu prietenii, online sau în fața unui ecran mare.", locale: "ro_RO", app: "/site.webmanifest" },
  en: { about: "Answer Bible questions with friends online or together on a big screen.", locale: "en_GB", app: "/site.en.webmanifest" },
};

/** What a page is, where it is more than the site: one that a search may show. */
export interface About {
  title: string;
  lead: string;
  /** Its words as HTML, there before any script has run, and what they stand on: main.tsx. */
  words?: string;
  look?: "page";
  /** The site whose address of this page a search should know, where it is not this one. */
  home?: string;
  /** The languages it is in, when not in both. */
  langs?: Lang[];
  picture?: { src: string; alt: string };
  /** Only for whoever has its link: it says to a chat what it is, and to a search nothing. */
  byLink?: true;
  /** What it is, in the words of schema.org. */
  facts?: object[];
  /** What the script would ask for first, so that it draws the page at once: src/client/listed.ts. */
  given?: unknown;
}

/** In a script's place in a page, where "<" could end it. */
const asJson = (what: unknown) => JSON.stringify(what).replace(/</g, "\\u003c");

/**
 * What a page says about itself before its script runs: to a search, and to a chat where its link is shared.
 * `ro`: the site's name in Romanian, which the script takes from the page: src/client/words.ts. `home`: its own address. `about`: what this page is; without it, it is nobody's to find.
 */
export function headIn(lang: Lang, ro: string, home: string, page: string, about?: About, address = lang): HTMLRewriter {
  const { about: site, locale, app } = SITE[lang], name = nameIn(lang, ro);
  const { title = name, lead = site, langs = ["ro", "en"], picture } = about ?? {};
  const say = (attribute: string, what: string) => ({ element: (e: HTMLRewriterTypes.Element) => void e.setAttribute(attribute, what) });
  const quoted = (to: string) => to.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const at = (l: Lang) => quoted((about?.home ?? home) + addressIn(l, page)), main = at(langs.includes(address) ? address : langs[0]!);
  // The two addresses are one page in two languages; who reads another language gets the one that asks their browser.
  const both = [...langs.map((l) => [l, at(l)]), ["x-default", at(langs[0]!)]].map(([l, to]) => `<link rel="alternate" hreflang="${l}" href="${to}" />`).join("");
  const found = about && !about.byLink && `<link rel="canonical" href="${main}" /><meta property="og:url" content="${main}" /><meta property="og:site_name" content="${quoted(name)}" />`
    + `<link rel="alternate" type="text/markdown" href="${quoted(`${home}${addressIn(address, page === "/" ? "/index" : page)}`)}.md" /><link rel="describedby" type="text/markdown" href="/llms.txt" />`
    + (about.facts ?? []).map((what) => `<script type="application/ld+json">${asJson(what)}</script>`).join("") + (picture ? `<meta property="og:image:alt" content="${quoted(picture.alt)}" />` : "");
  const rewriter = new HTMLRewriter()
    .on("html", say("lang", lang))
    .on("html", say("data-name", ro))
    .on("title", { element: (e) => void e.setInnerContent(title) })
    .on('meta[name="description"], meta[property="og:description"]', say("content", lead))
    .on('meta[property="og:title"]', say("content", title))
    .on('meta[property="og:locale"]', say("content", locale))
    .on('meta[name="apple-mobile-web-app-title"]', say("content", name))
    .on('link[rel="manifest"]', say("href", app))
    // Whoever draws a shared link wants the picture's whole address, which the file cannot know.
    .on('meta[property="og:image"]', { element: (e) => void e.setAttribute("content", picture?.src ?? home + sharePicture(ro)) })
    .on("head", { element: (e) => void e.append(both + (found || ""), { html: true }) });
  if (picture) rewriter.on('meta[property="og:image:width"]', say("content", "768")).on('meta[property="og:image:height"]', say("content", "512"));
  if (about?.look) rewriter.on("body", say("class", about.look));
  if (about?.words) rewriter.on("#app", { element: (e) => void e.setInnerContent(about.words!, { html: true }) });
  if (about?.given) rewriter.on("body", { element: (e) => void e.append(`<script type="application/json" id="given">${asJson(about.given)}</script>`, { html: true }) });
  return rewriter;
}
