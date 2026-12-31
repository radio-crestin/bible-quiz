import type { Lang } from "./text";

/** The English pages are the same ones, under /en/. An address without it is the Romanian one, and opens in the language of whoever comes by it. */
const EN = /^\/en(?=[/?#]|$)/;

export const isEnglish = (address: string) => EN.test(address);
/** The page an address leads to, whatever its language: "/en/panel" and "/panel" are "/panel". */
export const pageOf = (address: string) => address.replace(EN, "").replace(/^\/*/, "/");
/** That page's address in a language, with all that follows it: "/panel?check" in English is "/en/panel?check". */
export const addressIn = (lang: Lang, address: string) => (lang === "en" ? "/en" : "") + pageOf(address);

/** Who reads pages for a search or an assistant, or draws a shared link in a chat. They have no language of their own, and take each address for what it is. */
const READERS = /googlebot|google-inspectiontool|bingbot|yandex|duckduckbot|applebot|facebookexternalhit|whatsapp|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-user|claude-searchbot|perplexity|meta-externalagent|mistralai-user|amazonbot|ccbot/i;
/** The language of somebody who comes by an address without one and has chosen none. */
export const languageOf = (languages: readonly string[], agent: string): Lang => (READERS.test(agent) || languages.some((l) => /^ro\b/i.test(l.trim())) ? "ro" : "en");
