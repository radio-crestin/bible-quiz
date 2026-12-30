import { addressIn } from "../shared/address";
import type { Lang } from "../shared/text";

/** The site's name, and what it is, as index.html says it in Romanian. */
const SITE = {
  ro: { name: "Concurs Biblic", about: "Concurs biblic în direct: cu toată sala pe un ecran mare, cu prietenii sau online.", locale: "ro_RO", app: "/site.webmanifest" },
  en: { name: "Bible Quiz", about: "A live Bible quiz: with the whole room on a big screen, with friends or online.", locale: "en_GB", app: "/site.en.webmanifest" },
};

/**
 * What a page says about itself before its script runs: to a search, and to a chat where its link is shared.
 * `home`: the site's own address. `about`: what this page is, where it is more than the site.
 */
export function headIn(lang: Lang, home: string, page: string, about?: { title: string; lead: string }): HTMLRewriter {
  const { name, about: site, locale, app } = SITE[lang];
  const [title, lead] = about ? [`${about.title} · ${name}`, about.lead] : [name, site];
  const say = (attribute: string, what: string) => ({ element: (e: HTMLRewriterTypes.Element) => void e.setAttribute(attribute, what) });
  const at = (l: Lang) => (home + addressIn(l, page)).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  // The two addresses are one page in two languages; who reads another language gets the one that asks their browser.
  const both = [["ro", at("ro")], ["en", at("en")], ["x-default", at("ro")]].map(([l, to]) => `<link rel="alternate" hreflang="${l}" href="${to}" />`).join("");
  return new HTMLRewriter()
    .on("html", say("lang", lang))
    .on("title", { element: (e) => void e.setInnerContent(title!) })
    .on('meta[name="description"], meta[property="og:description"]', say("content", lead!))
    .on('meta[property="og:title"]', say("content", title!))
    .on('meta[property="og:locale"]', say("content", locale))
    .on('meta[name="apple-mobile-web-app-title"]', say("content", name))
    .on('link[rel="manifest"]', say("href", app))
    // Whoever draws a shared link wants the picture's whole address, which the file cannot know.
    .on('meta[property="og:image"]', { element: (e) => void e.setAttribute("content", new URL(e.getAttribute("content")!, home).href) })
    .on("head", { element: (e) => void e.append(both, { html: true }) });
}
