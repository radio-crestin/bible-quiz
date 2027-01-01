/**
 * Films how each game is played, src/client/films/how-to-play.<language>.mp4: behind "How do you play?" where a game is chosen. Real games on the local site, as on a phone, with what happens written over them; no sound.
 *
 *   bun run dev                           # in another terminal, until it says where the site is
 *   bun scripts/make/how-to-play.ts       # with another address than http://127.0.0.1:8787, name it: bun scripts/make/how-to-play.ts http://127.0.0.1:9000
 *
 * It needs ffmpeg and Google Chrome or Playwright's own (bunx playwright-core install chromium), and takes about five minutes: a battle is played to its end in each language. After a change to how a game looks, take the films again.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { type Frame, chromium } from "playwright-core";
import { FREE } from "../../src/shared/battle";
import type { ToServer, View } from "../../src/shared/protocol";

const SITE = Bun.argv[2] ?? "http://127.0.0.1:8787";
if (!["127.0.0.1", "localhost"].includes(new URL(SITE).hostname)) throw new Error("Only on a site of this machine: it makes accounts and quizzes there");
const WIDE = 720, HIGH = 1280, SAYS = 224, PHONE = 390, BIG = WIDE / PHONE; // the words stand over the phone's screen, which is as wide as the film
/** Questions of Resurse Creștine, which anyone may show, by their ids in content/resurse-crestine/questions.jsonl: a map needs ten. */
const FOR_MAP = ["rc-2017-12-5", "rc-2014-02-51", "rc-2014-11-85", "rc-2007-06-73", "rc-2018-06-6", "rc-2017-03-75", "rc-2021-01-53", "rc-2014-10-79", "rc-2013-03-78", "rc-2017-12-15"], FOR_POINTS = ["rc-2014-02-51", "rc-2014-11-85", "rc-2007-06-73"];
const LANDS = { ro: "RO", en: "GB" } as const;
const WORDS = {
  choose: ["Ai două jocuri. Tu alegi!", "Two games. You choose!"],
  map: ["Cucerește harta", "Win the map"],
  ask: ["Răspunzi la întrebare", "You answer the question"],
  take: ["Ai răspuns cel mai bine? Alegi o regiune!", "Best answer? Pick a region!"],
  rivals: ["Poți lua și regiunile rivalilor", "You can take your rivals’ regions too"],
  wonMap: ["Cine are cele mai multe regiuni câștigă!", "Whoever has the most regions wins!"],
  points: ["Concurs cu puncte", "Quiz for points"],
  fast: ["Răspunzi corect și repede", "Answer right, and fast"],
  collect: ["Aduni puncte la fiecare întrebare", "You collect points at each question"],
  wonPoints: ["Cine are cele mai multe puncte câștigă!", "Whoever has the most points wins!"],
} as const;

type Asked = { id: string; ro: { q: string; o: string[] }; en: { q: string; o: string[] }; right: number[]; refs: { ro: string; en: string }[] };
const all = new Map((await Bun.file("content/resurse-crestine/questions.jsonl").text()).trim().split("\n").map((line) => JSON.parse(line) as Asked).map((q) => [q.id, q]));
const rights = new Set([...FOR_MAP, ...FOR_POINTS].flatMap((id) => { const { ro, right } = all.get(id)!; return right.map((n) => `${ro.q}|${ro.o[n]}`); }));
const isRight = (view: View, n: number) => rights.has(`${view.slide!.text!.ro}|${view.slide!.options![n]!.ro}`);

