/** Who the server gives what: docs/who-sees-what.md, asked of the running site as each kind of person. A new address, tool, game message or field that is not there, or here, fails. */
import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { CHECKS } from "../src/host/serve";
import type { Slide } from "../src/shared/quiz";
import type { ToClient, ToServer, View } from "../src/shared/protocol";
import { addresses } from "../src/worker/index";
import { TOOLS } from "../src/worker/tools";
import { Person, READY, SITE, Seat, came, keyIn, mailsTo, sql } from "./support";

setDefaultTimeout(60_000);

// ---------------------------------------------------------------- the list

type Who = "anyone" | "signed in" | "owner" | "player" | "leader" | "host" | "assistant";
const page = await Bun.file("docs/who-sees-what.md").text();
/** The rows of the table under a heading: each name in its first column, and who may. */
const listed = (heading: string) => {
  const part = page.split(`\n## ${heading}\n`)[1]!.split("\n## ")[0]!;
  return new Map(part.split("\n").filter((l) => l.startsWith("| `")).flatMap((line) => {
    const [, names, who] = line.split("|").map((cell) => cell.trim());
    return [...names!.matchAll(/`([^`]+)`/g)].map(([, name]) => [name!, who as Who] as const);
  }));
};
const ADDRESSES = listed("The addresses"), TOOL = listed("The tools"), MESSAGE = listed("In a game");

/** What stands before many addresses, and answers nobody by itself. */
const DOORS = ["ALL /*", "ALL /api/*", "ALL /api/auth/*", "GET /api/auth/*", "POST /api/auth/*", "ALL /api/admin/*", "ALL /api/admin/sites", "ALL /api/admin/owners"];

// ---------------------------------------------------------------- the people

const t = (s: string) => ({ ro: s, en: s });
const word = (of: string) => `${of}${crypto.randomUUID().replace(/[^a-z]/g, "")}`.slice(0, 18);
/** What is Ana's alone, each a word that is nowhere else: none of them may be in an answer to anybody else. `note`: what the site's owner noted about her question, which not even she is told. */
const hers = { title: word("titlu"), question: word("intrebare"), option: word("varianta"), verse: word("verset"), why: word("explicatie"), wrote: word("raspuns"), name: word("ana"), email: `${word("ana")}@example.com`, player: word("oaspete"), note: word("notita") };
const slide = (id: string): Slide => ({ type: "question", id, text: t(hers.question), options: [{ text: t(hers.option), correct: true }, { text: t("Nu"), correct: false }], points: 1000, reference: t(hers.verse), explanation: t(hers.why), showText: true });
const quizOf = (slides: unknown[], title = hers.title) => ({ format: "bible-quiz/1", title: t(title), description: t(""), autoAdvance: false, slides });

const LOOKS_AFTER = `${word("numit")}@example.com`;
const OWNER = process.env.OWNER_EMAIL ?? "stapan@example.com";
let ana: Person, dan: Person, owner: Person, visitor: Person;
let her: { id: string; quiz: string; asked: string; code: string; report: number; file: string };
let guest: Seat;
beforeAll(async () => {
  await sql("DELETE FROM mail");
  [ana, dan, visitor] = [await Person.signedUp("ana", hers.email), await Person.signedUp("dan"), new Person()];
  await ana.send("POST", "/api/me/name", { name: hers.name });
  const asked = crypto.randomUUID();
  const quiz = (await ana.send("POST", "/api/quizzes", quizOf([slide(asked), { ...slide(crypto.randomUUID()), text: t("Alta?") }]))).body.id;
  // A game with it, where somebody reports its question.
  const { code, token } = (await ana.send("POST", "/api/games", { quizId: quiz })).body;
  const host = await Seat.open(code, { role: "host", token });
  guest = await Seat.player(code, { name: hers.player });
  host.next();
  await host.phase("ready");
  host.next();
  await guest.phase("open");
  expect((await new Person().send("POST", `/api/games/${code}/reports`, { ...guest.joined, question: asked, answer: hers.wrote })).status).toBe(204);
  const [{ id: report }] = (await sql(`SELECT id FROM report WHERE quiz_id = '${quiz}'`));
  // A picture that no quiz has yet: it could be deleted.
  const png = new Uint8Array(await Bun.file("public/icon-512.png").arrayBuffer()), { id: file } = (await ana.send("POST", "/api/media", { size: png.length })).body;
  await ana.send("PUT", `/api/media/${file}?at=0`, png);
  for (const end = Date.now() + 20_000; (await ana.send("GET", `/api/media?ids=${file}`)).body[file].state !== "ready" && Date.now() < end; ) await Bun.sleep(100);
  her = { file, id: (await ana.send("GET", "/api/me")).body.id, quiz, asked, code, report: Number(report) };
  // The site's owner: the email is theirs once a link sent there gave the password.
  if (!(await sql(`SELECT 1 FROM "user" WHERE email = '${OWNER}'`)).length) await Person.signedUp("stapan", OWNER);
  const before = (await mailsTo(OWNER)).length;
  await new Person().send("POST", "/api/forgot", { email: OWNER, lang: "ro" });
  const [mail] = await came(OWNER, before + 1);
  await new Person().send("POST", "/api/auth/reset-password", { token: keyIn(mail!), newPassword: "numai-a-mea" });
  owner = new Person();
  await owner.send("POST", "/api/auth/sign-in/email", { email: OWNER, password: "numai-a-mea" });
  expect((await owner.send("GET", "/api/me")).body.owner).toBe(true);
  expect((await owner.send("PUT", "/api/admin/notes", { id: asked, quiz, said: hers.note, was: "" })).status).toBe(200);
}, 60_000);

// ---------------------------------------------------------------- the addresses

/** How each address is asked, with what is Ana's wherever it takes something: the path, what goes with it, and what a visitor is answered, where it is not a plain 401 or 404. */
type Ask = [path: string, body?: unknown, visitor?: number];
const wrongSeat = () => ({ id: guest.joined!.id, token: "nu-e-a-lui" });
const TRY: Record<string, () => Ask> = {
  "GET /*": () => ["/", undefined, 200],
  "GET /healthz": () => ["/healthz", undefined, 200],
  "GET /readyz": () => ["/readyz", undefined, 200],
  "GET /robots.txt": () => ["/robots.txt", undefined, 200],
  "GET /sitemap.xml": () => ["/sitemap.xml", undefined, 200],
  "GET /llms.txt": () => ["/llms.txt", undefined, 200],
  "GET /:page": () => [`/quiz/${her.quiz}.md`, undefined, 404],
  "GET /site.webmanifest": () => ["/site.webmanifest", undefined, 200],
  "GET /pictures/:name": () => ["/pictures/people-david.webp", undefined, 200],
  "GET /top/:id": () => ["/top/easy-start", undefined, 302],
  "GET /en/top/:id": () => ["/en/top/easy-start", undefined, 302],
  "GET /.well-known/openai-apps-challenge": () => ["/.well-known/openai-apps-challenge", undefined, 200],
  "GET /.well-known/mcp-registry-auth": () => ["/.well-known/mcp-registry-auth", undefined, 200],
  "GET /.well-known/apple-app-site-association": () => ["/.well-known/apple-app-site-association", undefined, 404], // the app is in no store yet
  "GET /.well-known/assetlinks.json": () => ["/.well-known/assetlinks.json", undefined, 404],
  "GET /.well-known/*": () => ["/.well-known/oauth-protected-resource/mcp", undefined, 200],
  "POST /.well-known/*": () => ["/.well-known/oauth-protected-resource/mcp", {}, 405],
  "GET /api/app/updates": () => ["/api/app/updates", undefined, 404], // it asks as no phone: tests/updates.test.ts
  "GET /hymns/:name": () => ["/hymns/none.mp3", undefined, 404],
  "GET /tunes/:name": () => ["/tunes/none.mp3", undefined, 404],
  "GET /api/site": () => ["/api/site", undefined, 200],
  "GET /api/source": () => ["/api/source", undefined, 200],
  "GET /api/bible/:lang/:book/:chapter": () => ["/api/bible/en/43/3", undefined, 200],
  "POST /api/steps": () => ["/api/steps", { step: "page visited", page: "/", visit: Bun.randomUUIDv7() }, 204],
  "GET /api/me": () => ["/api/me", undefined, 200],
  "POST /api/forgot": () => ["/api/forgot", { email: hers.email, lang: "ro" }, 204],
  "POST /api/forgot/link": () => ["/api/forgot/link", { token: "nu-exista" }, 200],
  "POST /api/me/memory": () => [`/api/me/memory?of=${her.id}`, { level: 1, at: 1, known: { "rc-1": [0, 1] } }],
  "POST /api/me/name": () => [`/api/me/name?of=${her.id}`, { name: "Alt nume" }],
  "POST /api/me/top": () => [`/api/me/top?of=${her.id}`, { onTop: true }],
  "GET /api/me/data": () => [`/api/me/data?of=${her.id}`],
  "GET /api/me/alone": () => ["/api/me/alone"],
  "DELETE /api/me/alone": () => [`/api/me/alone?of=${her.id}`],
  "GET /api/where": () => ["/api/where", undefined, 200],
  "GET /api/quizzes": () => [`/api/quizzes?ids=${her.quiz}`, undefined, 200],
  "GET /api/quizzes/:id/page": () => [`/api/quizzes/${her.quiz}/page`, undefined, 404],
  "GET /api/listed": () => ["/api/listed", undefined, 200],
  "GET /api/listed/:theme": () => ["/api/listed/people", undefined, 200],
  "GET /api/subjects": () => ["/api/subjects", undefined, 200],
  "GET /api/order": () => [`/api/order?sort=played&search=${hers.title}`, undefined, 200],
  "POST /api/quizzes": () => ["/api/quizzes", quizOf([], "Al altcuiva")],
  "POST /api/quizzes/check": () => ["/api/quizzes/check", quizOf([], "Al altcuiva")],
  "POST /api/wish": () => ["/api/wish", { wish: "5 despre Moise" }, 200],
  "POST /api/questions": () => ["/api/questions", { words: hers.question }, 200],
  "POST /api/made": () => ["/api/made", { title: t("Al altcuiva"), questions: [her.asked] }],
  "GET /api/quizzes/:id": () => [`/api/quizzes/${her.quiz}`],
  "PUT /api/quizzes/:id": () => [`/api/quizzes/${her.quiz}`, { version: 1, quiz: quizOf([], "Luat") }],
  "PUT /api/quizzes/:id/public": () => [`/api/quizzes/${her.quiz}/public`, true],
  "PUT /api/quizzes/:id/share": () => [`/api/quizzes/${her.quiz}/share`, true],
  "POST /api/quizzes/:id/link": () => [`/api/quizzes/${her.quiz}/link`],
  "DELETE /api/quizzes/:id": () => [`/api/quizzes/${her.quiz}`],
  "GET /api/quizzes/:id/top": () => [`/api/quizzes/${her.quiz}/top`, undefined, 404],
  "POST /api/media": () => ["/api/media", { size: 1000 }],
  "GET /api/media": () => [`/api/media?ids=${her.file}`],
  "PUT /api/media/:id": () => [`/api/media/${her.file}?at=0`, {}],
  "DELETE /api/media/:id": () => [`/api/media/${her.file}`],
  "GET /media/:id/:name": () => [`/media/${her.file}/small.webp`, undefined, 302],
  "HEAD /media/:id/:name": () => [`/media/${her.file}/small.webp`, undefined, 302],
  "GET /api/reports": () => ["/api/reports"],
  "POST /api/reports/dismiss": () => ["/api/reports/dismiss", [her.report]],
  "POST /api/reports/correct": () => ["/api/reports/correct", { quizId: her.quiz, was: slide(her.asked), now: { ...slide(her.asked), text: t("Schimbata?") } }],
  "POST /api/games": () => ["/api/games", { quizId: her.quiz }, 404],
  "GET /api/games/:code": () => [`/api/games/${her.code}`, undefined, 200],
  "GET /api/games/:code/ws": () => [`/api/games/${her.code}/ws`, undefined, 426],
  "GET /api/games": () => ["/api/games"],
  "POST /api/games/:code/host": () => [`/api/games/${her.code}/host`, {}],
  "PUT /api/games/:code/quiz": () => [`/api/games/${her.code}/quiz`, { quizId: READY, token: "nu-e-al-lui" }],
  "POST /api/games/:code/shown": () => [`/api/games/${her.code}/shown`, wrongSeat()],
  "POST /api/games/:code/reports": () => [`/api/games/${her.code}/reports`, { ...wrongSeat(), question: her.asked, answer: "Altul" }],
  "POST /api/games/:code/opinion": () => [`/api/games/${her.code}/opinion`, { ...wrongSeat(), liked: "Frumos" }],
  "POST /api/games/:code/keep": () => [`/api/games/${her.code}/keep`, wrongSeat()],
  "POST /api/games/:code/top": () => [`/api/games/${her.code}/top`, { ...wrongSeat(), name: "Altul" }],
  "GET /api/now": () => ["/api/now", undefined, 200],
  "GET /api/online": () => ["/api/online", undefined, 200],
  "POST /api/online": () => ["/api/online", { quizId: her.quiz }, 404],
  "POST /api/online/again": () => ["/api/online/again", { code: her.code, ...wrongSeat() }, 404],
  "POST /api/results/key": () => ["/api/results/key", { quizId: READY, name: "Altul" }],
  "GET /api/me/rank": () => ["/api/me/rank"],
  "POST /api/me/rank": () => ["/api/me/rank", { guest: "0".repeat(32) }],
  "POST /api/me/rated": () => ["/api/me/rated", { code: her.code }],
  "POST /api/ranking": () => ["/api/ranking", {}, 200],
  "GET /api/results": () => ["/api/results", undefined, 200],
  "DELETE /api/results": () => ["/api/results", undefined, 204],
  "GET /api/tools": () => ["/api/tools", undefined, 200],
  "POST /api/tools/:name": () => ["/api/tools/list_quizzes", { which: "public", search: hers.title }, 200],
  "ALL /mcp": () => ["/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }],
  "GET /api/admin/now": () => ["/api/admin/now"],
  "GET /api/admin/days": () => ["/api/admin/days"],
  "GET /api/admin/opinions": () => ["/api/admin/opinions"],
  "GET /api/admin/games": () => ["/api/admin/games"],
  "GET /api/admin/people": () => ["/api/admin/people"],
  "PUT /api/admin/people/searches": () => ["/api/admin/people/searches", { email: OWNER, searches: 20 }],
  "GET /api/admin/quizzes": () => ["/api/admin/quizzes"],
  "GET /api/admin/quizzes/:id": () => [`/api/admin/quizzes/${her.quiz}`],
  "PUT /api/admin/quizzes/:id": () => [`/api/admin/quizzes/${her.quiz}`, { version: 99, quiz: quizOf([], "Schimbat de altul") }],
  "POST /api/admin/quizzes/:id/approve": () => [`/api/admin/quizzes/${her.quiz}/approve`, { version: 1 }],
  "PUT /api/admin/quizzes/:id/hidden": () => [`/api/admin/quizzes/${her.quiz}/hidden`, { hidden: false, version: 1 }], // it is not hidden, so nothing of hers changes
  "POST /api/admin/quizzes/:id/refuse": () => [`/api/admin/quizzes/${her.quiz}/refuse`, { version: 1, why: "Nu" }],
  "GET /api/admin/warm-up": () => ["/api/admin/warm-up"],
  "PUT /api/admin/warm-up": () => ["/api/admin/warm-up", { on: false, questions: [], version: 1_000_000 }], // not the one that is there: nothing changes
  "GET /api/admin/sites": () => ["/api/admin/sites"],
  "POST /api/admin/owners": () => ["/api/admin/owners", { email: LOOKS_AFTER }], // and off again by the next one
  "DELETE /api/admin/owners": () => ["/api/admin/owners", { email: LOOKS_AFTER }],
  "GET /api/admin/questions": () => ["/api/admin/questions"],
  "GET /api/admin/doubts": () => ["/api/admin/doubts"],
  "POST /api/admin/doubts/decide": () => ["/api/admin/doubts/decide", { id: her.asked, decision: "out", was: slide(her.asked) }],
  "POST /api/admin/doubts/undo": () => ["/api/admin/doubts/undo", { id: her.asked }],
  "GET /api/admin/notes": () => ["/api/admin/notes"],
  "GET /api/admin/notes/list": () => ["/api/admin/notes/list"],
  "PUT /api/admin/notes": () => ["/api/admin/notes", { id: her.asked, said: hers.note, was: "" }], // it says so already
  "POST /api/auth/sign-up/email": () => ["/api/auth/sign-up/email", { name: "", email: hers.email, password: "alta-parola" }, 422],
  "POST /api/auth/sign-in/email": () => ["/api/auth/sign-in/email", { email: hers.email, password: "nu-e-asta" }, 401],
  "POST /api/auth/sign-in/social": () => ["/api/auth/sign-in/social", { provider: "google", callbackURL: "/panel" }, 404], // there are no keys of Google's or Apple's here: tests/google.test.ts, tests/apple.test.ts
  "POST /api/auth/app/begin": () => ["/api/auth/app/begin", {}, 200],
  "GET /api/app/sign-in/:way": () => [`/api/app/sign-in/google?check=${"A".repeat(43)}`, undefined, 302], // there is no Google here: it goes back into the app, and says so
  "GET /api/auth/app/hand": () => [`/api/auth/app/hand?check=${"A".repeat(43)}`, undefined, 302],
  "POST /api/auth/app/take": () => ["/api/auth/app/take", { code: "x", proof: "x" }, 400],
  "GET /api/auth/callback/google": () => ["/api/auth/callback/google?code=x&state=x", undefined, 302],
  "GET /api/auth/callback/apple": () => ["/api/auth/callback/apple?code=x&state=x", undefined, 302],
  "POST /api/auth/callback/apple": () => ["/api/auth/callback/apple", {}, 303], // Apple's form: tests/apple.test.ts
  "GET /api/auth/error": () => ["/api/auth/error", undefined, 200],
  "POST /api/auth/sign-out": () => ["/api/auth/sign-out", {}, 200],
  "POST /api/auth/reset-password": () => ["/api/auth/reset-password", { token: "nu-exista", newPassword: "alta-parola" }, 400],
  "POST /api/auth/link-social": () => ["/api/auth/link-social", { provider: "google", callbackURL: "/panel" }],
  "POST /api/auth/delete-user": () => [`/api/auth/delete-user?of=${her.id}`, { password: "o-parola-buna" }],
  "GET /api/auth/oauth2/public-client": () => ["/api/auth/oauth2/public-client?client_id=x"],
  "POST /api/auth/oauth2/consent": () => ["/api/auth/oauth2/consent", { accept: true, oauth_query: "client_id=x" }, 400], // what the page was opened with comes first, and is not from here
  "GET /api/auth/.well-known/oauth-authorization-server": () => ["/api/auth/.well-known/oauth-authorization-server", undefined, 200],
  "GET /api/auth/jwks": () => ["/api/auth/jwks", undefined, 200],
  "POST /api/auth/oauth2/register": () => ["/api/auth/oauth2/register", { client_name: "Un asistent", redirect_uris: ["https://client.example.com/back"], token_endpoint_auth_method: "none" }, 201],
  "GET /api/auth/oauth2/authorize": () => ["/api/auth/oauth2/authorize?client_id=x&response_type=code", undefined, 302],
  "POST /api/auth/oauth2/authorize": () => ["/api/auth/oauth2/authorize", { client_id: "x", response_type: "code" }, 415],
  "POST /api/auth/oauth2/token": () => ["/api/auth/oauth2/token", { grant_type: "authorization_code", code: "x" }, 415],
  "POST /api/auth/oauth2/revoke": () => ["/api/auth/oauth2/revoke", { token: "x" }, 415],
  "POST /api/auth/oauth2/introspect": () => ["/api/auth/oauth2/introspect", { token: "x" }, 415],
};

/** Which of Ana's words are in an answer. */
const told = (body: unknown) => {
  const text = JSON.stringify(body ?? "");
  return Object.entries({ ...hers, id: her.id, question: hers.question }).filter(([, w]) => text.includes(w)).map(([what]) => what);
};
const everythingOf = async (person: Person) => {
  const { signedIn: _, ...data } = (await person.send("GET", "/api/me/data")).body;
  return { data, reports: (await person.send("GET", "/api/reports")).body };
};

describe("a quiz whose maker shared its link", () => {
  test("is played by whoever has the link; they read nothing of it before the game, and it is in no list", async () => {
    const title = word("prinlink"), question = word("intrebare"), right = word("raspuns"), ask = { ...slide(crypto.randomUUID()), text: t(question), options: [{ text: t(right), correct: true }, { text: t("Nu"), correct: false }] };
    const { id, version } = (await ana.send("POST", "/api/quizzes", quizOf([ask], title))).body;
    const play = (by: Person) => by.send("POST", "/api/games", { quizId: id }).then((r) => r.status), pages = [`/api/quizzes/${id}/page`, `/quiz/${id}`, `/en/quiz/${id}`];
    const closed = async () => expect([await play(visitor), await play(dan), ...(await Promise.all(pages.map(async (at) => (await visitor.raw("GET", at)).status)))]).toEqual([404, 404, 404, 404, 404]);
    await closed(); // nobody shared it yet
    for (const [by, status] of [[visitor, 401], [dan, 404]] as const) expect((await by.send("POST", `/api/quizzes/${id}/link`)).status).toBe(status);
    await closed();

    // Sharing changes nothing of where it stands, nor the quiz itself.
    expect((await ana.send("POST", `/api/quizzes/${id}/link`)).body).toMatchObject({ version, public: false, shared: { standing: "private", asked: false, link: true } });
    expect([await play(visitor), await play(dan)]).toEqual([201, 201]);
    for (const at of pages) {
      const answer = await visitor.raw("GET", at), text = await answer.text();
      expect([at, answer.status, text.includes(title), text.includes(question), text.includes(right), text.includes(her.id)]).toEqual([at, 200, true, false, false, false]);
      if (!at.startsWith("/api")) expect([answer.headers.get("x-robots-tag"), text.includes('rel="canonical"'), text.includes("application/ld+json")]).toEqual(["noindex", false, false]);
    }
    for (const by of [visitor, dan]) {
      expect((await by.send("GET", `/api/quizzes/${id}`)).status).toBe(by === dan ? 404 : 401); // its right answers
      for (const at of [`/quiz/${id}.md`, `/api/quizzes/${id}/top`]) expect([at, (await by.raw("GET", at)).status]).toEqual([at, 404]);
      for (const battle of [undefined, "RO"]) expect([battle, (await by.send("POST", "/api/online", { quizId: id, battle })).status]).toEqual([battle, 404]); // strangers are not brought to it, nor to a map with it
      for (const at of ["/sitemap.xml", "/quizzes/made", "/llms.txt", `/api/quizzes?ids=${id}`, `/api/quizzes?search=${title}`]) expect([at, (await (await by.raw("GET", at)).text()).includes(id)]).toEqual([at, false]);
    }

    // The link goes on working whatever becomes of the quiz: asked for the public list, refused there, taken back, changed.
    await ana.send("PUT", `/api/quizzes/${id}/share`, true);
    expect([await play(visitor), (await ana.send("GET", `/api/quizzes/${id}`)).body.shared]).toEqual([201, { standing: "waiting", asked: true, link: true }]);
    expect((await owner.send("POST", `/api/admin/quizzes/${id}/approve`, { version })).status).toBe(200);
    const now = (await ana.send("GET", `/api/quizzes/${id}`)).body;
    expect(now.public).toBe(true);
    const changed = await ana.send("PUT", `/api/quizzes/${id}`, { version: now.version, quiz: quizOf([ask], `${title} 2`) });
    expect([changed.body.public, await play(visitor)]).toEqual([false, 201]);
    await ana.send("PUT", `/api/quizzes/${id}/share`, false);
    expect(await play(visitor)).toBe(201);
    expect((await ana.send("DELETE", `/api/quizzes/${id}`)).status).toBe(204);
    await closed();
  });

  test("the site's owner hides it from everybody but its maker, and shows it again where it stood", async () => {
    const title = word("ascuns"), { id, version } = (await ana.send("POST", "/api/quizzes", quizOf([slide(crypto.randomUUID())], title))).body;
    const opens = async () => [(await visitor.send("POST", "/api/games", { quizId: id })).status, (await dan.send("POST", "/api/games", { quizId: id })).status, (await visitor.raw("GET", `/quiz/${id}`)).status, (await visitor.raw("GET", `/api/quizzes/${id}/page`)).status];
    const OPEN = [201, 201, 200, 200], SHUT = [404, 404, 404, 404], listed = async () => (await (await visitor.raw("GET", `/api/quizzes?search=${title}`)).text()).includes(id);
    const share = () => ana.send("POST", `/api/quizzes/${id}/link`), set = (hidden: boolean, by = owner, of = version) => by.send("PUT", `/api/admin/quizzes/${id}/hidden`, { hidden, version: of });
    await share();
    for (const by of [visitor, ana, dan]) expect((await set(true, by)).status).not.toBe(200);
    expect(await opens()).toEqual(OPEN);

    for (const again of [1, 2]) expect([again, await set(true)]).toMatchObject([again, { status: 200, body: { hidden: true } }]);
    expect(await opens()).toEqual(SHUT);
    // Its maker can't undo it: by sharing it again, changing it, or sending it for the public list and taking it back. It is still theirs to play.
    const { quiz } = (await ana.send("GET", `/api/quizzes/${id}`)).body, saved = await ana.send("PUT", `/api/quizzes/${id}`, { version, quiz });
    expect(saved.body.shared).toMatchObject({ hidden: true });
    for (const on of [true, false]) expect((await ana.send("PUT", `/api/quizzes/${id}/share`, on)).status).toBe(200);
    expect(await share()).toMatchObject({ status: 403, body: { error: "hidden" } });
    expect(await opens()).toEqual(SHUT);
    expect((await ana.send("POST", "/api/games", { quizId: id })).status).toBe(201);
    expect((await set(false)).status).toBe(409); // the owner has not seen it as it is now
    expect((await set(false, owner, saved.body.version)).body.hidden).toBe(false);
    expect([await opens(), await listed()]).toEqual([OPEN, false]);

    // A public one goes out of the list, and back into it.
    await ana.send("PUT", `/api/quizzes/${id}/share`, true);
    expect((await owner.send("POST", `/api/admin/quizzes/${id}/approve`, { version: saved.body.version })).status).toBe(200);
    expect(await listed()).toBe(true);
    await set(true);
    expect([await opens(), await listed()]).toEqual([SHUT, false]);
    expect((await set(false, owner, saved.body.version)).body).toMatchObject({ hidden: false, standing: "public" });
    expect([await opens(), await listed()]).toEqual([OPEN, true]);
    // Changed by its maker while it is hidden, it waits to be read again: shown, it is not in the list until it is approved.
    await set(true);
    const other = (await ana.send("PUT", `/api/quizzes/${id}`, { version: saved.body.version, quiz: quizOf([slide(crypto.randomUUID())], title) })).body;
    expect(other.shared).toMatchObject({ standing: "waiting", hidden: true });
    expect((await set(false, owner, other.version)).body).toMatchObject({ hidden: false, standing: "waiting" });
    expect([await opens(), await listed()]).toEqual([OPEN, false]);
    expect((await owner.send("POST", `/api/admin/quizzes/${id}/approve`, { version: other.version })).status).toBe(200);
    expect(await listed()).toBe(true);
    // Hidden, its maker no longer wants it public: then it doesn't go back there.
    await set(true);
    await ana.send("PUT", `/api/quizzes/${id}/share`, false);
    expect((await set(false, owner, other.version)).body).toMatchObject({ hidden: false, standing: "private" });
    expect(await listed()).toBe(false);
  });

  test("an unfinished one has no link to share: nobody could play it", async () => {
    const { id } = (await ana.send("POST", "/api/quizzes", quizOf([{ ...slide(crypto.randomUUID()), options: [{ text: t("Da"), correct: false }, { text: t("Nu"), correct: false }] }]))).body;
    expect(await ana.send("POST", `/api/quizzes/${id}/link`)).toMatchObject({ status: 422, body: { error: "problems" } });
    expect((await ana.send("GET", `/api/quizzes/${id}`)).body.shared.link).toBeUndefined();
  });
});

describe("what the owner notes about a question", () => {
  test("is in nothing but the admin: not for its maker, nor in a game, nor on a public quiz's pages, nor for an assistant", async () => {
    // A quiz of its own, as it is public for a while, and the site remembers what it found among the public ones.
    const asked = crypto.randomUUID(), question = word("notata"), note = word("nota");
    const { id } = (await ana.send("POST", "/api/quizzes", quizOf([{ ...slide(asked), text: t(question) }], word("cunota")))).body;
    expect((await owner.send("PUT", "/api/admin/notes", { id: asked, quiz: id, said: note, was: "" })).body.said).toBe(note);
    const said: [string, string][] = [], ask = async (who: string, person: Person, method: string, path: string, body?: unknown) => {
      const answer = await person.raw(method, path, body), text = await answer.text();
      expect([who, path, answer.status]).toEqual([who, path, 200]);
      said.push([`${who}: ${path}`, text]);
    };
    await sql(`UPDATE quiz SET public = 1 WHERE id = '${id}'`);
    try {
      for (const [who, person] of [["its maker", ana], ["another person", dan], ["the owner, outside the admin", owner]] as const)
        for (const path of [`/api/quizzes/${id}`, `/api/quizzes?ids=${id}`, "/api/quizzes?mine", "/api/reports", "/api/me"]) await ask(who, person, "GET", path);
      for (const path of [`/api/quizzes/${id}/page`, `/quiz/${id}`, `/quiz/${id}.md`, "/admin", `/admin/quizzes/${id}`]) await ask("a visitor", new Person(), "GET", path);
      for (const [tool, input] of [["get_quiz", { id }], ["search_questions", { words: question }]] as const) for (const [who, person] of [["its maker", ana], ["another person", dan]] as const) await ask(who, person, "POST", `/api/tools/${tool}`, input);
      const { code, token } = (await ana.send("POST", "/api/games", { quizId: id })).body;
      const [host, screen, player] = [await Seat.open(code, { role: "host", token }), await Seat.open(code, { role: "screen" }), await Seat.player(code)];
      await host.until((s) => s.view!.players === 1);
      host.next();
      await host.phase("ready");
      host.next();
      await answers(player, 0);
      await Promise.all([host, screen, player].map((s) => s.phase("reveal")));
      for (const [who, seat] of [["the host", host], ["the big screen", screen], ["a player", player]] as const) said.push([who, seat.heard.join("")]);
    } finally {
      await sql(`DELETE FROM quiz WHERE id = '${id}'`);
    }
    expect(said.filter(([, text]) => text.includes(note)).map(([where]) => where)).toEqual([]);
    expect(said.filter(([where, text]) => /^the (host|big screen)|its maker: \/api\/quizzes\/|get_quiz/.test(where) && !text.includes(question)).map(([where]) => where)).toEqual([]); // the question itself is where it is looked for
  });
});

describe("the addresses", () => {
  test("the list has each one, and says who may use it", () => {
    const real = [...addresses(), ...Object.keys(CHECKS).map((path) => `GET ${path}`)].map((a) => a.replace(/\{[^/]*\}/g, "")).filter((a) => !DOORS.includes(a)).sort();
    expect([...ADDRESSES.keys()].sort()).toEqual(real);
    expect(Object.keys(TRY).sort()).toEqual(real);
    for (const who of ADDRESSES.values()) expect(["anyone", "signed in", "owner", "player", "host", "assistant"]).toContain(who);
  });

  test("each one lets in only whom the list names, and tells nobody what is Ana's nor changes it", async () => {
    const before = await everythingOf(ana);
    const wrong: string[] = [];
    for (const [address, who] of ADDRESSES) {
      const [path, body, open] = TRY[address]!(), method = address.split(" ")[0]!.replace("ALL", "POST");
      const ask = async (name: string, person: Person, right: (status: number) => boolean, mayHear: string[] = []) => {
        const { status, body: said } = await person.send(method, path, body);
        const more = told(said).filter((what) => !mayHear.includes(what));
        if (!right(status)) wrong.push(`${address}: ${name} got ${status} ${JSON.stringify(said).slice(0, 200)}`);
        if (more.length) wrong.push(`${address}: ${name} was told Ana's ${more}`);
      };
      const title = address === "GET /api/games/:code" ? ["title"] : []; // whoever has the code of her game
      const others: [string, Person][] = [["another person", dan], ["the owner", owner]];
      const isHers = path.includes(her.quiz) || JSON.stringify(body ?? "").includes(her.quiz) || path.includes(her.id) || address === "POST /api/games/:code/host";
      if (who === "anyone") {
        await ask("a visitor", new Person(), (s) => s === open, title);
        if (!/sign-(out|up)/.test(path)) for (const [name, person] of others) await ask(name, person, (s) => s < 500, title);
      }
      if (who === "signed in") {
        await ask("a visitor", visitor, (s) => s === (open ?? 401));
        for (const [name, person] of others) await ask(name, person, (s) => (isHers ? s === 404 || s === 409 : s < 500 && s !== 401));
      }
      if (who === "player" || who === "host") for (const [name, person] of [["a visitor", visitor], ...others] as typeof others) await ask(name, person, (s) => s === 403 || s === 404);
      if (who === "assistant") for (const [name, person] of [["a visitor", visitor], ...others] as typeof others) await ask(name, person, (s) => s === 401);
      if (who === "owner") {
        for (const [name, person] of [["a visitor", visitor], ["another person", dan], ["Ana", ana]] as typeof others) await ask(name, person, (s) => s === 404);
        await ask("the owner", owner, (s) => s === 200 || s === 409, Object.keys(hers));
      }
    }
    expect(wrong).toEqual([]);
    expect(await everythingOf(ana)).toEqual(before);
    expect(told(before)).toContain("wrote"); // the words are looked for where they are
    expect(told(before)).not.toContain("note"); // all that is kept about her, too: it may be asked for only a few times
  });

  test("no answer that is somebody's own may be kept on the way, or by the browser", async () => {
    for (const path of ["/api/me", "/api/quizzes?mine", `/api/quizzes/${her.quiz}`, "/api/reports", "/api/me/data", "/api/nothing-here", "/api/admin/people"])
      expect((await ana.raw("GET", path)).headers.get("cache-control"), path).toBe("no-store");
  });

  test("what else the sign-in library can do is closed, also to the person themselves", async () => {
    for (const [method, path] of [["GET", "get-session"], ["GET", "list-sessions"], ["GET", "list-accounts"], ["GET", "token"], ["GET", "oauth2/get-consents"], ["GET", "oauth2/get-clients"], ["GET", "%67et-session"], ["GET", "get-session/"], ["GET", "/get-session"],
      ["POST", "change-password"], ["POST", "change-email"], ["POST", "update-user"], ["POST", "update-session"], ["POST", "unlink-account"], ["POST", "get-access-token"], ["POST", "request-password-reset"], ["POST", "admin/oauth2/create-client"]] as const)
      expect((await ana.send(method, `/api/auth/${path}`, method === "POST" ? {} : undefined)).status, path).toBe(404);
  });

  test("nobody is told whether an email has an account by signing in or by asking for a new password", async () => {
    const as = async (email: string) => {
      const signIn = await new Person().send("POST", "/api/auth/sign-in/email", { email, password: "nu-e-asta" });
      const forgot = await new Person().send("POST", "/api/forgot", { email, lang: "ro" });
      return [signIn.status, signIn.body, forgot.status, forgot.body];
    };
    const known = `${word("cineva")}@example.com`;
    await Person.signedUp("cineva", known);
    expect(await as(known)).toEqual(await as(`${word("nimeni")}@example.com`));
  });
});

