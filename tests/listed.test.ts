/** What a search and an assistant read: the public quizzes' own pages, the lists, Markdown, the sitemap, llms.txt. */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { quizLead, quizTitle, safe } from "../src/shared/listed";
import { paperAsMarkdown } from "../src/shared/papers";
import { fromTables, toTable } from "../src/shared/table";
import { pageOnce } from "../src/worker/listed";
import { Person, READY, SITE, database, sql } from "./support";

setDefaultTimeout(60_000);

const word = () => `z${crypto.randomUUID().replace(/[^a-z]/g, "")}${crypto.randomUUID().replace(/[^a-z]/g, "")}`;
const t = (s: string) => ({ ro: s, en: s });
const ask = (text: string, more: object = {}, right = 0) => ({ type: "question", text: t(text), options: ["Unu", "Doi", "Trei"].map((o, i) => ({ text: t(`${text} ${o}`), correct: i === right })), ...more });
const quizOf = (title: string, slides: object[], more: object = {}) => ({ format: "bible-quiz/1", title: t(title), description: t(`Despre ${title}`), slides, ...more });
/** Each reader comes from an address of their own, as a search does from many. */
const get = async (path: string, headers: Record<string, string> = {}, site = SITE) => {
  const answer = await fetch(site + path, { headers: { "cf-connecting-ip": new Person().address, "user-agent": "Googlebot/2.1", ...headers }, redirect: "manual" });
  return { status: answer.status, headers: answer.headers, text: await answer.text() };
};
const make = async (person: Person, quiz: object): Promise<string> => {
  const { status, body } = await person.send("POST", "/api/quizzes", quiz);
  expect(status).toBe(201);
  return body.id;
};
const open = (id: string, on = 1) => sql(`UPDATE quiz SET public = ${on}, share = NULL WHERE id = '${id}'`);
const pagesOf = (id: string) => [`/quiz/${id}`, `/en/quiz/${id}`, `/quiz/${id}.md`, `/en/quiz/${id}.md`, `/api/quizzes/${id}/page`];
const LISTS = ["/", "/en/", "/index.md", "/quizzes", "/quizzes.md", "/en/quizzes.md", "/quizzes/made", "/quizzes/made.md", "/en/quizzes/made", "/llms.txt", "/sitemap.xml", "/robots.txt", "/api/listed", "/api/listed/made"];
/** Where something of a quiz is told: its id or its words. */
const toldIn = async (id: string, words: string) => (await Promise.all([...LISTS, ...pagesOf(id)].map(async (path) => [path, await get(path)] as const)))
  .filter(([path, { status, text }]) => (pagesOf(id).includes(path) ? status !== 404 || text.includes(words) : text.includes(words) || text.includes(id))).map(([path]) => path);
const one = (text: string, pattern: RegExp) => pattern.exec(text)?.[1];

