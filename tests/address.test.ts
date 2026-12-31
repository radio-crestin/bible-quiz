import { expect, test } from "bun:test";
import { addressIn, isEnglish, languageOf, pageOf } from "../src/shared/address";
import { Person, READY, SITE, came } from "./support";

const PAGES = ["/", "/panel", "/panel/abc?check", "/123456", "/123456?team=x_1", "/host/123456", "/screen/123456", "/top/easy-start", "/privacy#ip", "/new-password#key", "/login?client_id=a&sig=b%2Fc", "/english", "/enoch/1"];

test("a page has one address in each language, and either leads back to it", () => {
  for (const page of PAGES) {
    const [ro, en] = [addressIn("ro", page), addressIn("en", page)];
    expect([ro, en]).toEqual([page, `/en${page}`]);
    expect([isEnglish(ro), isEnglish(en)]).toEqual([false, true]);
    for (const from of [ro, en]) expect([pageOf(from), addressIn("ro", from), addressIn("en", from)]).toEqual([page, ro, en]);
  }
  expect([isEnglish("/en"), pageOf("/en"), pageOf("/en?app=en"), addressIn("en", "/en")]).toEqual([true, "/", "/?app=en", "/en/"]);
  expect(pageOf("/en//example.com/x")).toBe("/example.com/x"); // never the address of another site
});

test("who comes without a language gets their own, and a search or a chat the Romanian page that is there", () => {
  const phone = "Mozilla/5.0 (Linux; Android 14; CUBOT KINGKONG) AppleWebKit/537.36";
  const google = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
  expect([["ro-RO", "en"], ["en-US", " ro;q=0.8"], ["en-US"], ["rom"], [""], []].map((l) => languageOf(l, phone))).toEqual(["ro", "ro", "en", "en", "en", "en"]);
  for (const agent of [google, "Mozilla/5.0 (compatible; GPTBot/1.2)", "Claude-User (claude-code/2.1)", "WhatsApp/2.23", "facebookexternalhit/1.1"]) expect(languageOf(["en-US"], agent)).toBe("ro");
});

const read = async (path: string, headers: Record<string, string> = {}) => {
  const page = await fetch(SITE + path, { headers, redirect: "manual" });
  const text = await page.text(), one = (pattern: RegExp) => pattern.exec(text)?.[1];
  return {
    status: page.status, text,
    says: [one(/<html lang="(\w+)"/), one(/<title>([^<]*)</), one(/property="og:title" content="([^"]*)"/), one(/property="og:locale" content="([^"]*)"/), one(/rel="manifest" href="([^"]*)"/)],
    about: [one(/name="description" content="([^"]*)"/), one(/property="og:description" content="([^"]*)"/)],
    others: Object.fromEntries([...text.matchAll(/rel="alternate" hreflang="([\w-]+)" href="([^"]*)"/g)].map((m) => [m[1], m[2]])),
  };
};

test("each page says what it is in the language of its address, and where the other one is", async () => {
  for (const page of ["/panel", "/123456", `/top/${READY}`]) {
    const both = { ro: SITE + page, en: `${SITE}/en${page}`, "x-default": SITE + page };
    const [ro, en] = [await read(page, { "accept-language": "en" }), await read(`/en${page}`, { "accept-language": "ro" })];
    expect([ro.status, ro.others, en.status, en.others]).toEqual([200, both, 200, both]);
    expect(ro.says).toEqual(["ro", "Concurs Biblic", "Concurs Biblic", "ro_RO", "/site.webmanifest"]);
    expect(en.says).toEqual(["en", "Bible Quiz", "Bible Quiz", "en_GB", "/site.en.webmanifest"]);
    for (const said of en.about) expect(said).toStartWith("Answer Bible questions");
    for (const said of ro.about) expect(said).toStartWith("Răspunde la întrebări");
  }
  // The first page is found in a search, so its title says more than the name.
  const [first, english] = [await read("/", { "accept-language": "en" }), await read("/en/", { "accept-language": "ro" })];
  expect([first.says, english.says]).toEqual([["ro", ...Array(2).fill("Concurs Biblic: jocuri cu întrebări din Biblie"), "ro_RO", "/site.webmanifest"], ["en", ...Array(2).fill("Bible Quiz: free games with Bible questions"), "en_GB", "/site.en.webmanifest"]]);
  expect([first.about[0], english.about[0]]).toEqual(["Răspunde la întrebări din Biblie cu prietenii, online sau în fața unui ecran mare.", "Answer Bible questions with friends online or together on a big screen."]);
  expect((await read("/en")).others).toEqual({ ro: `${SITE}/`, en: `${SITE}/en/`, "x-default": `${SITE}/` });
  expect((await read("/en/nothing.png")).status).toBe(404);
});

test("a page that is only text is in the language of its address, with links that stay in it", async () => {
  const en = await read("/en/privacy", { "accept-language": "ro" });
  expect(en.says.slice(0, 3)).toEqual(["en", "Privacy policy · Bible Quiz", "Privacy policy · Bible Quiz"]);
  const ro = await read("/privacy", { "accept-language": "en-US", "user-agent": "Googlebot/2.1" });
  expect(ro.says.slice(0, 3)).toEqual(["ro", "Politica de confidențialitate · Concurs Biblic", "Politica de confidențialitate · Concurs Biblic"]);
  const own = (text: string) => [...text.slice(text.indexOf("<main")).matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]!);
  expect(own(en.text).length).toBeGreaterThan(2);
  expect(own(en.text)).toEqual(own(ro.text).map((page) => `/en${page}`));
});

test("the installed app opens in the language it was installed in, and is one app in both", async () => {
  const [ro, en] = await Promise.all(["/site.webmanifest", "/site.en.webmanifest"].map(async (file) => (await fetch(SITE + file)).json() as Promise<Record<string, string>>));
  expect([ro!.start_url, en!.start_url, ro!.id, en!.id, ro!.scope, en!.scope]).toEqual(["/?app=ro", "/en/?app=en", "/", "/", "/", "/"]);
});

test("the email for a new password leads to the page in its own language", async () => {
  for (const [lang, to] of [["ro", "/new-password#"], ["en", "/en/new-password#"]] as const) {
    const email = `address-${lang}-${crypto.randomUUID()}@example.com`;
    await Person.signedUp("address", email);
    expect((await new Person().send("POST", "/api/forgot", { email, lang })).status).toBe(204);
    const [mail] = await came(email, 1);
    expect(mail!.text_body).toContain(SITE + to);
    expect(mail!.html_body).toContain(`href="${SITE}${to}`);
  }
});