const headers: Record<string, string> = { origin: SITE, "content-type": "application/json" };
async function ask<T>(path: string, body: unknown): Promise<T> {
  const answer = await fetch(SITE + path, { method: "POST", headers, body: JSON.stringify(body) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
  headers.cookie ||= answer.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  return (await answer.json()) as T;
}
// The quizzes belong to an account made for them, on this machine alone.
await ask("/api/auth/sign-up/email", { name: "Ana", email: `films-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() });
const made = async (ids: string[]) => (await ask<{ id: string }>("/api/quizzes", {
  title: { ro: "Oamenii Bibliei", en: "People of the Bible" }, leaderboardEvery: 0,
  slides: ids.map((id) => all.get(id)!).map(({ ro, en, right, refs }) => ({ type: "question", text: { ro: ro.q, en: en.q }, options: ro.o.map((o, n) => ({ text: { ro: o, en: en.o[n] }, correct: right.includes(n) })), reference: refs[0] })),
})).id;
const forMap = await made(FOR_MAP), forPoints = await made(FOR_POINTS);

/** Until it is so, or a sentence that says what never came. */
async function until<T>(what: string, look: () => T | Promise<T>, ms = 40_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(30)) {
    const found = await look();
    if (found) return found;
  }
  throw new Error(`Never came: ${what}`);
}

/** Somebody who plays without a page, and who is right only at the questions of these numbers. */
function rival(code: string, name: string, knows: number[]) {
  const ws = new WebSocket(`${SITE.replace("http", "ws")}/-/games/${code}/ws`, { headers } as unknown as string[]), say = (m: ToServer) => ws.send(JSON.stringify(m)); // Bun takes headers here
  let last = -1;
  ws.onopen = () => (say({ t: "hello", role: "player", lang: "ro" }), say({ t: "join", name }));
  ws.onmessage = ({ data }) => {
    const view = JSON.parse(String(data)) as { t: string } & View, { t, phase, index, slide } = view;
    if (t !== "view" || phase !== "open" || index === last) return;
    last = index;
    const options = slide!.options!.map((_, n) => n), choice = options.find((n) => isRight(view, n) === knows.includes(index))!;
    setTimeout(() => say({ t: "answer", index, choice: [choice] }), 2600 + 500 * knows.length);
  };
  return () => ws.close();
}

const chrome = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
process.on("exit", () => void chrome.close());

async function film(lang: "ro" | "en") {
  const words = (key: keyof typeof WORDS) => WORDS[key][lang === "ro" ? 0 : 1], home = SITE + (lang === "en" ? "/en" : "");
  const context = await chrome.newContext({ viewport: { width: WIDE, height: HIGH }, locale: lang === "ro" ? "ro-RO" : "en-GB", serviceWorkers: "block", colorScheme: "light" }), page = await context.newPage();
  context.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => console.error(`${lang}: ${error}`));
  await context.addInitScript(({ lang, land }) => {
    localStorage.setItem("bq:lang", lang);
    localStorage.setItem("bq:country", land);
    const game = ((window as any).game = { view: null });
    window.WebSocket = class extends WebSocket {
      constructor(...asked: ConstructorParameters<typeof WebSocket>) {
        super(...asked);
        this.addEventListener("message", ({ data }) => { if (data !== "pong") { const m = JSON.parse(data); if (m.t === "view") game.view = m; } });
      }
    };
    // The rays behind the pages turn all the time: still, the film is a third as large. And a phone keeps no room for a scrollbar.
    addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "html { scrollbar-gutter: auto !important; scrollbar-width: none; } body::after, .band::after { animation: none !important; } .sound, .play-corner { visibility: hidden; }" })));
  }, { lang, land: LANDS[lang] });
  await page.route(`${SITE}/stage`, (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${css}"><style>
    html, body { margin: 0; height: 100%; overflow: hidden; background: #091872; }
    #says { position: absolute; z-index: 2; inset: 0 0 auto; display: grid; place-items: center; height: ${SAYS}px; padding: 0 34px; background: #091872; color: #fff; font: 900 54px/1.1 "Rubik Variable", sans-serif; text-align: center; text-wrap: balance; } #says.name { color: #ffc21a; font-size: 66px; } #says b { font: inherit; animation: in .28s ease-out; } @keyframes in { from { opacity: 0; transform: translateY(18px); } }
    iframe { position: absolute; left: 0; top: ${SAYS}px; width: ${PHONE}px; height: ${Math.ceil((HIGH - SAYS) / BIG)}px; border: 0; transform: scale(${BIG}); transform-origin: 0 0; }
    #tap { position: absolute; z-index: 1; width: 118px; height: 118px; margin: -59px 0 0 -59px; border: 6px solid #fff; border-radius: 50%; background: #fff8; box-shadow: 0 6px 22px #0006; opacity: 0; transform: scale(1.6); pointer-events: none; } #tap.on { opacity: 1; transform: scale(1); transition: transform .2s, opacity .12s; } #tap.off { opacity: 0; transition: opacity .35s; }
  </style><div id="says"></div><iframe id="phone"></iframe><i id="tap"></i>` }));
  const css = `/assets/${/assets\/(index-[\w-]+\.css)/.exec(await (await fetch(SITE)).text())![1]}`;
  await page.goto(`${SITE}/stage`);

  // ---- the camera: what the page looks like each time it changes, kept only while it rolls
  const folder = await mkdtemp(join(tmpdir(), "film-")), kept: { file: string; from: number; to: number; more: number }[] = [], writes: Promise<unknown>[] = [], camera = await context.newCDPSession(page);
  let rolls = false, last = Buffer.alloc(0);
  const shoot = () => {
    const now = performance.now(), before = kept.at(-1);
    if (before && !before.to) before.to = now;
    if (!rolls || !last.length) return;
    const file = `${folder}/${String(writes.length).padStart(5, "0")}.jpg`;
    writes.push(Bun.write(file, last));
    kept.push({ file, from: now, to: 0, more: 0 });
  };
  camera.on("Page.screencastFrame", ({ data, sessionId }) => { last = Buffer.from(data, "base64"); shoot(); void camera.send("Page.screencastFrameAck", { sessionId }); });
  await camera.send("Page.startScreencast", { format: "jpeg", quality: 95, everyNthFrame: 1 });
  const roll = (on: boolean) => { if (on !== rolls) (rolls = on, shoot()); };
  /** What is seen now stands still for so long, to be read, while the game's own clock hardly moves. */
  const hold = (ms: number) => void (kept.at(-1)!.more += ms);
  const says = async (key: keyof typeof WORDS) => { await page.evaluate(([text, name]) => { const box = document.getElementById("says")!; box.className = name ? "name" : ""; box.innerHTML = ""; box.append(Object.assign(document.createElement("b"), { textContent: text })); }, [words(key), key === "map" || key === "points"] as const); await page.waitForTimeout(rolls ? 0 : 200); /* the camera has seen it before it rolls */ };

  const phone = (): Frame => page.frames().find((frame) => frame !== page.mainFrame())!;
  const show = async (path: string, ready: string) => { await page.evaluate((to) => void ((document.getElementById("phone") as HTMLIFrameElement).src = to), home + path); await until(ready, () => phone()?.url().startsWith(home + path) && phone().locator(ready).first().isVisible().catch(() => false)); await page.waitForTimeout(700); };
  const view = () => phone().evaluate(() => (window as any).game?.view as View | null).catch(() => null);
  /** Where the finger is, and then the press. */
  const tap = async (what: string, nth = 0) => {
    const it = phone().locator(what).nth(nth), [x, y] = await it.evaluate((el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] as const; });
    await page.evaluate(([x, y]) => { const t = document.getElementById("tap")!; t.className = ""; t.style.left = `${x}px`; t.style.top = `${y}px`; void t.offsetWidth; t.className = "on"; }, [x * BIG, SAYS + y * BIG] as const);
    await page.waitForTimeout(330);
    await it.dispatchEvent("click");
    await page.evaluate(() => void (document.getElementById("tap")!.className = "off"));
  };
  const opens = async (index: number) => { await until(`question ${index + 1}`, async () => { const v = await view(); return v?.phase === "open" && v.index === index; }); await phone().locator("button.tile:not([disabled])").first().waitFor(); };
  const right = async () => { const v = (await view())!; await tap("button.tile", v.slide!.options!.findIndex((_, n) => isRight(v, n))); };

  // ---- the two games, as they are chosen
  await says("choose");
  await show("/play", ".of-game .region");
  roll(true); await page.waitForTimeout(2400);
  await says("map"); await page.waitForTimeout(1300); await tap(".of-game", 0); roll(false);

  // ---- the map
  {
    const { code, token } = await ask<{ code: string; token: string }>("/api/games", { quizId: forMap, alone: true, battle: LANDS[lang] });
    await page.evaluate(([code, token]) => localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, plays: true, alone: true })), [code, token] as const);
    await show(`/${code}`, ".map-scene, button.tile");
    // A rival may be the faster one: only a question that was won is kept in the film.
    let took = false, rivals = false;
    for (let index = 0; index < FOR_MAP.length; index++) {
      const start = kept.length, first = !took, last = index === FOR_MAP.length - 1;
      if (first) await says("ask"); // before it opens: what is held still has the right words over it
      await opens(index);
      console.log(`${lang}: the map, question ${index + 1} of ${FOR_MAP.length}`);
      if (first) { await page.waitForTimeout(450); roll(true); hold(1900); await page.waitForTimeout(200); }
      await right();
      if (first) { await page.waitForTimeout(1500); roll(false); }
      const now = await until("what the question brought", async () => { const now = await view(); return now && (now.phase === "map" || now.index > index || now.phase === "podium") ? now : null; });
      const from = now.battle?.pick?.from;
      if (!from) { if (first) kept.length = start; continue; }
      await phone().locator(".region.gold").first().waitFor();
      const films = first || (!rivals && !last && from.every((r) => now.battle!.land!.owners[r] !== FREE));
      if (films) { await says(first ? "take" : "rivals"); took = true; rivals ||= !first; roll(true); await page.waitForTimeout(first ? 2000 : 1700); } else await page.waitForTimeout(450);
      // One region; after the last question two, the second once the first is theirs.
      for (let left = now.battle!.pick!.left; left > 0; left--) {
        await until("the next region", async () => { const pick = (await view())?.battle?.pick; return !pick || (pick.left === left && pick.from); });
        const many = await phone().locator(".region.gold").count();
        if (many) await tap(".region.gold", Math.floor(many / 2));
        await page.waitForTimeout(500);
      }
      if (films) { await page.waitForTimeout(1700); roll(false); }
    }
    if (!took || !rivals) throw new Error(`${lang}: too little was won for the film. Run it again`);
    await says("wonMap");
    await until("the end", () => phone().locator(".finish .map-end").first().isVisible().catch(() => false), 60_000);
    await until("who won", async () => (await phone().locator(".finish").innerText()).includes(lang === "ro" ? "Ai cucerit harta!" : "You won the map!"), 60_000);
    roll(true); await page.waitForTimeout(3300); roll(false);
  }

  // ---- for points
  await says("points");
  await show("/play?points", ".of-game .region");
  roll(true); await page.waitForTimeout(1500); await tap(".of-game", 1); roll(false);
  {
    const { code, token } = await ask<{ code: string; token: string }>("/api/games", { quizId: forPoints, friends: true, apart: true });
    await page.evaluate(([code, token]) => localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, plays: true })), [code, token] as const);
    await show(`/${code}`, "#name");
    await phone().locator("#name").fill("Ana"); await phone().locator("form .btn.big").click();
    const leave = [rival(code, "Daniel", [0, 2]), rival(code, "Miriam", [1])];
    await until("the others", async () => (await phone().locator("#app").innerText()).includes("Miriam"));
    await phone().locator(".press .btn").first().click();
    for (let index = 0; index < FOR_POINTS.length; index++) {
      if (!index) await says("fast");
      await opens(index);
      if (!index) { await page.waitForTimeout(450); roll(true); hold(1400); await page.waitForTimeout(200); }
      await right();
      if (!index) { await page.waitForTimeout(1300); roll(false); await until("the answer", async () => (await view())?.phase !== "open"); await says("collect"); roll(true); await page.waitForTimeout(3800); roll(false); }
    }
    await says("wonPoints");
    await until("the end", () => phone().locator("main.finish").first().isVisible().catch(() => false), 90_000);
    await until("who won", async () => (await phone().locator("main.finish").innerText()).includes(lang === "ro" ? "Ai câștigat!" : "You won!"), 60_000);
    roll(true); await page.waitForTimeout(3600); roll(false);
    leave.forEach((bye) => bye());
  }

  // ---- the film
  await camera.send("Page.stopScreencast"); await Promise.all(writes); await context.close();
  const list = kept.map(({ file, from, to, more }) => `file '${file}'\nduration ${((to - from + more) / 1000).toFixed(4)}`).join("\n");
  await Bun.write(`${folder}/list.txt`, `${list}\nfile '${kept.at(-1)!.file}'\n`);
  const out = `src/client/films/how-to-play.${lang}.mp4`;
  await $`ffmpeg -v error -y -f concat -safe 0 -i ${folder}/list.txt -vf fps=30,scale=${WIDE}:${HIGH}:out_color_matrix=bt709,format=yuv420p -c:v libx264 -preset veryslow -crf 27 -profile:v high -level 4.0 -colorspace bt709 -movflags +faststart -an ${out}`;
  await rm(folder, { recursive: true });
  console.log(`${out}: ${(Bun.file(out).size / 1e6).toFixed(2)} MB, ${Math.round(kept.reduce((sum, { from, to, more }) => sum + to - from + more, 0) / 1000)} s`);
}
await Promise.all([film("ro"), film("en")]);
process.exit(0);