describe("the tools", () => {
  const INPUT: Record<string, () => object> = {
    list_quizzes: () => ({ which: "public" }), list_question_tags: () => ({}), search_questions: () => ({ words: hers.question }),
    get_quiz: () => ({ id: her.quiz }), create_quiz: () => ({ quiz: quizOf([], "Al altcuiva") }), delete_quiz: () => ({ id: her.quiz }),
    add_slides: () => ({ id: her.quiz, version: 1, slides: [{ type: "info", text: t("Pus de altul") }] }), update_quiz: () => ({ id: her.quiz, version: 1, quiz: quizOf([], "Luat") }),
  };
  test("the list has each one; a visitor uses only what is open, and nobody reaches what is another's", async () => {
    expect([...TOOL.keys()].sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
    const before = await everythingOf(ana);
    for (const [name, who] of TOOL) {
      const use = (person: Person) => person.send("POST", `/api/tools/${name}`, INPUT[name]!());
      expect((await use(visitor)).status, name).toBe(who === "anyone" ? 200 : 401);
      for (const person of [dan, owner]) {
        const { status, body } = await use(person);
        expect(status, name).toBe("id" in INPUT[name]!() ? 404 : 200);
        expect(told(body), name).toEqual([]);
      }
    }
    expect((await visitor.send("POST", "/api/tools/list_quizzes", { which: "mine" })).status).toBe(401);
    expect(await everythingOf(ana)).toEqual(before);
  });
});

// ---------------------------------------------------------------- the games

/** Who is at a socket. "phone": has the code, and no name yet. "opener": opened a game among friends, and plays in it. */
type Kind = "phone" | "player" | "opener" | "host" | "screen";
const ALL: Kind[] = ["phone", "player", "opener", "host", "screen"], PHONES: Kind[] = ["phone", "player", "opener"], PLAY: Kind[] = ["player", "opener"], NAMED: Kind[] = ["player", "opener", "host", "screen"];
/** Every field of what a live game says, and who is ever told it. A new one does not compile until it is here. */
const TOLD: Record<keyof View, Kind[]> = {
  t: ALL, role: ALL, code: ALL, way: ALL, title: ALL, phase: ALL, index: ALL, total: ALL, questions: ALL, opensAt: ALL, closesAt: ALL, since: ALL, now: ALL,
  players: ALL, answered: ALL, screens: ALL, slide: ALL, icons: ALL, warmUp: ALL, next: ALL, teamLimit: ALL,
  names: NAMED, top: NAMED, teams: NAMED, teamNames: NAMED, moreNames: PLAY, unnamed: PLAY, moreTeams: [...PLAY, "screen"], me: PLAY,
  quizId: [...PHONES, "host"], held: [...PHONES, "host"], boardNext: PHONES, movesAt: [...PHONES, "host"],
  sounds: [...PHONES, "host"], leaderboardEvery: ["player", "opener", "host"], auto: ["opener", "host"], music: ["opener", "host", "screen"], lang: ["player", "phone", "screen"], verse: ["screen"], solo: ["host", "screen"],
  suggested: NAMED, moreSuggested: NAMED,
  stopped: ALL, spread: ALL, soon: [...PHONES, "screen"], frozen: PHONES, paused: NAMED,
  battle: NAMED /* and online to a phone, but its country alone: tests/random.test.ts */, apart: ["opener", "host"], muted: ["opener", "host"], hereToo: ["opener", "host"], namesWritten: ["opener", "host"],
};
/** Each message to a game, as somebody who may not send it would. A new one does not compile until it is here. */
const SAY: { [T in ToServer["t"]]: (index: number, other: string) => Omit<Extract<ToServer, { t: T }>, "t"> } = {
  hello: () => ({ role: "host", token: "nu-e-al-lui" }), lang: () => ({ lang: "en" }), clock: () => ({ c: 1 }), join: () => ({ name: "Altul" }),
  ready: () => ({}), name: () => ({ name: "Altul" }), answer: (index) => ({ index, choice: [0] }), leave: () => ({}), gone: () => ({}), away: () => ({ on: true }), call: () => ({ phone: { system: "android", token: "a-phone-of-nobody-at-all" } }), whoChose: () => ({}), warmUp: () => ({}), warmAll: () => ({ on: true }), places: () => ({}), suggest: () => ({ quizId: "rc-people-joseph-1" }), watched: (index) => ({ index }),
  create: () => ({}), quit: () => ({}), ask: () => ({ team: 0 }), answerTo: (_, id) => ({ id, yes: true }), enter: () => ({ key: "x" }),
  next: (index) => ({ phase: "lobby", index }), auto: () => ({ on: true }), leaderboard: () => ({ every: 1 }), again: () => ({}),
  room: () => ({ apart: true }), mute: () => ({ on: true }), hear: () => ({ on: true }), music: () => ({ choice: "none", loud: 1, off: false }), lead: () => ({ plays: true }), read: () => ({ place: { book: 42, chapter: 3, verses: [[[3, 16], [3, 16]]] } }), kick: (_, id) => ({ id }),
  teams: () => ({ teams: 3 }), limit: () => ({ players: 3 }), teamNames: () => ({ names: ["Altii"] }), battle: () => ({ country: "RO" }), take: () => ({ region: 0 }), move: (_, id) => ({ id, team: 1 }), end: () => ({}),
};
const MAY: Record<string, Kind[]> = { anyone: ALL, player: PLAY, leader: ["host", "opener"], host: ["host", "opener"] };

const ASKED = 2;
const n = (what: string, i: number) => `${what}-${i}-`;
/** A quiz whose every text says what it is and of which question. */
const marked = quizOf(Array.from({ length: ASKED }, (_, i) => ({ type: "question", text: t(n("intreb", i)), options: [{ text: t(n("bun", i)), correct: true }, { text: t(n("rau", i)), correct: false }], seconds: 240, points: 1000, reference: t(n("verset", i)), explanation: t(n("explic", i)), showText: true })), "Marcat");

/** Whatever this socket ever heard: no field that is not for them, nothing before its time, and none of these names. */
function heardOnlyTheirs(kind: Kind, seat: Seat, secret: string[] = []) {
  const closed = new Set<number>(); // the questions whose answer everybody has seen
  expect(seat.heard.length).toBeGreaterThan(0);
  for (const raw of seat.heard) {
    const m = JSON.parse(raw) as ToClient;
    for (const name of secret) expect(raw, kind).not.toContain(name);
    if (m.t === "chosen" || m.t === "places" || m.t === "paused") expect(PLAY, m.t).toContain(kind);
    if (m.t === "chosen") expect(closed.has(m.index), "who chose what, before the question is over").toBe(true);
    if (m.t !== "view") continue;
    for (const field of Object.keys(m) as (keyof View)[]) expect(TOLD[field], `${kind}: ${field}`).toContain(kind);
    const over = m.phase === "reveal" || m.phase === "board";
    if (over) closed.add(m.index);
    for (let i = 0; i < ASKED; i++) {
      const now = i === m.index && m.phase !== "podium";
      if (!now) for (const what of ["intreb", "bun", "rau", "verset", "explic"]) expect(raw, `${kind}, ${m.phase} ${m.index}`).not.toContain(n(what, i));
      if (now && !over) for (const what of ["verset", "explic"]) expect(raw, `${kind}, ${m.phase} ${m.index}`).not.toContain(n(what, i));
      if (now && m.phase === "ready" && kind !== "host") expect(raw, kind).not.toContain(n("bun", i));
    }
    if (!over) expect([m.slide?.correct ?? [], m.slide?.counts], `${kind}, ${m.phase}`).toEqual([[], undefined]);
    if (m.me && !over && m.phase !== "podium") expect(m.me.result, kind).toBeNull();
  }
  return closed.size;
}
/** Whatever they say that is not theirs to say: the one who watches hears nothing of it, as nothing has changed. */
async function moveNothing(watcher: Seat, others: [Kind, Seat][], except: string[] = []) {
  const back = async (seat: Seat) => {
    const echo = Math.random();
    seat.say({ t: "clock", c: echo });
    await seat.until((s) => s.heard.some((m) => m.includes(`"t":"clock","c":${echo}`)));
  };
  await back(watcher);
  const heard = () => watcher.heard.filter((m) => !m.includes('"t":"clock"')).length, before = heard();
  for (const [kind, seat] of others) {
    // Several of one kind share the messages: a socket that says more than 30 things in five seconds is closed, and would be told of nothing any more.
    const same = others.filter(([other]) => other === kind).map(([, s]) => s), theirs = [...MESSAGE].filter(([message, who]) => !MAY[who]!.includes(kind) && !except.includes(message));
    for (const [message] of theirs.filter((_, i) => i % same.length === same.indexOf(seat))) seat.say({ t: message, ...SAY[message as ToServer["t"]](watcher.view!.index, watcher.view!.names?.[0]?.id ?? "") } as ToServer);
    await back(seat);
  }
  await back(watcher);
  for (const [kind, seat] of others) expect(seat.closed, `${kind}: said too much at once`).toBeNull();
  expect(heard(), watcher.view!.phase).toBe(before);
}

/** Answers what is open on this screen, once it takes answers: a moment after it is shown. */
async function answers(seat: Seat, choice: number) {
  await seat.phase("open");
  await Bun.sleep(Math.max(0, seat.view!.opensAt - Date.now() + 20)); // the site is on this machine, with the same clock
  seat.answer(choice);
}

describe.concurrent("a game", () => {
  test("the list has every message", () => {
    expect([...MESSAGE.keys()].sort()).toEqual(Object.keys(SAY).sort());
    for (const who of MESSAGE.values()) expect(Object.keys(MAY)).toContain(who);
  });

  test("with a host: each hears only what is theirs, when it is time, and only the host moves it", async () => {
    const maker = await Person.signedUp("gazda");
    const { id } = (await maker.send("POST", "/api/quizzes", marked)).body;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId: id })).body;
    const host = await Seat.open(code, { role: "host", token });
    const names = ["maria", "ion", "luca"].map(word), players = await Promise.all(names.map((name) => Seat.player(code, { name })));
    // One of each for every moment they try something in: a socket that says too much at once is closed.
    const several = (role: "screen" | "player") => Promise.all(Array.from({ length: 6 }, () => Seat.open(code, { role })));
    const [screens, phones] = [await several("screen"), await several("player")];
    host.say({ t: "teams", teams: 2 });
    await host.until((s) => s.view!.teams?.length === 2 && s.view!.names?.length === 3 && s.view!.screens === 6);
    const at = (moment: number): [Kind, Seat][] => [["player", players[moment]!], ...[moment, moment + 3].flatMap((i): [Kind, Seat][] => [["phone", phones[i]!], ["screen", screens[i]!]])];
    await moveNothing(host, at(0));
    host.next();
    for (let i = 0; i < ASKED; i++) {
      await host.phase("ready", i);
      host.next();
      await Promise.all([...players, host].map((s) => s.phase("open", i)));
      if (!i) await moveNothing(host, at(1));
      players[0]!.say({ t: "whoChose" }); // too early: nothing comes
      await Promise.all(players.map((s, choice) => answers(s, choice % 2)));
      await host.phase("reveal", i);
      await players[0]!.phase("reveal", i);
      players[0]!.say({ t: "whoChose" });
      await players[0]!.until((s) => s.heard.some((m) => m.startsWith(`{"t":"chosen","index":${i},`)));
      host.next();
      if (i < ASKED - 1) await host.until((s) => s.view!.phase === "board" || s.view!.index > i);
      if (host.view!.phase === "board") host.next();
    }
    const all = [["host", host], ...at(0), ...at(1), ...at(2)] as [Kind, Seat][];
    await Promise.all(all.map(([, s]) => s.phase("podium")));
    await moveNothing(host, at(2));
    for (const [kind, seat] of all) expect(heardOnlyTheirs(kind, seat, kind === "phone" ? names : []), kind).toBe(ASKED);
    expect(screens[0]!.heard.join("")).toContain(names[0]!); // the names are looked for as they are said
  });

  test("among friends: the same, and only whoever opened it moves it", async () => {
    const maker = await Person.signedUp("prieten");
    const { id } = (await maker.send("POST", "/api/quizzes", marked)).body;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId: id, friends: true })).body;
    const names = [word("ana"), word("dan")], opener = await Seat.player(code, { name: names[0]!, host: token }), friend = await Seat.player(code, { name: names[1]! });
    const [screen, wall] = [await Seat.open(code, { role: "screen" }), await Seat.open(code, { role: "screen" })], [phone, other] = [await Seat.open(code, { role: "player" }), await Seat.open(code, { role: "player" })];
    opener.say({ t: "limit", players: 2 }); // they make their own teams
    await friend.until((s) => s.view!.teamLimit === 2);
    friend.say({ t: "create" });
    await opener.until((s) => s.view!.teams?.length === 1);
    await friend.until((s) => s.view!.me?.own !== undefined); // each hears of it on a line of their own, and theirs may be the later one
    const { key } = friend.view!.me!.own!;
    const others: [Kind, Seat][] = [["player", friend], ["phone", phone], ["phone", other], ["screen", screen], ["screen", wall]];
    await moveNothing(opener, others);
    opener.next();
    await opener.phase("open", 0);
    await Promise.all([answers(opener, 0), answers(friend, 1)]);
    await Promise.all([opener, friend, phone, other, screen, wall].map((s) => s.phase("reveal", 0)));
    for (const [kind, seat] of [["opener", opener], ...others] as [Kind, Seat][]) expect(heardOnlyTheirs(kind, seat, [...(kind === "phone" ? names : []), ...(kind === "player" ? [] : [key])]), kind).toBeGreaterThan(0);
  });

  test("online: whoever did not agree to be shown is named to nobody, nor is anyone to who has not come in", async () => {
    const maker = await Person.signedUp("online");
    const { id } = (await maker.send("POST", "/api/quizzes", marked)).body;
    await sql(`UPDATE quiz SET public = 1 WHERE id = '${id}'`);
    const { code } = (await new Person().send("POST", "/api/online", { quizId: id })).body;
    const key = (await (await Person.signedUp("seen")).send("POST", "/api/results/key", { quizId: id, name: "Ana" })).body.key as string;
    const names = [word("vazut"), word("ascuns")], [seen, hidden] = [await Seat.player(code, { name: names[0]!, key }), await Seat.player(code, { name: names[1]! })];
    const phone = await Seat.open(code, { role: "player" }), other = await Seat.open(code, { role: "player" });
    await seen.until((s) => s.view!.players === 2);
    await moveNothing(seen, [["phone", phone], ["phone", other]], ["join"]);
    phone.say({ t: "leave" });
    for (const s of [seen, hidden]) s.say({ t: "ready" });
    await Promise.all([seen, hidden].map((s) => s.phase("open", 0)));
    for (const on of [true, false]) { // looks away, which the other one hears without a name
      hidden.say({ t: "away", on });
      await seen.until((s) => s.heard.some((m) => m.startsWith('{"t":"paused"') && m.includes(`"more":${Number(on)}`)));
    }
    await Promise.all([answers(seen, 0), answers(hidden, 1)]);
    await Promise.all([seen, hidden, phone].map((s) => s.phase("reveal", 0)));
    for (const t of ["whoChose", "places"] as const) for (const s of [seen, hidden]) s.say({ t });
    await Promise.all([seen, hidden].map((s) => s.until(() => s.heard.some((m) => m.startsWith('{"t":"chosen"')))));
    heardOnlyTheirs("player", seen, [names[1]!, key]);
    heardOnlyTheirs("player", hidden, [key]);
    for (const s of [phone, other]) heardOnlyTheirs("phone", s, [...names, key]);
    await sql(`DELETE FROM quiz WHERE id = '${id}'`);
  });
});

test("the pages give away no file of the server's", async () => {
  for (const path of ["/.env", "/package.json", "/src/server.ts", "/migrations/0001_accounts.sql", "/..%2fpackage.json", "/%2e%2e/package.json"]) {
    const answer = await fetch(SITE + path);
    expect([404, 200], path).toContain(answer.status);
    if (answer.ok) expect(answer.headers.get("content-type"), path).toStartWith("text/html"); // a page of ours, as for any address
  }
});