describe("a quiz that is not public is nowhere", () => {
  test("private, waiting, refused: not a word of it, and its address answers as one that never was", async () => {
    const ana = await Person.signedUp("ana"), title = word(), id = await make(ana, quizOf(title, [ask(title)]));
    const nobody = crypto.randomUUID(), same = (text: string, its: string) => text.replaceAll(its, "ID");
    for (const share of ["NULL", "'no'", "'waiting'", "'refused'"]) {
      await sql(`UPDATE quiz SET share = ${share} WHERE id = '${id}'`);
      expect(await toldIn(id, title), share).toEqual([]);
      for (const [i, path] of pagesOf(id).entries()) {
        const [its, none] = [await get(path), await get(pagesOf(nobody)[i]!)];
        expect([its.status, same(its.text, id), its.headers.get("x-robots-tag")], path).toEqual([404, same(none.text, nobody), none.headers.get("x-robots-tag")]);
      }
      expect((await ana.send("GET", `/quiz/${id}.md`)).status).toBe(404); // for its maker too: these are for everybody
    }
  });

  test("once public it is in all of them, and gone from all at the next request, whichever way it goes", async () => {
    const ana = await Person.signedUp("ana"), title = word(), quiz = quizOf(title, [ask(title)]), id = await make(ana, quiz);
    const there = ["/quizzes/made", "/quizzes/made.md", "/en/quizzes/made", "/sitemap.xml", "/api/listed/made", ...pagesOf(id)];
    const goes: [string, () => Promise<unknown>][] = [
      ["taken back by its maker", async () => expect((await ana.send("PUT", `/api/quizzes/${id}/share`, false)).status).toBe(200)],
      ["changed by its maker", async () => {
        const { body } = await ana.send("GET", `/api/quizzes/${id}`);
        expect((await ana.send("PUT", `/api/quizzes/${id}`, { version: body.version, quiz: { ...body.quiz, autoAdvance: !body.quiz.autoAdvance } })).body.public).toBe(false);
      }],
      ["taken off by the owner", () => open(id, 0)],
      ["deleted", async () => expect((await ana.send("DELETE", `/api/quizzes/${id}`)).status).toBe(204)],
    ];
    for (const [how, go] of goes) {
      await open(id);
      expect((await toldIn(id, title)).sort(), how).toEqual([...there].sort());
      await go();
      expect(await toldIn(id, title), how).toEqual([]);
    }
  });
});

test("a list's page is written once, however many ask for it, and anew when a public quiz changes", async () => {
  const id = await make(await Person.signedUp("ana"), quizOf(word(), [ask("Cine?")])), name = word();
  let written = 0;
  const read = () => pageOnce(database, name, async () => `${++written}`);
  await open(id);
  expect([await read(), await read(), await read()]).toEqual(["1", "1", "1"]);
  await open(id, 0);
  expect([await read(), await read()]).toEqual(["2", "2"]);
  // What isn't there is not kept: anybody can make up an address.
  expect([await pageOnce(database, word(), async () => null), await read()]).toEqual([null, "2"]);
});

