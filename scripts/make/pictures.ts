/**
 * Takes the README's pictures, docs/images/*.webp: a real game on the local site, with made-up players, seen on the big screen, on the host's page and on a player's phone.
 *
 *   bun run dev                       # in another terminal, until it says where the site is
 *   bun scripts/make/pictures.ts      # with another address than http://127.0.0.1:8787, name it: bun scripts/make/pictures.ts http://127.0.0.1:9000
 *
 * It needs Google Chrome or Playwright's own (bunx playwright-core install chromium), and takes less than a minute. The pages are opened as concurs.versete-biblice.ro, so that the pictures show the address people know: only this browser takes that name for this machine.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { type BrowserContext, type Page, chromium } from "playwright-core";
import type { ToServer, View } from "../../src/shared/protocol";

const SITE = Bun.argv[2] ?? "http://127.0.0.1:8787";
if (!["127.0.0.1", "localhost"].includes(new URL(SITE).hostname)) throw new Error("Only on a site of this machine: it makes an account and a quiz there");
const SHOWN = "https://concurs.versete-biblice.ro";
const OUT = "docs/images";
/** Questions of Resurse Creștine, which anyone may show, by their ids in content/resurse-crestine/questions.jsonl. The second is the one in the pictures. */
const QUESTIONS = ["rc-2026-06-53", "rc-2020-06-41", "rc-2014-11-39", "rc-2008-01-92", "rc-2026-06-74"], PICTURED = 1;
const ANA = "Ana", OTHERS = ["Daniel", "Miriam", "Samuel", "Lydia", "Joel", "Esther", "Silas", "Naomi", "Caleb"];