describe("what a quiz's page tells", () => {
  test("the questions and their options, and nothing that says which is right", async () => {
    const ana = await Person.signedUp("ana"), title = word(), [verse, why] = [word(), word()], more = { id: crypto.randomUUID(), reference: t(verse), explanation: t(why) };
    const seen: string[][] = [];
    for (const right of [0, 1, 2]) {
      const id = await make(ana, quizOf(title, [ask(title, more, right)]));
      await open(id);
      const pages = (await Promise.all(pagesOf(id).map((path) => get(path)))).map(({ text }) => text);
      for (const page of pages) {
        for (const option of ["Unu", "Doi", "Trei"]) expect(page).toContain(`${title} ${option}`);
        for (const secret of [verse, why, '"correct"']) expect(page).not.toContain(secret);
      }
      seen.push(pages.map((page) => page.replaceAll(id, "ID").replace(/"dateModified":"[^"]*"/, "").replace(/<(script|link)[^>]+(src|href)="\/assets[^>]*>/g, "").replace(/[^]*?<ul class="quiz-links">|## (Alte concursuri|Other quizzes)[^]*/g, "")));
      await open(id, 0);
    }
    // Where players write the answer there is nothing to choose from: the right one is told by none of the pages.
    const typed = [word(), word(), word()], id = await make(ana, quizOf(title, [{ ...ask(title, more), typed: "text", options: typed.slice(0, 2).map((o) => ({ text: t(o) })) }, { type: "question", typed: "number", text: t(`${title} câți`), options: [{ text: t("73915") }] }]));
    await open(id);
    for (const path of pagesOf(id)) {
      const { status, text } = await get(path);
      expect([status, text.includes(`${title} câți`)], path).toEqual([200, true]);
      for (const secret of [...typed, verse, why, "73915"]) expect(text, path).not.toContain(secret);
    }
    await open(id, 0);
    expect(seen[1]).toEqual(seen[0]!); // another right answer, and not a letter is different
    expect(seen[2]).toEqual(seen[0]!);
  });

  test("a question of ebiblia.pro is only counted, however it is known to be theirs", async () => {
    const ana = await Person.signedUp("ana"), title = word(), theirs = [word(), word(), word()], ours = word();
    const source = { name: "ebiblia.pro", url: "https://ebiblia.pro/#quiz" };
    const mixed = await make(ana, quizOf(title, [ask(theirs[0]!, { source }), ask(ours), ask(theirs[1]!, { id: "eb-12-3" }), ask(theirs[2]!, { source: { name: "Alt nume", url: "https://www.ebiblia.pro/x" } })]));
    const whole = await make(ana, quizOf(title, [ask(theirs[0]!)], { source }));
    for (const [id, kept, open_] of [[mixed, 3, 1], [whole, 1, 0]] as const) {
      await open(id);
      const pages = await Promise.all(pagesOf(id).map((path) => get(path)));
      for (const { status, text } of pages) {
        expect(status).toBe(200);
        for (const secret of theirs) expect(text).not.toContain(secret);
        expect(text.includes(ours)).toBe(id === mixed);
      }
      const facts = JSON.parse(pages.at(-1)!.text);
      expect([facts.kept, facts.asks.length]).toEqual([kept, open_]);
      expect(pages[2]!.text).toContain("ebiblia.pro");
      await open(id, 0);
    }
  });

  test("a question of ebiblia.pro stays unread in a quiz that was a table in between, which has room for one source", async () => {
    const [{ data }] = await sql(`SELECT data FROM quiz WHERE id = '${READY}'`), ready = JSON.parse(data), theirs = word(), ours = word(), at = `eb-${word()}`;
    const mine = ask(theirs, { id: `${at}-1` }), site = { name: "ebiblia.pro", url: "https://ebiblia.pro/#quiz" };
    await sql(`INSERT INTO quiz (id, public, position, questions, data, created_at, updated_at) VALUES ('${at}', 1, 9000, 1, '${JSON.stringify(quizOf(word(), [mine], { source: site }))}', 0, 0)`);
    try {
      const ana = await Person.signedUp("ana"), mixed = await make(ana, quizOf(word(), [ask(ours, { source: ready.source }), { ...mine, source: site }]));
      const rows = toTable((await ana.send("GET", `/api/quizzes/${mixed}`)).body.quiz, "en").rows.map((cells, i) => ({ n: i + 1, cells: cells.map((cell) => String(cell ?? "")) }));
      const id = await make(ana, JSON.parse(JSON.stringify(fromTables([rows])!.quiz)));
      await open(id);
      const pages = await Promise.all(pagesOf(id).map((path) => get(path)));
      await open(id, 0);
      expect(pages.map(({ status, text }) => [status, text.includes(ours), text.includes(theirs)])).toEqual(pages.map(() => [200, true, false]));
    } finally {
      await sql(`DELETE FROM quiz WHERE id = '${at}'`);
    }
  });

  test("a general quiz, whose questions are others each time, names none", async () => {
    const facts = JSON.parse((await get("/api/quizzes/rc-general-quick/page")).text);
    expect([facts.drawn, facts.asks, facts.kept]).toEqual([true, [], 0]);
    expect((await get("/en/quiz/rc-general-quick.md")).text).toContain("Each game has different questions.");
  });

  test("what people write stays words: it opens no tag, ends no script, and makes no link in Markdown", async () => {
    const ana = await Person.signedUp("ana"), bad = `</script><img src=x onerror=alert(1)>"&[a](http://x.example)`;
    const id = await make(ana, quizOf(bad, [ask(bad.slice(0, 60))]));
    await open(id);
    for (const path of [`/quiz/${id}`, "/quizzes/made"]) {
      const { text } = await get(path);
      expect(text).toContain("&#60;img");
      expect(text.replace(/="[^"]*"/g, "")).not.toContain("<img src=x"); // between the quotes of an attribute it is only words, and no quote of theirs ends one
      for (const [, json] of text.matchAll(/<script type="application\/(?:ld\+)?json"[^>]*>([^]*?)<\/script>/g)) expect(() => JSON.parse(json!)).not.toThrow();
    }
    for (const path of [`/quiz/${id}.md`, "/quizzes/made.md"]) {
      const { text } = await get(path);
      expect(text).toContain("\\[a\\](http://x.example)");
      expect(text).not.toMatch(/(^|[^\\])<img/);
    }
    await open(id, 0);
  });
});

describe("a search", () => {
  test("the sitemap has every public quiz once in each language, and each page in it is there, names itself, and leads to its other language", async () => {
    const [{ text, headers }, ids] = [await get("/sitemap.xml"), await sql("SELECT id FROM quiz WHERE public = 1")];
    expect(headers.get("content-type")).toStartWith("application/xml");
    const all = [...text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
    expect(new Set(all).size).toBe(all.length);
    expect(all.filter((url) => url.includes("/quiz/")).length).toBeGreaterThanOrEqual(ids.length); // one named in a single language has one page
    for (const { id } of ids) expect(all).toContain(`${SITE}/quiz/${id}`);
    // Every page that is no quiz's, and some of those.
    const some = [...all.filter((url) => !url.includes("/quiz/")), ...all.filter((url) => url.includes("/quiz/rc-")).filter((_, i) => i % 61 === 0)];
    const said = await Promise.all(some.map(async (url) => {
      const { status, text, headers } = await get(url.slice(SITE.length));
      expect([url, status, headers.get("x-robots-tag"), one(text, /rel="canonical" href="([^"]*)"/), text.includes("<h1>")]).toEqual([url, 200, null, url, true]);
      const others = [...text.matchAll(/hreflang="(?:ro|en)" href="([^"]*)"/g)].map((m) => m[1]!);
      expect(others.length).toBe(2);
      for (const other of others) expect(all).toContain(other);
      const picture = one(text, /property="og:image" content="([^"]*)"/)!;
      expect(picture).toStartWith(SITE);
      for (const [, json] of text.matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)) expect(JSON.parse(json!)["@context"]).toBe("https://schema.org");
      const md = one(text, /type="text\/markdown" href="([^"]*)"/)!, plain = await get(md.slice(SITE.length));
      expect([md, plain.status, plain.headers.get("content-type"), plain.headers.get("link")]).toEqual([md, 200, "text/markdown; charset=utf-8", `<${url}>; rel="canonical"`]);
      expect(plain.text).toStartWith("# ");
      return { title: one(text, /<title>([^<]*)</), lead: one(text, /name="description" content="([^"]*)"/), picture };
    }));
    for (const what of ["title", "lead"] as const) expect(new Set(said.map((s) => s[what])).size).toBe(some.length);
    for (const picture of new Set(said.map((s) => s.picture))) expect((await fetch(picture)).status).toBe(200);
  });

  test("a quiz whose question the owner corrected, which is kept with no time (updated_at = 0), is not said to be from 1970", async () => {
    const id = await make(await Person.signedUp("ana"), quizOf(word(), [ask(word())]));
    await sql(`UPDATE quiz SET public = 1, updated_at = 0 WHERE id = '${id}'`);
    const { text } = await get(`/quiz/${id}`);
    await open(id, 0);
    expect(text).toContain('"@type":"Quiz"');
    expect(text).not.toContain('"dateModified":"1970');
  });

  test("the lists lead to every public quiz, from the first page on", async () => {
    const links = async (path: string) => [...(await get(path)).text.matchAll(/href="(\/[^"#]*)"/g)].map((m) => m[1]!);
    expect(await links("/")).toContain("/quizzes");
    const themes = [...new Set((await links("/quizzes")).filter((to) => to.startsWith("/quizzes/")))];
    const found = new Set((await Promise.all(themes.map(links))).flat().filter((to) => to.startsWith("/quiz/")));
    for (const { id } of await sql("SELECT id FROM quiz WHERE public = 1")) expect(found).toContain(`/quiz/${id}`);
  });

  test("games, accounts and leaderboards are kept out of it, and what the pages themselves ask for may be read", async () => {
    for (const path of ["/123456", "/en/host/123456", "/screen/123456", "/login", "/account", "/panel", "/results", "/admin", `/top/${READY}`, "/nothing-here", "/quizzes/nothing"]) expect((await get(path)).headers.get("x-robots-tag"), path).toBe("noindex");
    for (const path of ["/", "/en/", "/privacy", "/quizzes/books", `/quiz/${READY}`]) expect((await get(path)).headers.get("x-robots-tag"), path).toBeNull();
    expect((await get("/robots.txt")).text).toBe(`User-agent: *\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
  });

  test("a quiz named in one language alone has one address", async () => {
    const ana = await Person.signedUp("ana"), title = word(), id = await make(ana, { ...quizOf(title, [ask(title)]), title: { ro: title, en: "" } });
    await open(id);
    for (const path of [`/quiz/${id}`, `/en/quiz/${id}`]) {
      const { text } = await get(path);
      expect([one(text, /rel="canonical" href="([^"]*)"/), text.includes('hreflang="en"')]).toEqual([`${SITE}/quiz/${id}`, false]);
    }
    const { text } = await get("/sitemap.xml");
    expect([text.includes(`${SITE}/quiz/${id}<`), text.includes(`/en/quiz/${id}<`)]).toEqual([true, false]);
    await open(id, 0);
  });

  test("the ready quizzes have one address for all domains, at the main site; a domain's own quizzes have it there", async () => {
    const other = `http://resurse.localhost:${new URL(SITE).port}`, dan = await Person.signedUp("dan", undefined, other), title = word();
    const id = await make(dan, quizOf(title, [ask(title)]));
    await sql(`UPDATE "resurse.localhost:${new URL(SITE).port}".quiz SET public = 1 WHERE id = '${id}'`);
    const main = async (path: string) => one((await get(path, {}, other)).text, /rel="canonical" href="([^"]*)"/);
    expect([await main(`/quiz/${READY}`), await main(`/en/quizzes/people`), await main(`/quiz/${id}`), await main("/privacy"), await main("/")]).toEqual([`${SITE}/quiz/${READY}`, `${SITE}/en/quizzes/people`, `${other}/quiz/${id}`, `${other}/privacy`, `${other}/`]);
    expect((await get(`/quiz/${READY}.md`, {}, other)).headers.get("link")).toBe(`<${SITE}/quiz/${READY}>; rel="canonical"`);
    const all = [...(await get("/sitemap.xml", {}, other)).text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
    expect(all.filter((url) => url.includes("/quiz"))).toEqual([`${other}/quiz/${id}`, `${other}/en/quiz/${id}`]);
    expect((await get("/robots.txt", {}, other)).text).toContain(`Sitemap: ${other}/sitemap.xml`);
    expect((await get("/llms.txt", {}, other)).text).not.toContain(SITE);
    expect((await get(`/quiz/${id}`)).status).toBe(404); // and is nobody's business at the main one
  });

  test("a list at another domain names a main address that is there and has what the list has", async () => {
    const other = `http://resurse.localhost:${new URL(SITE).port}`, id = await make(await Person.signedUp("dan", undefined, other), quizOf(word(), [ask(word())]));
    await sql(`UPDATE "resurse.localhost:${new URL(SITE).port}".quiz SET public = 1 WHERE id = '${id}'`);
    const { status, text } = await get("/quizzes/made", {}, other), main = new URL(one(text, /rel="canonical" href="([^"]*)"/)!), there = await get(main.pathname, {}, main.origin);
    await sql(`UPDATE "resurse.localhost:${new URL(SITE).port}".quiz SET public = 0 WHERE id = '${id}'`);
    expect([status, there.status, there.text.includes(id)]).toEqual([200, 200, true]);
    const steps = JSON.parse(one(text, /<script type="application\/ld\+json">(\{[^<]*"BreadcrumbList"[^<]*)<\/script>/)!).itemListElement; // what it is, in the facts for a search
    expect(steps.at(-1).item).toBe(main.href);
  });
});

describe("an assistant", () => {
  test("llms.txt leads to pages that are there, in both languages, and to the tools", async () => {
    const { text, headers } = await get("/llms.txt");
    expect([headers.get("content-type"), text.startsWith("# Bible Quiz (Concurs Biblic)\n\n> ")]).toEqual(["text/plain; charset=utf-8", true]);
    const links = [...text.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]!);
    expect(links).toContain(`${SITE}/mcp`);
    for (const page of ["quizzes", "quizzes/books", "quizzes/people", "index", "assistants", "privacy", "terms"]) for (const lang of ["", "en/"]) expect(links).toContain(`${SITE}/${lang}${page}.md`);
    for (const link of links.filter((to) => !to.endsWith("/mcp"))) expect([link, (await get(link.slice(SITE.length))).status]).toEqual([link, 200]);
  });

  test("a page asked for as Markdown is that, at its own address too; and what has not changed is not sent again", async () => {
    for (const path of ["/", `/quiz/${READY}`, "/en/quizzes/people", "/en/privacy"]) {
      const plain = await get(path, { accept: "text/markdown, text/html;q=0.9" });
      expect([plain.headers.get("content-type"), plain.headers.get("vary")], path).toEqual(["text/markdown; charset=utf-8", "accept"]);
      expect((await get(path, { accept: "text/html,*/*" })).headers.get("content-type"), path).toStartWith("text/html");
      expect((await get(path === "/" ? "/index.md" : `${path}.md`)).text).toBe(plain.text);
    }
    for (const path of ["/sitemap.xml", "/llms.txt", "/quizzes/books.md"]) {
      const first = await get(path), again = await get(path, { "if-none-match": first.headers.get("etag")! });
      expect([again.status, again.text], path).toEqual([304, ""]);
    }
    for (const path of ["/nothing.md", "/quizzes/nothing.md", "/panel.md", "/top/x.md", "/README.md"]) expect((await get(path)).status, path).toBe(404);
  });

  test("a page that is only text keeps its words, its links and its lists", () => {
    const html = `<div class="parts"><nav class="contents card"><b>On this page</b><ul><li><a href="#a">A</a></li></ul></nav><section class="part"><h2>One &#38; two</h2><section class="card" id="a"><h3>A</h3><p>Go <a href="/panel">there</a> or <b>stay</b>.</p><ol><li>first</li><li><code>second</code></li></ol><ul><li>x</li></ul></section></section></div>`;
    expect(paperAsMarkdown(html, "https://quiz.example/en/privacy")).toBe("## One & two\n\n### A\n\nGo [there](https://quiz.example/panel) or **stay**.\n\n1. first\n2. `second`\n\n- x\n");
  });
});

test("the number of questions reads well in both languages, and the lead always names the quiz", () => {
  const quiz = (questions: number, description = "") => ({ id: "x", title: { ro: "Moise", en: "Moses" }, questions, description: t(description) });
  expect([1, 2, 19, 20, 101, 119, 120].map((n) => quizTitle(quiz(n), "ro").slice(7))).toEqual(["1 întrebare biblică", "2 întrebări biblice", "19 întrebări biblice", "20 de întrebări biblice", "101 întrebări biblice", "119 întrebări biblice", "120 de întrebări biblice"]);
  expect([quizTitle(quiz(1), "en"), quizTitle(quiz(2), "en")]).toEqual(["Moses: 1 Bible question", "Moses: 2 Bible questions"]);
  expect(quizLead(quiz(3), "ro")).toBe("Concurs biblic „Moise”. 3 întrebări. Joacă gratuit, online, cu prietenii sau doar tu.");
  expect(quizLead(quiz(3, "Ready?"), "en")).toBe("Bible quiz “Moses”. Ready? Play for free, online, with friends or alone.");
  expect(safe(`<a href="x">&`)).toBe("&#60;a href=&#34;x&#34;&#62;&#38;");
});