// ---------------------------------------------------------------- the game
type Asked = { id: string; ro: { q: string; o: string[] }; en: { q: string; o: string[] }; right: number[]; refs: { ro: string; en: string }[] };
const all = new Map((await Bun.file("content/resurse-crestine/questions.jsonl").text()).trim().split("\n").map((line) => JSON.parse(line) as Asked).map((q) => [q.id, q]));
const questions = QUESTIONS.map((id) => all.get(id)!);
const headers: Record<string, string> = { origin: SITE, "content-type": "application/json" };
async function ask<T>(path: string, body: unknown): Promise<T> {
  const answer = await fetch(SITE + path, { method: "POST", headers, body: JSON.stringify(body) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
  headers.cookie ||= answer.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  return (await answer.json()) as T;
}
// The quiz belongs to an account made for it, on this machine alone.
await ask("/api/auth/sign-up/email", { name: ANA, email: `pictures-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() });
const { id: quizId } = await ask<{ id: string }>("/api/quizzes", {
  title: { ro: "David și Goliat", en: "David and Goliath" }, leaderboardEvery: 0,
  slides: questions.map(({ ro, en, right, refs }) => ({ type: "question", text: { ro: ro.q, en: en.q }, options: ro.o.map((o, n) => ({ text: { ro: o, en: en.o[n] }, correct: right.includes(n) })), reference: refs[0] })),
});
const { code, token } = await ask<{ code: string; token: string }>("/api/games", { quizId, friends: false, apart: false });

/** Until it is so, or a sentence that says what never came. */
async function until<T>(what: string, look: () => T | Promise<T>, ms = 20_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(40)) {
    const found = await look();
    if (found) return found;
  }
  throw new Error(`Never came: ${what}`);
}

/** Somebody who plays without a page. */
class Player {
  view: View | null = null;
  private readonly ws = new WebSocket(`${SITE.replace("http", "ws")}/-/games/${code}/ws`, { headers } as unknown as string[]); // Bun takes headers here
  constructor(readonly name: string) {
    this.ws.onmessage = ({ data }) => { const m = JSON.parse(String(data)); if (m.t === "view") this.view = m; };
    this.ws.onopen = () => (this.say({ t: "hello", role: "player", lang: "en" }), this.say({ t: "join", name }));
  }
  say(m: ToServer) { this.ws.send(JSON.stringify(m)); }
  /** `wrong`: which one of the wrong answers, from 0; none: the right one. */
  answer(wrong?: number) {
    const { index, slide } = this.view!, good = questions[index]!.right, bad = slide!.options!.map((_, n) => n).filter((n) => !good.includes(n));
    this.say({ t: "answer", index, choice: wrong === undefined ? good : [bad[wrong % bad.length]!] });
  }
}

// ---------------------------------------------------------------- the pages
/** The site as its proxy online has it, with https: over plain http it sends every page on to the real one. */
const folder = await mkdtemp(join(tmpdir(), "pictures-"));
await $`openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=local -keyout ${folder}/key -out ${folder}/cert`.quiet();
type Line = { site: WebSocket; early: (string | Buffer<ArrayBuffer>)[] };
const front = Bun.serve<Line>({
  port: 0, hostname: "127.0.0.1", tls: { key: await Bun.file(`${folder}/key`).text(), cert: await Bun.file(`${folder}/cert`).text() },
  async fetch(request, server) {
    const { pathname, search } = new URL(request.url), to = new Headers(request.headers);
    to.set("host", new URL(SHOWN).host);
    to.set("x-forwarded-proto", "https");
    if (request.headers.get("upgrade") !== "websocket") {
      to.set("accept-encoding", "identity");
      return fetch(SITE + pathname + search, { method: request.method, headers: to, body: request.body, redirect: "manual" });
    }
    const site = new WebSocket(SITE.replace("http", "ws") + pathname + search, { headers: { host: new URL(SHOWN).host, origin: SHOWN, "x-forwarded-proto": "https" } } as unknown as string[]);
    return server.upgrade(request, { data: { site, early: [] } }) ? undefined : new Response("No socket", { status: 400 });
  },
  websocket: {
    open(ws) {
      const { site, early } = ws.data;
      site.onopen = () => early.splice(0).forEach((m) => site.send(m));
      site.onmessage = ({ data }) => ws.send(data);
      site.onclose = ({ code }) => ws.close(code >= 4000 ? code : 1000);
    },
    message({ data: { site, early } }, m) { site.readyState === WebSocket.OPEN ? site.send(m) : early.push(m); },
    close({ data: { site } }) { site.close(); },
  },
});
await rm(folder, { recursive: true });
const args = [`--host-resolver-rules=MAP * 127.0.0.1:${front.port}`]; // whatever a page asks for, it asks this machine
const chrome = await chromium.launch({ channel: "chrome", args }).catch(() => chromium.launch({ args }));
process.on("exit", () => void chrome.close());

/** A page of the game: what the site told it last is in `game.view`, and what it can say to the site in `game.say`. */
async function open(path: string, width: number, height: number, touch = false): Promise<Page> {
  const context: BrowserContext = await chrome.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch, ignoreHTTPSErrors: true, locale: "en-GB", colorScheme: "light" });
  await context.addInitScript(({ code, token, quizId }) => {
    localStorage.setItem("bq:lang", "en");
    if (location.pathname.includes("/host/")) localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, quizId, plays: false }));
    const game = ((window as any).game = { view: null, say: (_: unknown) => {} });
    window.WebSocket = class extends WebSocket {
      constructor(...asked: ConstructorParameters<typeof WebSocket>) {
        super(...asked);
        game.say = (m) => this.send(JSON.stringify(m));
        this.addEventListener("message", ({ data }) => { if (data !== "pong") { const m = JSON.parse(data); if (m.t === "view") game.view = m; } });
      }
    };
  }, { code, token, quizId });
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`${path}: ${error}`));
  await page.goto(`${SHOWN}/en${path}`);
  return page;
}
const viewOf = (page: Page) => page.evaluate(() => (window as any).game.view as View | null);
const seen = (page: Page, what: string, is: (view: View) => boolean) => until(what, async () => { const view = await viewOf(page); return view && is(view) ? view : null; });
const shot = async (page: Page) => `data:image/png;base64,${(await page.screenshot()).toString("base64")}`;

const [wall, lead, phone] = await Promise.all([open(`/screen/${code}`, 1280, 800), open(`/host/${code}`, 1340, 680), open(`/${code}`, 390, 780, true)]);
/** The host goes on from what is on now, to the next thing there is. */
async function next() {
  const before = (await viewOf(lead))!;
  await lead.evaluate(({ phase, index }) => (window as any).game.say({ t: "next", phase, index }), before);
  return seen(lead, "the next step", (v) => v.phase !== before.phase || v.index !== before.index);
}

// ---------------------------------------------------------------- the pictures
const drawing = await (await chrome.newContext({ viewport: { width: 1800, height: 944 } })).newPage();
const drawn = new Map<string, Buffer>(); // kept once they are all there, so that they are always of one game
/** Draws screens in their frames, on nothing, so that it goes with GitHub's light and dark pages. With a phone, a wide screen leaves it room. */
async function draw(name: string, screen: string, phone?: string) {
  await drawing.setContent(`<style>
    body { margin: 0 }
    img { position: absolute; box-sizing: border-box; border: solid #0b1030; background: #0b1030; box-shadow: 0 0 0 2px #7f8cff55 }
    .screen { left: 12px; top: 12px; ${phone ? "width: 1448px" : "width: 1776px"}; height: 920px; border-width: 18px; border-radius: 34px; object-fit: cover; object-position: top }
    .phone { right: 12px; bottom: 12px; width: 376px; height: 726px; border-width: 13px; border-radius: 42px; object-fit: cover }
  </style><img class="screen" src="${screen}">${phone ? `<img class="phone" src="${phone}">` : ""}`);
  await drawing.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  const chromeItself = await drawing.context().newCDPSession(drawing);
  await chromeItself.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const { data } = await chromeItself.send("Page.captureScreenshot", { format: "webp", quality: 86 });
  drawn.set(name, Buffer.from(data, "base64"));
}

// ---------------------------------------------------------------- the game is played
await wall.locator(".big-start .link").click(); // without the full screen
await phone.getByRole("textbox").fill(ANA);
const typed = await shot(phone);
await phone.keyboard.press("Enter");
const others = OTHERS.map((name) => new Player(name));
await seen(lead, "everyone in the lobby", (v) => v.players === others.length + 1);
await wall.locator(".wall.idle").waitFor(); // its buttons go away, and the names have landed
await draw("join", await shot(wall), typed);

for (const [index, { right }] of questions.entries()) {
  while (!["open", "reveal"].includes((await viewOf(lead))!.phase) || (await viewOf(lead))!.index < index) await next();
  const opened = await seen(phone, `question ${index + 1}`, (v) => v.phase === "open" && v.index === index);
  await until("the question for everyone", () => others.every((p) => p.view?.phase === "open" && p.view.index === index));
  await Bun.sleep(Math.max(0, opened.opensAt - Date.now()) + 700); // the answers land
  /** Each a little later than the one before, so that no two have the same points. */
  const answer = async (some: Player[], isWrong: (n: number) => boolean) => { for (const [n, p] of some.entries()) p.answer(isWrong(n) ? n : undefined), await Bun.sleep(90); };
  const tap = () => phone.locator("button.tile").nth(right[0]!).click();
  if (index !== PICTURED) await tap();
  await answer(others.slice(0, 4), (n) => index === PICTURED || (n + index) % 4 === 1); // there the quick ones are wrong: the graph has all its columns, and Ana stays first
  if (index === PICTURED) {
    await Bun.sleep(400);
    await draw("game", ...(await Promise.all([shot(wall), shot(phone)])));
    await tap();
  }
  await answer(others.slice(4), (n) => (n + index) % 4 === 1);
  await seen(lead, "the answer", (v) => v.phase === "reveal" && v.index === index);
  if (index !== PICTURED) continue;
  await Bun.sleep(4800); // the graph rises, the points fly in and are counted
  const [onWall, onLead, onPhone] = await Promise.all([shot(wall), shot(lead), shot(phone)]);
  await draw("answer", onWall, onPhone);
  await draw("host", onLead);
}
while ((await viewOf(lead))!.phase !== "podium") await next();
await wall.locator(".stand.s1.up").waitFor({ timeout: 20_000 }); // the winner is told last, after the drums
await Bun.sleep(2200); // the fireworks, and the phones, which wait for the big screen
await draw("end", ...(await Promise.all([shot(wall), shot(phone)])));
for (const [name, picture] of drawn) console.log(`${OUT}/${name}.webp: ${Math.round((await Bun.write(`${OUT}/${name}.webp`, picture)) / 1024)} KB`);
await chrome.close();
process.exit(0);
