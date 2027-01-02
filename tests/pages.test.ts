import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test as each } from "bun:test";
import { CDPServer } from "@lightpanda/browser";
import { type Browser, type Locator, type Page, chromium } from "playwright-core";
import { THINGS } from "../src/shared/names";
import { secretHash } from "../src/worker/hashes";
import { Person, READY, SITE, Seat, sql, stepsSince } from "./support";

/** The pages as a person uses them, in Lightpanda: a light browser that draws nothing. It has one visitor at a time, so these run in turn. */
setDefaultTimeout(30_000);
/** TEST_PART=2/4: the second of four parts that run side by side, each on a site of its own (scripts/test-release.ts). Every test is in one of them. */
const [part, parts] = (process.env.TEST_PART ?? "1/1").split("/").map(Number) as [number, number];
if (!(part >= 1 && part <= parts)) throw new Error(`TEST_PART=${process.env.TEST_PART}: which part, of how many?`);
let tests = 0;
const mine = () => tests++ % parts === part - 1;
const test = (name: string, run: () => Promise<void>, ms?: number) => void (mine() && each(name, run, ms));
process.env.LIGHTPANDA_DISABLE_TELEMETRY = "true";
let server: Awaited<ReturnType<typeof CDPServer.launch>>, browser: Browser, quizzes: string[];
beforeAll(async () => {
  server = await CDPServer.launch({ loadResources: ["stylesheet"] });
  browser = await chromium.connectOverCDP(server.wsEndpoint);
  quizzes = (await (await fetch(`${SITE}/api/order?sort=mixed&count=24`)).json()).ids;
});
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** Somebody at a browser of their own, from an address of their own: the site counts the sign-ups from each. */
async function visit(run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ locale: "en-US", extraHTTPHeaders: { "cf-connecting-ip": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } });
  context.setDefaultTimeout(8000);
  try {
    await run(await context.newPage());
  } finally {
    await context.close();
  }
}
/** The lobby of an online game, each time of another quiz. Nobody is asked anything on the way. */
async function online(page: Page, quizId = quizzes.pop()) {
  const { code } = (await new Person().send("POST", "/api/online", { quizId })).body;
  await page.goto(`${SITE}/${code}`);
  await page.locator(".online-lobby, form").first().waitFor();
  expect(await page.locator("form, dialog").count()).toBe(0);
}
/** The name under which the others in the lobby see them. */
const called = (page: Page) => page.locator(".who-is-here .me").innerText();
async function callMe(page: Page, name: string) {
  await button(page, "Game settings").click();
  await page.fill("#name", name);
  await button(page, "Save").dispatchEvent("click"); // this browser knows no layers: a press would meet what lies under the window
  await page.locator("dialog").waitFor({ state: "detached" });
  expect(await called(page)).toBe(name);
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** On the way into a game: waits for the screen that asks this, and answers it, which goes on by itself. */
const answer = (page: Page, what: string) => page.locator(".pick").filter({ hasText: what }).dispatchEvent("click"); // in a window this browser lays them under the page
/** Whether every answer looks like the others: none of them is highlighted. */
const alike = (page: Page) => page.evaluate(() => new Set([...document.querySelectorAll(".pick")].map((one) => `${one.className.trim()} ${one.getAttribute("aria-pressed")} ${getComputedStyle(one).backgroundColor}`)).size === 1);
const asksFor = async (page: Page, question: string) => {
  await page.locator(".asks-now").filter({ hasText: question }).waitFor();
  await Bun.sleep(450); // no person has read it sooner, and until then a press is taken for the second one of a double tap
};
/** The way in, as a page of its own, up to who they play with. `parts`: of the Bible, which nobody is asked about: they are in the settings. */
const toWho = async (page: Page, game: string, parts?: string[]) => {
  await page.goto(`${SITE}/play`);
  await asksFor(page, "What would you like to play?");
  await answer(page, game);
  await asksFor(page, "Who are you playing with?");
  if (parts) {
    await toCategories(page, game);
    expect(await page.locator('.cat[aria-pressed="true"]').count()).toBe(6);
    for (const name of ["The Beginnings", "Heroes and Kings", "Psalms and Wisdom", "The Prophets", "The Life of Jesus", "The Apostles and the Church"].filter((name) => !parts.includes(name))) await page.locator(".cat", { hasText: name }).click();
    await page.locator(".cats-on").click();
    await asksFor(page, "Who are you playing with?");
  }
};
const toCategories = async (page: Page, game: string) => {
  await button(page, "Settings").dispatchEvent("click"); // in a window too, which this browser lays under the page
  if (game === "Win the map") (await asksFor(page, "Game settings"), await answer(page, "Categories"));
  await asksFor(page, "Pick your questions");
};
const goIn = (page: Page) => button(page, "I'm in!").click();
/** The page is at this address, or will be in a moment: the browser's history takes one step at a time. */
const at = (page: Page, path: string) => page.waitForFunction((path) => location.pathname === path && document.querySelector("#app > *") !== null, path);
async function speakOn(page: Page, id: "ro" | "en") {
  await page.locator("header .language").click();
  await page.locator(`dialog[open] #language-${id}`).dispatchEvent("click"); // this browser has no top layer: it takes what is under the window to cover it
  await page.locator("dialog").waitFor({ state: "detached" });
}
async function signUp(page: Page, name: string, beside?: () => Promise<void>) {
  await page.goto(`${SITE}/panel`);
  await button(page, "Create a new account").click();
  await page.fill("[name=email]", `${crypto.randomUUID()}@example.com`);
  await page.fill("[name=password]", "o-parola-buna");
  await page.locator("button[type=submit]").click();
  await page.locator("#name").waitFor();
  await beside?.();
  await page.fill("#name", name);
  await button(page, "Save").click();
  await page.locator("#name").waitFor({ state: "detached" });
}

describe("before a game", () => {
  test("a game's code is asked for in a window behind a button: a wrong one is told there, a right one leads in, and closing it leaves the first page", () => visit(async (page) => {
    await page.goto(`${SITE}/`);
    await button(page, "I have a code").waitFor();
    expect(await page.locator("#code").count()).toBe(0);
    await button(page, "I have a code").click();
    await page.locator("dialog[open] #code").fill("000000");
    await page.locator("#code-error", { hasText: "There is no game with this code" }).waitFor();
    await page.locator("dialog .dialog-close").dispatchEvent("click"); // this browser has no top layer: what is under the window covers it
    await page.locator("dialog").waitFor({ state: "detached" });
    await at(page, "/en/");
    const { code } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
    await button(page, "I have a code").click();
    await page.locator("#code").fill(code);
    await at(page, `/en/${code}`);
    expect(await page.locator("dialog").count()).toBe(0);
  }));

  test("each card on the first page is a quiz that is there, and a tap on it asks how to play that one", () => visit(async (page) => {
    await page.goto(SITE);
    await page.locator(".fan a").first().waitFor();
    expect(await page.locator(".fan a").nth(3).getAttribute("aria-label")).toBe("Miracles of Jesus"); // small screens hide the names under the pictures
    const ids = await page.locator(".fan a").evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).pathname.replace("/en/quiz/", "")));
    const there = (await new Person().send("GET", `/api/quizzes?ids=${ids.join(",")}`)).body as { id: string }[];
    expect([ids.length, there.map((quiz) => quiz.id).sort()]).toEqual([7, [...ids].sort()]);
    await page.locator(".fan a", { hasText: "Miracles of Jesus" }).dispatchEvent("click"); // this browser doesn't know where things lie: the button under the cards would cover them
    await at(page, "/en/quiz/rc-topics-miracles-of-jesus-1");
    await asksFor(page, "What would you like to play?");
  }));

  test("the way in by a code is in the bar of every page outside a game, and leads from there too", () => visit(async (page) => {
    const { code } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
    await page.goto(`${SITE}/en/results`);
    await page.locator(".top > .code-key").click();
    await page.locator("#code").fill(code);
    await at(page, `/en/${code}`);
    expect([await page.locator("dialog").count(), await page.locator(".code-key").count()]).toEqual([0, 0]);
  }));

  test("the list leads to a quiz put together by hand: its name, then its questions, without an account; what was begun is still there after a reload", () => visit(async (page) => {
    await page.goto(`${SITE}/en/quizzes`);
    await page.getByRole("link", { name: "Create your own quiz", exact: true }).click();
    await at(page, "/en/make");
    const name = page.locator(".quiz-name input"), picked = page.locator(".picked > li");
    await name.fill("Gideon and his men");
    expect([await page.locator("dialog, #wish").count(), await picked.count(), await button(page, "Create the quiz").isDisabled()]).toEqual([0, 0, true]);
    await name.press("Enter");
    await page.locator("dialog[open] .find-box input").fill("Gideon");
    await page.locator("dialog .to-pick button").first().waitFor();
    for (const n of [0, 1]) await page.locator("dialog .to-pick button").nth(n).dispatchEvent("click"); // this browser has no top layer: what is under the window covers it
    await page.locator("dialog footer button").dispatchEvent("click");
    await page.locator("dialog").waitFor({ state: "detached" });
    await page.reload();
    await picked.first().waitFor();
    expect([await name.inputValue(), await picked.count(), await button(page, "Create the quiz").isDisabled()]).toEqual(["Gideon and his men", 2, false]);
    await button(page, "Describe your quiz").click();
    expect([await page.evaluate("document.activeElement?.id"), await picked.count()]).toEqual(["wish", 2]);
  }));

  test("over the list the search is a button that opens the field; closing it brings the whole list back, and whoever comes back finds what they searched for", () => visit(async (page) => {
    await page.goto(`${SITE}/en/quizzes`);
    await page.locator(".find-open").waitFor();
    const all = await page.locator(".find-order [role=status]").innerText(), field = page.locator(".find-box input");
    expect(await field.count()).toBe(0);
    await page.locator(".find-open").click();
    expect(await page.evaluate("document.activeElement?.matches('.find-box input')")).toBe(true);
    await field.fill("Gideon");
    await page.waitForFunction((all) => !["", "Searching…", all].includes(document.querySelector(".find-order [role=status]")!.textContent!), all);
    await page.locator(".menu").getByRole("link", { name: "Ranking" }).click();
    await at(page, "/en/top");
    await page.goBack();
    expect(await field.inputValue()).toBe("Gideon");
    await page.locator(".find-box button").click();
    await page.locator(".find-open").waitFor();
    await page.locator(".find-order [role=status]", { hasText: all }).waitFor();
  }));

  test("a name is typed or rolled, another at each press, and none is no name", () => visit(async (page) => {
    await page.goto(`${SITE}/${(await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body.code}`);
    await page.locator("#name").waitFor();
    const enter = button(page, "I'm in!"), box = page.locator("#name");
    expect([await box.inputValue(), await enter.isDisabled()]).toEqual(["", true]);
    await box.fill("   ");
    expect(await enter.isDisabled()).toBe(true);
    const rolled: string[] = [];
    for (let i = 0; i < 5; i++) {
      await button(page, "Funny name").click();
      rolled.push(await box.inputValue());
    }
    rolled.forEach((name, i) => expect(name).not.toBe(rolled[i - 1] ?? ""));
    expect(await enter.isDisabled()).toBe(false);
    expect(await page.getByText(/\b(fe)?male\b/i).count()).toBe(0);
  }));

  test("online nobody is asked for a name: strangers see one that the site gave, which may be changed there, or that an account has on the leaderboards, and never one that was typed for friends", () => visit(async (page) => {
    const [ana, dan] = ["Ana", "Dan"].map((name) => `${name} ${1000 + Math.floor(Math.random() * 9000)}`) as [string, string]; // another run on this site may be in the same lobby, where a name is taken once
    const shown = page.getByText("This name will be displayed on the leaderboard."), seen = page.getByText("The other players see your name."), unseen = page.getByText("The other players don't see your name.");
    await page.goto(SITE);
    await page.evaluate(() => localStorage.setItem("bq:name", "My Whole Name"));
    /** What the window behind the gear says of their name. */
    const gear = async (what: typeof seen) => {
      await button(page, "Game settings").click();
      await what.waitFor();
      await page.locator("dialog .dialog-close").dispatchEvent("click");
      await page.locator("dialog").waitFor({ state: "detached" });
    };
    await online(page);
    await gear(seen);
    const given = await called(page);
    expect(THINGS.some(([, , thing]) => given.endsWith(` ${thing}`))).toBe(true);
    await online(page);
    expect(await called(page)).toBe(given); // the same one in the next game
    await callMe(page, "Quick Quill");
    await online(page);
    expect(await called(page)).toBe("Quick Quill");
    await page.goto(`${SITE}/panel`);
    await signUp(page, ana, () => shown.waitFor());
    await online(page);
    await gear(shown);
    expect(await called(page)).toBe(ana); // that one goes on the leaderboard, and is changed with the account: what was written for strangers before is not for there
    // Nor what they write in a game that goes on no leaderboard, which is for such games alone.
    const other = `Sly ${ana}`, onTop = () => page.evaluate(async () => (await (await fetch("/api/me")).json()).topName);
    await online(page, "random-5");
    await callMe(page, other);
    await online(page);
    expect([await called(page), await onTop()]).toEqual([ana, ana]);
    await online(page, "random-5");
    expect(await called(page)).toBe(other);
    await page.goto(`${SITE}/account`);
    await page.getByRole("switch").click(); // asked first, as what is on the leaderboard goes at once
    await button(page, "Take me off").click();
    await page.waitForFunction("document.querySelector('[role=switch]').getAttribute('aria-checked') === 'false'");
    await online(page);
    await gear(unseen);
    await page.goto(`${SITE}/account`);
    await button(page, "Sign out").click();
    await page.waitForFunction("location.pathname === '/en/'");
    expect(await page.evaluate(() => Object.entries(localStorage).filter(([, kept]) => /Ana|My Whole Name|Quick Quill/.test(String(kept))))).toEqual([]); // whoever comes next finds no name of theirs here
    await signUp(page, dan, () => shown.waitFor());
    await online(page, "random-6"); // another lobby: in one that they are in already, this browser still has their place
    expect(await called(page)).not.toContain(ana);
    await online(page);
    await gear(shown);
    expect([await called(page), await onTop()]).toEqual([dan, dan]); // by the answer of whoever used this computer before, nobody is hidden
  }));

  test("a quiz that was picked asks which game and who with, and nothing else; no answer stands out, not even what somebody chose last, and nothing starts until one is pressed", () => visit(async (page) => {
    for (const again of [false, true]) {
      await page.goto(`${SITE}/quizzes`);
      await page.locator(".covers .cover").first().click();
      await asksFor(page, "What would you like to play?");
      expect(await page.locator(".pick b").allInnerTexts()).toEqual(["Win the map", "Quiz for points"]);
      await answer(page, "Quiz for points");
      await asksFor(page, "Who are you playing with?");
      expect(await page.locator(".pick b").allInnerTexts()).toEqual(["Just me", "With players online", "With my friends"]);
      expect(await alike(page)).toBe(true);
      if (again) await Bun.sleep(1500); // long enough for a game that started by itself
      expect([new URL(page.url()).pathname, await page.locator(".asks-now").innerText()]).toEqual(["/en/quizzes", "Who are you playing with?"]);
      await answer(page, "With my friends");
      await page.locator("#name").waitFor();
      await page.fill("#name", "Ana");
      await goIn(page);
      await page.locator(".invites").waitFor();
      expect([await page.locator(".more-to-set .team-choice button", { hasText: "No, apart" }).getAttribute("aria-pressed"), await page.locator(".more-to-set").getAttribute("open")]).toEqual(["true", null]); // what else may be set stays folded
    }
  }));

  test("from the first page to the map, in a window over it: one button, the game, with players online, and whoever would rather not wait starts at once with rivals; the categories and the map are in the settings, and nobody is asked about them", () => visit(async (page) => {
    await page.goto(SITE);
    expect(await page.locator("main .btn").allInnerTexts()).toEqual(["Start a game"]);
    await page.locator(".play-now button").click();
    await asksFor(page, "What would you like to play?");
    await at(page, "/en/"); // they have left nothing
    await answer(page, "Win the map");
    await asksFor(page, "Who are you playing with?");
    expect(await page.locator("dialog .way-asks").innerText()).not.toMatch(/categor|question|Bible/i);
    await toCategories(page, "Win the map");
    for (const part of await page.locator(".cat").all()) await part.dispatchEvent("click");
    expect([await page.locator(".cats-on").innerText(), await page.locator(".cats-on").isDisabled()]).toEqual(["Pick at least one category", true]);
    for (const name of ["The Life of Jesus", "Heroes and Kings"]) await page.locator(".cat", { hasText: name }).dispatchEvent("click");
    await page.locator(".cats-on").dispatchEvent("click");
    await asksFor(page, "Who are you playing with?");
    expect([await page.locator(".pick b").allInnerTexts(), await alike(page)]).toEqual([["With players online", "With my friends", "Just me"], true]);
    await button(page, "Settings").dispatchEvent("click"); // a map that no other test waits on
    await asksFor(page, "Game settings");
    expect(await page.locator(".pick").last().innerText()).toMatch(/^Categories\s+Heroes and Kings, The Life of Jesus$/);
    await page.locator(".pick").first().dispatchEvent("click");
    await asksFor(page, "Which map do you play on?");
    await page.locator(".countries li button", { hasText: "New Zealand" }).dispatchEvent("click");
    await asksFor(page, "Who are you playing with?");
    await answer(page, "With players online");
    await page.locator(".online-lobby").waitFor();
    expect(Number(await page.locator(".starts-in").innerText())).toBeWithin(50, 61);
    expect([await page.locator(".to-play").innerText(), await page.locator(".who-is-here p").innerText()]).toEqual(["Win the map: New Zealand", "1 player"]);
    expect(await page.locator("#app").innerText()).not.toMatch(/robot|see your name/i);
    const lobby = page.url();
    await button(page, "Skip the wait and play on my own").click();
    await page.locator(".map-scene h1", { hasText: "The map is empty!" }).waitFor();
    expect([await page.locator(".sides li").count(), page.url() === lobby]).toEqual([3, false]);
    expect((await new Person().send("GET", "/api/online")).body.some((l: { battle?: string }) => l.battle === "NZ")).toBe(false); // nobody waits there any more
    expect(await page.evaluate(() => localStorage.getItem("bq:parts"))).toBe("kj"); // for the next game too
  }));

  test("two who want the same game meet by what both chose, and start before the minute is over once both would rather; in a game for points nobody else comes to whoever starts without waiting", () => visit(async (page) => {
    const waits = (await new Person().send("POST", "/api/online", { quizId: "random-15-of-bj", battle: "NO" })).body.code, other = await Seat.player(waits, { shown: true, name: "Busy Bee" });
    await page.goto(SITE);
    await page.evaluate(() => localStorage.setItem("bq:country", "NO"));
    await toWho(page, "Win the map", ["The Life of Jesus", "The Prophets"]);
    await page.locator(".pick", { hasText: "1 person waiting" }).click();
    await at(page, `/en/${waits}`);
    await page.locator(".who-is-here li", { hasText: "Busy Bee" }).waitFor();
    await other.until((s) => s.view!.title.en === "The Life of Jesus"); // what they have in common
    await button(page, "Let's start sooner").click();
    await page.getByText("We start once everyone has pressed it").waitFor();
    other.say({ t: "ready" });
    await page.locator(".map-scene").waitFor();
    expect(await page.locator(".sides li").count()).toBe(2);
    await toWho(page, "Quiz for points");
    await answer(page, "Just me");
    await page.locator("button.tile").first().waitFor({ timeout: 15_000 });
    expect(await page.locator(".place, .paused").count()).toBe(0);
  }));

  test("a game with friends becomes one in a room as soon as a television shows it, unless whoever opened it says otherwise", () => visit(async (page) => {
    await toWho(page, "Win the map", ["The Beginnings"]);
    await answer(page, "With my friends");
    await asksFor(page, "Pick a quiz");
    expect([await page.locator(".pick b").allInnerTexts(), await alike(page)]).toEqual([["Surprise questions", "I have a topic in mind", "A ready-made quiz"], true]);
    await answer(page, "Surprise questions");
    await page.locator("#name").waitFor();
    expect(await page.locator(".join").innerText()).not.toMatch(/random|Beginnings/); // nobody has to know what, or how many
    await page.fill("#name", "Ana");
    await goIn(page);
    await page.locator(".more-to-set summary").click(); // the page itself has one thing to do: to invite them
    await button(page, "Add a TV").click();
    const code = page.url().slice(-6), together = (is: boolean) => page.locator(`.room-card button[aria-pressed="${is}"]`, { hasText: "Yes, together" }).waitFor({ state: "attached" });
    await page.locator(".tv-card .address", { hasText: `/screen/${code}` }).waitFor();
    await together(false);
    const tv = await Seat.open(code, { role: "screen" });
    await together(true);
    await page.locator(".tv-card").getByText("Only the big screen plays the sound.").waitFor();
    await button(page, "No, apart").click();
    await together(false);
    tv.leave();
    const again = await Seat.open(code, { role: "screen" });
    await again.until((s) => s.view !== null);
    await Bun.sleep(300);
    await together(false); // they have said it
  }));

  test("with friends, a theme or a ready quiz is chosen in that same window, over the page where it was opened, and whoever signs in for it finds what they chose", () => visit(async (page) => {
    const opens = async (what: string) => {
      await page.goto(SITE);
      await page.locator(".play-now button").click();
      for (const [asks, says] of [["What would you like to play?", "Quiz for points"], ["Who are you playing with?", "With my friends"], ["Pick a quiz", what]] as const) (await asksFor(page, asks), await answer(page, says));
    }, presses = (what: string, which: string) => page.locator(`dialog ${which}`, { hasText: what }).first().dispatchEvent("click", undefined, { timeout: 15_000 });
    await opens("A ready-made quiz");
    await asksFor(page, "Pick from the list");
    await page.fill("dialog input[type=search]", "Joseph", { force: true });
    await presses("Joseph", ".found-quizzes .pick-list button");
    await page.locator("#name").waitFor();
    expect([await page.locator(".join .tag").innerText(), await page.locator("dialog").count()]).toEqual([expect.stringContaining("Joseph"), 0]);

    await opens("I have a topic in mind");
    await asksFor(page, "I have a topic in mind");
    await page.fill("dialog #wish", "8 questions about Moses", { force: true });
    await presses("", ".wish-box button");
    await presses("Start the game", ".themed .btn");
    await page.locator("input[type=email]").waitFor(); // a quiz of their own is kept with an account
    await page.locator("header .back").click(); // not now: what was found is still there
    await page.locator("dialog .themed").waitFor({ state: "attached" });
    await presses("Start the game", ".themed .btn");
    await page.locator("input[type=email]").waitFor();
    await page.evaluate(() => fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ana", email: `ana-${crypto.randomUUID()}@example.com`, password: "o-parola-buna" }) }));
    await page.reload(); // as Google sends people back
    await presses("Start the game", ".themed .btn");
    await page.locator("#name").waitFor();
    const mine = await page.evaluate(async () => (await (await fetch("/api/quizzes?mine")).json()) as { public: boolean }[]);
    expect(mine.map((q) => q.public)).toEqual([false]);
    await page.goto(SITE); // that is behind them
    await page.locator(".play-now button").waitFor();
    await Bun.sleep(300);
    expect(await page.locator("dialog").count()).toBe(0);
  }), 60_000);

  test("whoever leaves the sign-in that a theme asked for, and signs in later for something else, has no window open by itself", () => visit(async (page) => {
    const themed = JSON.stringify({ code: "new", wish: "Moses", title: { ro: "Moise", en: "Moses" }, list: [], out: [], wanted: 0, signs: "points" }), signs = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("bq:next")!).signs ?? null);
    await page.goto(`${SITE}/quizzes`);
    await page.evaluate((kept) => sessionStorage.setItem("bq:next", kept), themed);
    await page.reload(); // back without an account
    await page.waitForFunction(() => !JSON.parse(sessionStorage.getItem("bq:next")!).signs);
    await signUp(page, "Ana");
    await page.goto(SITE);
    await page.locator(".play-now button").waitFor();
    await Bun.sleep(300);
    expect([await page.locator("dialog").count(), await signs()]).toEqual([0, null]);
  }));

  test("behind Settings, each on a screen of its own: what the questions are from and how hard they are, and the country; both are there when the game begins", () => visit(async (page) => {
    await toWho(page, "Win the map", ["The Beginnings", "The Prophets"]);
    const change = async (what: string) => { await button(page, "Settings").click(); await asksFor(page, "Game settings"); await answer(page, what); };
    await change("Categories");
    await asksFor(page, "Pick your questions");
    // A whole Testament with one press, which the pictures under it show; changed there, it is none any more.
    const pressed = (what: string) => page.locator(`${what}[aria-pressed="true"]`).allInnerTexts();
    expect(await pressed(".testaments button")).toEqual([]);
    await page.locator(".testaments button", { hasText: "The New Testament" }).click();
    expect([await pressed(".testaments button"), (await pressed(".cat")).length]).toEqual([["The New Testament"], 2]);
    await page.locator(".testaments button", { hasText: "The Old Testament" }).click();
    expect([await pressed(".testaments button"), (await pressed(".cat")).length]).toEqual([["The Old Testament"], 4]);
    for (const name of ["Heroes and Kings", "Psalms and Wisdom", "The Prophets"]) await page.locator(".cat", { hasText: name }).click();
    expect(await pressed(".testaments button")).toEqual([]);
    // How hard: folded, all of them until some are taken out; with none left nothing goes on.
    expect([await page.locator(".hardness-key").innerText(), await page.locator(".hardness-of").count()]).toEqual(["Difficulty\nAll", 0]);
    await page.locator(".hardness-key").click();
    expect(await pressed(".hardness-of button")).toEqual(["Easy", "Medium", "Hard"]);
    for (const name of ["Easy", "Medium", "Hard"]) await page.locator(".hardness-of button", { hasText: name }).click();
    expect([await page.locator(".cats-on").innerText(), await page.locator(".cats-on").isDisabled()]).toEqual(["Pick at least one difficulty", true]);
    for (const name of ["Hard", "Easy"]) await page.locator(".hardness-of button", { hasText: name }).click();
    expect(await page.locator(".hardness-key span").innerText()).toBe("Easy, Hard");
    await page.locator(".cats-on").click();
    await asksFor(page, "Who are you playing with?");
    await change("Map");
    await asksFor(page, "Which map do you play on?");
    await page.locator(".find-country input").fill("roma");
    await page.locator(".countries li button", { hasText: "Romania" }).click();
    await asksFor(page, "Who are you playing with?");
    await button(page, "Settings").click();
    await asksFor(page, "Game settings");
    expect((await page.locator(".pick").allInnerTexts()).map((text) => text.split(/\s*\n\s*/))).toEqual([["Map", "Romania"], ["Categories", "The Beginnings · Easy, Hard"]]);
    await page.evaluate(() => history.back());
    await asksFor(page, "Who are you playing with?");
    await answer(page, "With my friends");
    await asksFor(page, "Pick a quiz");
    await answer(page, "Surprise questions");
    await page.locator("#name").waitFor();
    const code = page.url().slice(-6), seat = await Seat.player(code, { name: "Dan" });
    expect(seat.view!.title.en).toBe("The Beginnings: easy and hard questions"); // with no number of questions: a battle asks for as long as it lasts
    expect(await page.evaluate(() => [localStorage.getItem("bq:country"), localStorage.getItem("bq:parts"), localStorage.getItem("bq:levels")])).toEqual(["RO", "b", "13"]);
  }));

  test("somebody whose name is taken in the lobby comes in under a playful one, and still plays for their own rating", () => visit(async (page) => {
    await signUp(page, "Miriam");
    const taken = `Brave ${crypto.randomUUID().slice(0, 8)}`, { code } = (await new Person().send("POST", "/api/online", { quizId: "random-8" })).body, other = await Seat.player(code, { name: taken, shown: true });
    await page.evaluate((name) => localStorage.setItem("bq:seen-as", name), taken);
    await page.goto(`${SITE}/${code}`);
    await page.locator(".who-is-here .me").waitFor();
    const mine = await called(page), me = await page.evaluate(async () => (await (await fetch("/api/me")).json()).id);
    expect(mine).not.toBe(taken);
    let kept: { name: string; rated?: string }[] = [];
    for (const end = Date.now() + 5000; !kept.some((p) => p.name === mine) && Date.now() < end; await Bun.sleep(100)) kept = JSON.parse((await sql(`SELECT value FROM public.live WHERE name = '${code}' AND key = 'players'`))[0]?.value ?? "[]");
    expect(kept.find((p) => p.name === mine)?.rated).toBe(me);
    other.leave();
  }));

  test("the gear of the waiting room changes the name that the strangers there see, and says so only there", () => visit(async (page) => {
    await online(page, "random-9");
    const given = await called(page);
    expect(await page.locator("main").innerText()).not.toContain("see your name");
    await callMe(page, "Quiet Quail");
    expect([await called(page), given === "Quiet Quail"]).toEqual(["Quiet Quail", false]);
  }));

  test("Back leads from each screen to the one before, and out of the window, and no game was begun by any of it", () => visit(async (page) => {
    await page.goto(`${SITE}/quizzes`);
    const quiz = page.locator(".covers .cover").first(), back = () => page.evaluate(() => history.back()); // the phone's own way back
    await quiz.click();
    await asksFor(page, "What would you like to play?");
    await answer(page, "Win the map");
    await asksFor(page, "Who are you playing with?");
    await button(page, "Settings").click();
    await asksFor(page, "Which map do you play on?");
    await back();
    await asksFor(page, "Who are you playing with?");
    await page.locator("dialog").getByRole("button", { name: "Back", exact: true }).click();
    await asksFor(page, "What would you like to play?");
    await back();
    await page.locator("dialog").waitFor({ state: "detached" });
    expect(new URL(page.url()).pathname).toBe("/en/quizzes");
  }));

  test("on a quiz's own page too, and there the way back covers nothing of what is beside it", () => visit(async (page) => {
    await page.goto(`${SITE}/en/quiz/rc-people-adam-1`);
    await asksFor(page, "What would you like to play?");
    await answer(page, "Win the map");
    await asksFor(page, "Who are you playing with?");
    for (const width of [360, 402, 700, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => {
        const its = document.querySelector(".start-here > .back")!.getBoundingClientRect();
        return [...document.querySelectorAll(".asks-now")].filter((one) => { const r = one.getBoundingClientRect(); return getComputedStyle(one).visibility === "visible" && r.x < its.right && r.right > its.x && r.y < its.bottom && r.bottom > its.y; }).map((one) => one.className || one.tagName);
      })).toEqual([]);
    }
    await page.locator(".start-here > .back").click();
    await asksFor(page, "What would you like to play?");
  }));



  test("a quiz that doesn't move on by itself has its switch off in the settings of a game with friends; its questions keep their clock, and Next is only for whoever started it", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const ask = { type: "question", text: both("Who built the ark?"), seconds: 60, options: [{ text: both("Noah"), correct: true }, { text: both("Moses") }] };
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("The ark"), autoAdvance: false, slides: [ask, ask] })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, friends: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true })]);
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Ana");
    await goIn(page);
    const press = (what: ReturnType<Page["locator"]>) => what.dispatchEvent("click"); // this browser knows no layers: a real press would meet what lies under the window
    const itself = page.locator(".switch", { hasText: "moves on by itself" }), is = (on: boolean) => page.locator(`dialog[open] .switch[aria-checked="${on}"]`, { hasText: "moves on by itself" }).waitFor();
    await button(page, "Start the game").waitFor();
    expect(await itself.count()).toBe(0); // only behind the gear, where whoever only hosts has it
    await button(page, "Game settings").click();
    await is(false);
    expect(await page.locator(".host-settings :is(h3, .people h2)").allInnerTexts()).toEqual(["Pace of the game", "The map", "Is everyone in the same room?", "Sound and music", "1 player"]);
    await press(itself);
    await is(true);
    await press(itself);
    await is(false);
    await press(page.locator(".dialog-close"));
    await itself.waitFor({ state: "detached" });
    const dan = await Seat.player(code, { name: "Dan" });
    await button(page, "Start the game").click();
    await page.locator("button.tile:not([disabled])").first().waitFor({ timeout: 15_000 });
    await page.locator(".time b").waitFor(); // its clock
    expect(await page.locator(".mine-foot .go").count()).toBe(0);
    dan.answer(0);
    await page.locator("button.tile").first().click();
    await dan.phase("reveal");
    await page.getByText("Press when ready").waitFor();
    expect([dan.view!.movesAt, dan.view!.me!.result!.points > 500, await page.locator(".hold-on").count()]).toEqual([0, true, 0]);
    dan.next();
    await Bun.sleep(750); // sooner, a press is taken for the second one of a double tap
    expect([dan.view!.phase, dan.view!.index]).toEqual(["reveal", 0]);
    await button(page, "Next").click();
    await dan.phase("board");
  }));

  test("the second press of a double tap answers nothing on the screen that has just come: no game begins", () => visit(async (page) => {
    await page.goto(SITE);
    await page.evaluate(() => localStorage.setItem("bq:parts", "j")); // chosen before, so they are not asked for
    await page.goto(`${SITE}/play`);
    await asksFor(page, "What would you like to play?");
    const tap = () => page.evaluate(() => { document.querySelector(".pick")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })); });
    await tap();
    await page.locator(".asks-now").filter({ hasText: "Who are you playing with?" }).waitFor();
    await tap();
    await Bun.sleep(700);
    expect([new URL(page.url()).pathname, await page.locator(".asks-now").innerText()]).toEqual(["/en/play", "Who are you playing with?"]);
    await tap(); // now it is meant
    await page.waitForURL(/\/en\/\d{6}$/);
  }));

  test("a quiz of one question is enough for a battle: alone, its player chooses a base, a region, and answers; who attacks whom stands over each question, and no number of them anywhere", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const ask = { type: "question", text: both("Who built the ark?"), options: [{ text: both("Noah"), correct: true }, { text: both("Moses") }] };
    const { id } = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("The ark"), slides: [ask] })).body;
    await sql(`UPDATE quiz SET public = 1 WHERE id = '${id}'`);
    await page.goto(`${SITE}/quiz/${id}`);
    await asksFor(page, "What would you like to play?");
    await answer(page, "Win the map");
    await asksFor(page, "Who are you playing with?");
    await answer(page, "Just me");
    /** Until it is their turn to choose, whenever that comes. */
    const chooses = async (title: string) => {
      await page.locator(".map-says h1", { hasText: title }).waitFor({ timeout: 30_000 });
      await Bun.sleep(450); // a press that came too soon was meant for what stood there before
      await page.locator(".land-map [role=button]").first().dispatchEvent("keydown", { key: "Enter" });
    };
    await chooses("Choose where your base stands!");
    await page.locator(".map-says h1", { hasText: "Your base is in" }).waitFor();
    expect([await page.locator(".land-map .pour").count(), await page.locator(".land-map .tower.rises").count() > 0, await page.locator(".sides .me .tower-sign:not(.gone)").count()]).toEqual([1, true, 3]); // its land fills with their colour, and its towers rise
    await chooses("Pick a free region!");
    await page.locator(".fight", { hasText: "Answer right to win your region" }).waitFor({ timeout: 30_000 });
    await page.locator(".turn h1", { hasText: "Who built the ark?" }).waitFor();
    expect([await page.locator(".fight li").count(), await page.locator(".nth").count()]).toEqual([3, 0]);
    await page.locator("button.tile", { hasText: "Noah" }).click({ timeout: 15_000 });
    await page.locator(".says", { hasText: "The region is yours!" }).waitFor();
    await page.locator(".fight .me .knew").waitFor();
    expect(await page.locator("#app").innerText()).not.toMatch(/\d+ (of|din) \d+|\d+\/\d+/);
    await sql(`DELETE FROM quiz WHERE id = '${id}'`);
  }));

  test("a start that fails says so and leaves everything as it was, so that the same press tries again", () => visit(async (page) => {
    await toWho(page, "Quiz for points", ["The Prophets"]);
    let sent = () => {}; const asked = new Promise<void>((ok) => (sent = ok));
    let reply = () => {}; const held = new Promise<void>((ok) => (reply = ok));
    await page.route(/\/online$/, async (route) => { if (route.request().method() === "GET") return route.continue(); sent(); await held; return route.abort(); });
    await answer(page, "With players online");
    await asked;
    expect(await page.locator(".pick:disabled").count()).toBe(0); // what is disabled loses the keys, and never gets them back
    reply();
    await page.locator(".way-asks .error").waitFor();
    await page.unroute(/\/online$/);
    await answer(page, "With players online");
    await page.locator(".online-lobby").waitFor();
  }));

  test("a quiz of one's own opens the same window, without the ways that are only for the public ones", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.goto(`${SITE}/quizzes`);
    await page.locator(".covers .cover", { hasNotText: "Random" }).first().click(); // the general ones, drawn anew for each game, can't be copied
    await button(page, "Copy to my quizzes").click();
    await page.waitForURL(/\/panel\/.+/);
    const start = async (named: string) => {
      await button(page, named).first().click();
      await asksFor(page, "What would you like to play?");
      await answer(page, "Quiz for points");
      await asksFor(page, "Who are you playing with?");
      const ways = await page.locator(".pick b").allInnerTexts(), rest = await page.locator("dialog").getByText(/leaderboard|Copy to my quizzes/).count();
      return [...ways, rest, await page.locator(".quiz-dialog h2").innerText()];
    };
    const name = (await start("Start the game")).at(-1)!;
    await page.goto(`${SITE}/panel`);
    expect(await start("Start")).toEqual(["Just me", "With my friends", 0, name]);
  }));
});

describe("the address says the language", () => {
  test("in English each page opened is under /en/; another language keeps the page, and Back and a reload keep the language", () => visit(async (page) => {
    await page.goto(`${SITE}/`);
    await at(page, "/en/"); // this browser asks for English
    expect(await page.locator("a").evaluateAll((all) => all.map((a) => a.getAttribute("href")!).filter((to) => to.startsWith("/") && !to.startsWith("/en/")))).toEqual([]);
    await page.locator('a[href="/en/assistants"]').first().click();
    await at(page, "/en/assistants");
    await page.locator('.leaflet a[href="/en/terms"]').click(); // a link inside a text
    await at(page, "/en/terms");
    await speakOn(page, "ro");
    await at(page, "/terms");
    await page.getByRole("heading", { name: "Termeni de folosire" }).waitFor();
    await page.evaluate("history.back()"); // to a page that was open in English
    await at(page, "/assistants");
    expect(await page.evaluate("document.documentElement.lang")).toBe("ro");
    await page.reload();
    await at(page, "/assistants");
    expect(await page.evaluate("document.documentElement.lang")).toBe("ro");
  }));

  test("Back pressed at the very moment a window closes still leads to the page before", () => visit(async (page) => {
    await page.goto(`${SITE}/en/assistants`);
    await page.locator('.leaflet a[href="/en/terms"]').click();
    await at(page, "/en/terms");
    for (const close of ["#language-ro", ".dialog-close"]) {
      await page.locator("header .language").click();
      await page.locator(`dialog[open] ${close}`).waitFor();
      await page.waitForFunction("history.state?.held === 1");
      // A slow phone takes a while to put the window's own step away: here the press comes before it has begun.
      await page.evaluate((close) => (document.querySelector<HTMLElement>(`dialog[open] ${close}`)!.click(), history.back()), close);
      await at(page, "/assistants");
      expect(await page.locator("dialog").count()).toBe(0);
      await page.locator('.leaflet a[href="/terms"]').click();
      await at(page, "/terms");
    }
  }));

  test("an address with /en/ is in English for who chose Romanian too, and their choice stays; the installed app goes by the choice", () => visit(async (page) => {
    const lang = () => page.evaluate("document.documentElement.lang");
    await page.goto(`${SITE}/?app=ro`); // the first time the app is opened: nothing is chosen in it yet
    await at(page, "/");
    expect([await lang(), await page.evaluate("location.search")]).toEqual(["ro", ""]);
    await page.reload(); // as the app does by itself for a new version
    await at(page, "/");
    expect(await lang()).toBe("ro");
    await speakOn(page, "en");
    await at(page, "/en/");
    await speakOn(page, "ro");
    await page.goto(`${SITE}/en/terms`);
    await at(page, "/en/terms");
    expect(await lang()).toBe("en");
    await page.reload();
    expect(await lang()).toBe("en");
    await page.goto(`${SITE}/terms`);
    await at(page, "/terms");
    expect(await lang()).toBe("ro");
    await page.goto(`${SITE}/en/?app=en`);
    await at(page, "/");
    expect(await lang()).toBe("ro");
  }));

  test("an invitation carries the language it is sent in, and the code to scan none", () => visit(async (page) => {
    const { code } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    await page.goto(`${SITE}/${code}`);
    await page.locator("#name").fill("Ana");
    await goIn(page);
    const send = page.locator('.invites a[href^="https://wa.me/"]');
    await send.waitFor();
    expect(decodeURIComponent((await send.getAttribute("href"))!)).toEndWith(` ${SITE}/en/${code}`);
    await page.locator(".card.invite").click(); // the code to scan, larger
    expect([(await page.locator("dialog .the-code").innerText()).replace(/\D/g, ""), await page.locator("dialog .qr").getAttribute("aria-label")]).toEqual([code, `${SITE}/${code}`]);
    await page.locator("dialog .dialog-close").dispatchEvent("click");
    await page.locator("dialog").waitFor({ state: "detached" });
    await speakOn(page, "ro");
    expect(decodeURIComponent((await send.getAttribute("href"))!)).toEndWith(` ${SITE}/${code}`);
    const hall = (await new Person().send("POST", "/api/games", { quizId: READY })).body.code; // an online game has no big screen
    await page.goto(`${SITE}/en/screen/${hall}`);
    expect(await page.locator("svg.qr").getAttribute("aria-label")).toEndWith(` ${SITE}/${hall}`);
  }));

  test("the big screen has the address in one piece, the QR code, then the game's code, and a button that copies the link to this very game", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body, host = await Seat.open(code, { role: "host", token, lang: "en" });
    await page.goto(`${SITE}/screen/${code}`);
    await page.locator(".big-start .link").click();
    await page.evaluate("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => void (window.copied = text) } })");
    expect(await page.locator(".join-host").evaluate((el) => [el.textContent, el.childElementCount])).toEqual([new URL(SITE).host, 0]); // nowhere to break it
    expect(await page.locator(".join-ways").evaluate((el) => [...el.children].map((one) => one.classList[0] ?? one.getAttribute("class")))).toEqual(["join-scan", "qr", "join-with"]);
    await page.locator(".join-where button").click();
    await page.getByText("Link copied").waitFor();
    expect(await page.evaluate("window.copied")).toBe(`${SITE}/en/${code}`);
    const people = await Promise.all(Array.from({ length: 3 }, () => Seat.player(code)));
    await page.waitForFunction(() => document.querySelectorAll(".lobby-people li").length === 3);
    host.say({ t: "teams", teams: 2 }); // the teams take the room: all of it is still there
    await page.waitForFunction(() => document.querySelectorAll(".lobby-teams section").length === 2);
    expect(await page.locator(".join-ways").evaluate((el) => [...el.children].map((one) => one.classList[0] ?? one.getAttribute("class")))).toEqual(["join-where", "qr", "join-with"]);
    for (const seat of [host, ...people]) seat.leave();
  }));

  test("an invitation to a team carries the language too, and lets in whoever changes it on the way", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
    const host = await Seat.open(code, { role: "host", token });
    host.say({ t: "limit", players: 4 });
    const ana = await Seat.player(code);
    ana.say({ t: "create" });
    await ana.until((s) => Boolean(s.view?.me?.own));
    const { own } = ana.view!.me!;
    await page.goto(`${SITE}/en/${code}?team=${own!.key}`);
    await page.fill("#name", "Dan");
    await speakOn(page, "ro");
    await at(page, `/${code}`);
    expect([await page.inputValue("#name"), await page.evaluate("location.search")]).toEqual(["Dan", `?team=${own!.key}`]);
    await page.locator("form button[type=submit]").click();
    const send = page.locator('.team-invite a[href^="https://wa.me/"]');
    await send.waitFor();
    for (const [id, home] of [["en", `${SITE}/en/`], ["ro", `${SITE}/`]] as const) {
      await speakOn(page, id);
      expect(decodeURIComponent((await send.getAttribute("href"))!)).toContain(` ${home}${code}?team=`);
    }
    ana.leave(), host.leave();
  }));

  test("a game is in its host's language until its player chooses another, which stays; the big screen always follows the host", () => visit(async (page) => {
    const spoken = (id: string) => page.waitForFunction((id) => document.documentElement.lang === id, id);
    const open = async (lang: "ro" | "en") => {
      const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
      return { code, host: await Seat.open(code, { role: "host", token, lang }) };
    };
    const { code, host } = await open("ro");
    await page.goto(`${SITE}/${code}`);
    await spoken("ro"); // though this browser asks for English
    await at(page, `/${code}`);
    await page.locator(".name-field input").fill("Ana");
    await page.locator("form button[type=submit]").click();
    await host.until((s) => s.view?.players === 1);
    host.say({ t: "lang", lang: "en" });
    await spoken("en");
    host.say({ t: "lang", lang: "ro" });
    await spoken("ro");
    await speakOn(page, "en");
    await at(page, `/en/${code}`);
    host.next();
    await page.locator("header.on").waitFor(); // told more since, always with the host's language
    await page.reload();
    await page.locator("header.on").waitFor();
    expect(await page.evaluate("document.documentElement.lang")).toBe("en");
    expect(host.view?.players).toBe(1);
    const other = await open("ro"); // the next game, by a link without a language
    await page.goto(`${SITE}/${other.code}`);
    await page.locator(".name-field").waitFor();
    expect(await page.evaluate("document.documentElement.lang")).toBe("en");
    await page.goto(`${SITE}/en/screen/${other.code}`); // the big screen, opened in this same browser
    await spoken("ro");
    other.host.say({ t: "lang", lang: "en" });
    await spoken("en");
    expect(await page.evaluate("localStorage.getItem('bq:lang')")).toBe("en");
    for (const seat of [host, other.host]) seat.leave();
  }));

  test("a typed code is asked for again by itself while its game is at another copy of the site, which cannot be asked for a moment; any other failure is told at once", () =>
    visit(async (page) => {
      const { code } = (await new Person().send("POST", "/api/games", { quizId: READY })).body, asked: number[] = [];
      await page.route(new RegExp(`/games/${code}$`), (route) => (asked.push(Date.now()), asked.length < 4 ? route.fulfill({ status: 503, json: { error: "server", again: true } }) : route.continue()));
      await page.goto(`${SITE}/en/`);
      await button(page, "I have a code").click();
      await page.locator("#code").fill(code);
      await page.waitForURL(`**/${code}`);
      expect(asked.length).toBeGreaterThanOrEqual(4);
      await page.unroute(new RegExp(`/games/${code}$`));
      await page.route(/\/games\/100001$/, (route) => route.fulfill({ status: 503, json: { error: "server" } }));
      await page.goto(`${SITE}/en/`);
      await button(page, "I have a code").click();
      expect(await page.evaluate("document.activeElement.id")).toBe("code"); // ready to be typed in
      await page.locator("#code").fill("100001");
      await page.locator("#code-error:not(:empty)").waitFor();
    }));

  test("out of a game whose host speaks another language, the site is in the person's own again", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body, host = await Seat.open(code, { role: "host", token, lang: "ro" });
    await page.goto(`${SITE}/`);
    await button(page, "I have a code").click();
    await page.locator("#code").fill(code);
    await at(page, `/${code}`);
    await page.locator("header .back").click();
    await at(page, "/en/");
    expect(await page.evaluate("[document.documentElement.lang, localStorage.getItem('bq:lang')]")).toEqual(["en", null]);
    host.leave();
  }));

  test("the installed app keeps its language when it loads again", () => visit(async (page) => {
    await page.goto(`${SITE}/?app=ro`); // this browser asks for English, and nothing was chosen in it
    await at(page, "/");
    await page.goto(`${SITE}/panel`); // as after signing in with Google
    await at(page, "/panel");
    await page.reload();
    await at(page, "/panel");
    expect(await page.evaluate("document.documentElement.lang")).toBe("ro");
  }));

  test("a domain with a name of its own has it at the top of the page and in its title, in Romanian; in English all have one", () => visit(async (page) => {
    const names = () => page.evaluate(() => [document.querySelector("header .logo")!.textContent, document.title, document.querySelector<HTMLMetaElement>("meta[name=apple-mobile-web-app-title]")!.content]);
    await page.goto(`${SITE.replace("127.0.0.1", "resurse.localhost")}/quizzes?app=ro`);
    await page.locator("header .language").waitFor();
    expect(await names()).toEqual(["Joc Biblic", expect.stringMatching(/ · Joc Biblic$/), "Joc Biblic"]);
    await speakOn(page, "en");
    expect(await names()).toEqual(["Bible Quiz", expect.stringMatching(/ · Bible Quiz$/), "Bible Quiz"]);
  }));
});

describe("in a game", () => {
  test("a question is reported from an icon at the top, and a report begun before waits there", () => visit(async (page) => {
    const quizId = READY;
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const bug = page.locator("header .report-open"), box = page.locator("#report-answer"), dialog = page.locator("dialog");
    const close = async () => (await dialog.getByRole("button", { name: "Close", exact: true }).click(), await dialog.waitFor({ state: "detached" }));
    const number = (n: number) => page.locator(".mine-foot .nth > :first-child", { hasText: new RegExp(`^${n}/`) }).waitFor({ state: "attached", timeout: 10_000 });
    const answered = async () => {
      await page.locator("button.tile:not([disabled])").first().click({ timeout: 10_000 });
      await page.locator(".go").waitFor({ timeout: 10_000 });
    };
    await number(1);
    await answered();
    expect([await bug.getAttribute("aria-label"), (await bug.innerText()).trim()]).toEqual(["Report a mistake", ""]);
    await bug.click();
    await box.fill("Noah");
    await close();
    await number(2); // the game waited for the window, and goes on once it is closed
    await answered();
    expect(await bug.getAttribute("aria-label")).toBe("Finish your report");
    await bug.click();
    const choices = dialog.locator(".report-list button");
    expect(await choices.count()).toBe(2);
    await choices.filter({ hasText: "You started writing" }).click();
    expect(await box.inputValue()).toBe("Noah");
    await dialog.getByRole("button", { name: "Send", exact: true }).click();
    await dialog.getByText("Thank you, it's sent!").waitFor();
    await close();
    await number(3);
    await answered();
    expect(await bug.getAttribute("aria-label")).toBe("Report a mistake");
  }));

  test("a Bible verse opens alone once the answer is shown, in its chapter for whoever asks for the context, and closing it leaves the same answer on the screen", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const asks = (words: string, more: object) => ({ type: "question", text: both(words), seconds: 60, ...more, options: [{ text: both("Yes"), correct: true }, { text: both("No") }] });
    const quizId = (await maker.send("POST", "/api/quizzes", {
      format: "bible-quiz/1", title: both("Verses"),
      slides: [asks("First?", { reference: both("John 3:16-17") }), asks("Second?", { explanation: both("Matthew was a tax collector.") }), asks("Third?", { explanation: both("“The LORD is my shepherd; I shall not want.” (Psalm 23:1)") })],
    })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const keys = page.locator(".verse-key, .opens"), dialog = page.locator("dialog");
    const number = (n: number) => page.locator(".mine-foot .nth > :first-child", { hasText: new RegExp(`^${n}/`) }).waitFor({ state: "attached", timeout: 15_000 });
    const answer = async () => {
      const tile = page.locator("button.tile:not([disabled])").first();
      await tile.waitFor({ timeout: 10_000 });
      expect(await keys.count()).toBe(0); // nothing says where the answer is before it is shown
      await tile.click();
      await page.locator(".go").waitFor({ timeout: 10_000 });
    };
    const verses = () => dialog.locator(".bible-text > p:not(.fine)"), title = async () => (await dialog.locator("h2").innerText()).replaceAll("\u2060", ""); // a reference never breaks at its hyphen
    /** Opens it: only what the reference names is there. Then the context, with the same verses marked in it, and back. */
    const read = async (key: string, reference: string, chapter: string, only: string) => {
      await page.locator(key).click();
      await dialog.locator(".meant").first().waitFor();
      const count = await verses().count();
      expect([await title(), await dialog.locator(".meant").count()]).toEqual([reference, count]);
      await button(page, "Show the context").click();
      await button(page, only).waitFor();
      expect([await title(), await dialog.locator(".meant").count()]).toEqual([chapter, count]);
      expect(await verses().count()).toBeGreaterThan(count);
      const marked = await dialog.locator(".meant b").allInnerTexts();
      await button(page, only).dispatchEvent("click"); // under a whole chapter, which this browser lays out in its full height
      await button(page, "Show the context").waitFor();
      expect([await title(), await verses().count()]).toEqual([reference, count]);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.waitFor({ state: "detached" });
      return marked;
    };
    await number(1);
    await answer();
    expect(await page.locator(".turn > :is(.turn-top, .turn-mid, .turn-why, .tiles, .turn-note)").evaluateAll((parts) => parts.map((part) => part.className.split(" ")[0]))).toEqual(["turn-top", "turn-mid", "turn-why", "tiles"]); // the verse in the middle, right above the answers
    expect(await read(".turn-why .verse-key", "John 3:16-17", "John 3", "Show only the verses")).toEqual(["16", "17"]);
    const closed = Date.now();
    await number(2);
    expect(Date.now() - closed).toBeGreaterThan(2000); // the answer has its whole time again, and does not make way at once
    await answer();
    expect([await keys.count(), await page.locator(".why-sheet p").innerText()]).toEqual([0, "Matthew was a tax collector."]);
    await page.locator(".go").click();
    await number(3);
    await answer();
    expect(await read(".why-sheet .opens", "Psalms 23:1", "Psalms 23", "Show only the verse")).toEqual(["1"]);
    expect(await page.locator(".mine-foot .nth > :first-child").innerText()).toBe("3/3");
  }));

  test("the verse that whoever leads opens comes up on a friend's phone, in the language of that phone, and closes with theirs; closed there before, it stays closed", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("Verses"), slides: [1, 2].map((n) => ({ type: "question", text: both(`Number ${n}?`), seconds: 60, reference: both("John 3:16"), options: [{ text: both("Yes"), correct: true }, { text: both("No") }] })) })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, friends: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(() => localStorage.setItem("bq:lang", "en")); // chosen here; whoever leads has Romanian
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Ruth");
    await goIn(page);
    await page.locator(".who-is-here").waitFor();
    const leads = await Seat.player(code, { name: "Dan", host: token }), place = (verse: number) => ({ book: 42, chapter: 3, verses: [[[3, verse], [3, verse]]] }) as never;
    leads.say({ t: "lang", lang: "ro" });
    leads.say({ t: "auto", on: true });
    leads.next();
    const tile = page.locator("button.tile:not([disabled])").first(), dialog = page.locator("dialog");
    await tile.waitFor({ timeout: 10_000 });
    await Bun.sleep(Math.max(0, leads.view!.opensAt - Date.now() + 20));
    leads.answer(0);
    await tile.click();
    await leads.phase("reveal", 0);
    expect(await dialog.count()).toBe(0);
    leads.say({ t: "read", place: place(16) });
    await dialog.locator(".meant", { hasText: "For God so loved the world" }).waitFor();
    expect([await dialog.locator("h2").innerText(), await dialog.locator(".next-in").innerText()]).toEqual(["John 3:16", "All see it. The game waits."]);
    leads.say({ t: "read", place: null });
    await dialog.waitFor({ state: "detached" });
    leads.say({ t: "read", place: place(16) });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    expect([leads.view!.held, leads.view!.verse]).toEqual([true, place(16)]); // for the others it is still open
    await page.locator(".turn-why .verse-key").click(); // and there again for whoever wants it
    await dialog.locator("h2", { hasText: "John 3:16" }).waitFor();
    leads.say({ t: "read", place: place(17) }); // another one is new to everyone
    await dialog.locator("h2", { hasText: "John 3:17" }).waitFor();
    leads.say({ t: "read", place: null });
    await page.locator("button.tile:not([disabled])").first().waitFor({ timeout: 15_000 });
    expect(await dialog.count()).toBe(0);
    leads.leave();
  }));

  test("a Bible reference over two chapters opens all its verses, and one that names no verse there is opens the chapter", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("Verses"), slides: [{ type: "question", text: both("First?"), seconds: 60, reference: both("John 3:36-4:2; Psalm 23:99"), options: [{ text: both("Yes"), correct: true }, { text: both("No") }] }] })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    await page.locator("button.tile:not([disabled])").first().click({ timeout: 10_000 });
    await page.locator(".turn-why .verse-key").click({ timeout: 10_000 });
    const dialog = page.locator("dialog"), verses = dialog.locator(".bible-text > p:not(.fine)");
    await dialog.locator(".meant").first().waitFor();
    expect(await verses.locator("b").allInnerTexts()).toEqual(["36", "4:1", "4:2"]);
    await dialog.getByRole("button", { name: "Psalms 23:99" }).click();
    await dialog.locator("h2", { hasText: /^Psalms 23$/ }).waitFor();
    await verses.first().waitFor();
    expect([await verses.count(), await dialog.locator(".meant").count(), await dialog.locator("footer").count()]).toEqual([6, 0, 0]); // the whole psalm, and never an empty window
  }));

  test("the points stand at the top; new ones fly into them once the answer is told, after how many right ones there are in a row, and a wrong answer brings neither", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const ask = { type: "question", text: both("Who built the ark?"), seconds: 60, reference: both("Genesis 6:14"), options: [{ text: both("Noah"), correct: true }, { text: both("Moses") }] };
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("The ark"), slides: [ask, ask, ask] })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const said = () => page.locator("header .my-score > :first-child").innerText();
    /** Everything that stood in the score's place from the press until it is quiet again, one after another; "fly" is when points set out for it. */
    const play = async (n: number, choice: number) => {
      await page.locator(".mine-foot .nth > :first-child", { hasText: new RegExp(`^${n}/`) }).waitFor({ state: "attached", timeout: 10_000 });
      await page.locator("button.tile:not([disabled])").first().waitFor({ timeout: 10_000 });
      await page.evaluate(() => {
        const seen: string[] = ((window as any).seen = []), slot = document.querySelector("header .my-score")!;
        const look = () => { for (const now of [document.querySelector("header .flying") ? "fly" : "", slot.firstElementChild!.textContent!.replace(/ points?$/, "")]) if (now && now !== seen.at(-1) && !(now === "fly" && seen.includes("fly"))) seen.push(now); };
        look();
        new MutationObserver(look).observe(slot.parentElement!, { childList: true, subtree: true, characterData: true });
      });
      await page.locator("button.tile").nth(choice).click();
      await page.locator(".turn.told").waitFor();
      await page.locator(".hold-on").click(); // it waits, and the points come all the same
      await Bun.sleep(3700);
      return page.evaluate(() => (window as any).seen as string[]);
    };
    const on = () => page.locator(".go").click(), number = (words: string) => Number(words.replace(/\D/g, ""));
    const first = await play(1, 0), won = number(await said());
    expect(won).toBeGreaterThan(500);
    expect(first.slice(0, 2)).toEqual(["0", "fly"]);
    expect(number(first.at(-1)!)).toBe(won);
    await on();
    const second = await play(2, 0), had = first.at(-1)!, both2 = number(await said());
    expect(second.slice(0, 4)).toEqual([had, "2 in a row", had, "fly"]);
    expect(both2).toBeGreaterThan(won + 500);
    expect(second.slice(4).map(number)).toEqual(second.slice(4).map(number).sort((a, b) => a - b)); // they only grow
    await page.reload(); // opened again after the answer: the new points are there, and nothing flies a second time
    await page.locator(".turn.told").waitFor();
    expect([number(await said()), await page.locator(".in-a-row, .flying").count()]).toEqual([both2, 0]);
    await Bun.sleep(750); // the button takes no press in its first moment
    await on();
    expect(await play(3, 1)).toEqual([second.at(-1)!]);
  }), 45_000);

  test("with others the own place always stands beside the points, changes only as the new points land there, says how far it went up or down, and opens the leaderboard", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const ask = { type: "question", text: both("Who built the ark?"), seconds: 60, options: [{ text: both("Noah"), correct: true }, { text: both("Moses") }] };
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("The ark"), slides: [ask, { ...ask, points: 3000 }, { ...ask, points: 5000 }] })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId })).body;
    const host = await Seat.open(code, { role: "host", token }), ana = await Seat.player(code, { name: "Ana" });
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Rut");
    await goIn(page);
    await host.until((s) => s.view?.players === 2); // whoever comes after the start only watches
    host.next();
    const place = page.locator("header .my-score .my-place"), ready = page.locator("button.tile:not([disabled])").first();
    await ready.waitFor();
    expect(await place.innerText()).toContain("–"); // nobody has a point yet
    ana.answer(0);
    await page.locator("button.tile").nth(1).click(); // wrong: second
    await page.locator(".turn.told").waitFor();
    await place.getByText("2nd place").waitFor({ timeout: 5000 });
    expect(await place.locator(".by").count()).toBe(0); // the first place of all is no move
    /** The next question, and every place that stood there from its answers on: whether the new points had landed as it came, and by how many places it says that it moved. */
    const next = async (n: number, mine: number, hers: number) => {
      host.next();
      await page.locator(".mine-foot .nth > :first-child", { hasText: new RegExp(`^${n}/`) }).waitFor({ state: "attached" });
      await ready.waitFor();
      await page.evaluate(() => {
        const seen: string[] = ((window as any).seen = []), card = document.querySelector("header .my-score")!;
        const look = () => {
          const its = card.querySelector(".its-place"), by = its?.querySelector(".by")?.textContent;
          const now = [its?.querySelector(".long")?.textContent ?? "none", card.matches(".waits") && "waits", card.matches(".landed") && "landed", by && `${its!.matches(".went-up") ? "up" : its!.matches(".went-down") ? "down" : "?"} ${by}`].filter(Boolean).join(", ");
          if (now !== seen.at(-1)) seen.push(now);
        };
        look();
        new MutationObserver(look).observe(card, { childList: true, subtree: true, characterData: true, attributes: true });
      });
      await page.locator("button.tile").nth(mine).click();
      ana.answer(hers);
      await page.locator(".turn.told").waitFor();
      await Bun.sleep(3000);
      return page.evaluate(() => (window as any).seen as string[]);
    };
    const up = await next(2, 0, 1); // right, and worth more than all that Ana has
    expect([up[0], up.at(-1)]).toEqual(["2nd place", "1st place, landed, up 1"]);
    expect(up.filter((now) => now.startsWith("1st") && !now.includes("landed"))).toEqual([]);
    expect(up).toContain("2nd place, waits"); // so long the line under the verdict, which knows the new place, is not shown either
    const down = await next(3, 1, 0);
    expect([down[0], down.at(-1)]).toEqual(["1st place", "2nd place, down 1"]);
    expect([...up, ...down].filter((now) => now.startsWith("none"))).toEqual([]);
    await place.click();
    await page.locator(".live-board .rows li.me", { hasText: "Rut" }).waitFor({ timeout: 5000 });
    expect(await page.locator(".my-score :is(dialog, .flight)").count()).toBe(0); // in the card they would have its letters, which never break, and move with it
  }), 45_000);

  test("once the answer is told, a phone shows a graph of what everybody chose, its numbers count up to the right ones, the right answer is marked, and nothing of it shows before", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), both = (words: string) => ({ ro: words, en: words });
    const ask = { type: "question", text: both("Who built the ark?"), seconds: 60, options: ["Moses", "Noah, the son of a man called Lamech", "Abraham", "David"].map((name, n) => ({ text: both(name), correct: n === 1 })) };
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("The ark"), slides: [ask, ask] })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId })).body;
    const host = await Seat.open(code, { role: "host", token }), others = await Promise.all(Array.from({ length: 4 }, () => Seat.player(code)));
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Rut");
    await page.locator("form.join button[type=submit]").click();
    await page.locator("form.join").waitFor({ state: "detached" });
    host.next();
    await Promise.all(others.map((seat) => seat.phase("open", 0)));
    await Bun.sleep(Math.max(0, host.view!.opensAt - Date.now()) + 50);
    others.forEach((seat, n) => seat.answer(n ? 1 : 3)); // three are right, one says David
    await host.until((s) => s.view!.answered === 4 || s.heard.at(-1)!.includes('"answered":4'));
    const tile = page.locator("button.tile:not([disabled])").first();
    await tile.waitFor();
    expect(await page.locator(".graph, .bar").count()).toBe(0); // four have answered, and this phone hears nothing of what
    const shared = Number(await page.locator("main.turn").evaluate((turn) => (turn as HTMLElement).style.getPropertyValue("--part-top")));
    expect(shared).toBeCloseTo(0.3 + "Who built the ark?".length / 900, 5); // the graph to come takes nothing from the answers while they are read: long ones got small on a low phone
    await tile.click();
    await page.locator(".graph").waitFor();
    await page.locator(".graph .bar.is-right b", { hasText: "3" }).waitFor(); // they count up from 0, the last column's a little later
    await page.locator(".graph .bar.purple b", { hasText: "1" }).waitFor();
    expect(await page.locator(".graph .bar b").allInnerTexts()).toEqual(["1", "3", "0", "1"]);
    expect(await page.locator(".graph .bar").evaluateAll((bars) => bars.map((bar) => [bar.classList[1], Number((bar as HTMLElement).style.getPropertyValue("--part")).toFixed(2)]))).toEqual([["pink", "0.33"], ["orange", "1.00"], ["mint", "0.00"], ["purple", "0.33"]]);
    const marks = page.locator(".graph-feet > span");
    expect([await marks.nth(1).locator(".tick").count(), await marks.nth(0).locator(".oops").count(), await page.locator(".graph-feet :is(.tick, .oops)").count()]).toEqual([1, 1, 2]); // the right one, and their own
    host.next();
    await page.locator(".turn-after").waitFor();
    expect(await page.locator(".turn-after").getAttribute("style")).toBeNull(); // not the answers' own rows, too low for a leaderboard: the verse then lay over it
    expect(await page.locator(".graph").count()).toBe(0);
    host.say({ t: "end" });
  }));

  test("the big screen shows the graph too, and a phone whose player has nobody beside them shows none", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), { code, token } = (await maker.send("POST", "/api/games", { quizId: READY })).body;
    const host = await Seat.open(code, { role: "host", token });
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Rut");
    await page.locator("form.join button[type=submit]").click();
    await page.locator("form.join").waitFor({ state: "detached" });
    host.next();
    await page.locator("button.tile:not([disabled])").first().click();
    await page.locator(".turn.told").waitFor();
    expect(await page.locator(".graph").count()).toBe(0);
    host.say({ t: "end" });

    const hall = (await maker.send("POST", "/api/games", { quizId: READY })).body, leads = await Seat.open(hall.code, { role: "host", token: hall.token });
    const seats = await Promise.all(Array.from({ length: 5 }, () => Seat.player(hall.code)));
    await page.goto(`${SITE}/screen/${hall.code}`);
    leads.next();
    await leads.phase("open", 0);
    await page.locator(".tile").first().waitFor();
    seats.slice(1).forEach((seat) => seat.answer(0));
    await leads.until((s) => s.heard.at(-1)!.includes('"answered":4'));
    expect(await page.locator(".graph, .bar").count()).toBe(0);
    seats[0]!.answer(1);
    await page.locator(".bars .graph").waitFor();
    await page.locator(".bar.pink b", { hasText: "4" }).waitFor();
    await page.locator(".bar.orange b", { hasText: "1" }).waitFor();
    expect((await page.locator(".bar b").allInnerTexts()).slice(0, 2)).toEqual(["4", "1"]);
    expect(await page.locator(".bar").evaluateAll((bars) => bars.slice(0, 2).map((bar) => (bar as HTMLElement).style.getPropertyValue("--part")))).toEqual(["1", "0.25"]); // the highest one takes all the room
    expect(await page.locator(".graph-feet .tick").count()).toBe(1);
    leads.say({ t: "end" });
  }));

  /** A public quiz of one question, whose right answer is Noah, for as long as `run` takes. */
  const withQuiz = async (run: (quizId: string, board: () => Promise<any[]>) => Promise<void>) => {
    const quizId = `test-end-${crypto.randomUUID().slice(0, 8)}`, text = (s: string) => ({ ro: s, en: s });
    await sql(`INSERT INTO quiz (id, public, questions, data, created_at, updated_at) VALUES ('${quizId}', 1, 1, '${JSON.stringify({ format: "bible-quiz/1", title: text("The ark"), description: text(""), slides: [{ type: "question", text: text("Who built it?"), showText: true, seconds: 60, points: 1000, reference: text(""), options: [{ text: text("Noah"), correct: true }, { text: text("Lot"), correct: false }] }] })}', 0, 0)`);
    try {
      await run(quizId, async () => (await new Person().send("GET", `/api/quizzes/${quizId}/top`)).body.top);
    } finally {
      await sql(`DELETE FROM quiz WHERE id = '${quizId}'`);
    }
  };
  const end = (page: Page) => page.locator(".end-card");
  const plays = async (page: Page) => {
    await page.locator("button.tile:not([disabled])", { hasText: "Noah" }).click({ timeout: 10_000 });
    await page.locator(".end-acts").waitFor({ timeout: 15_000 });
  };
  const onBoard = async (board: () => Promise<any[]>) => { for (let i = 0; i < 80 && !(await board()).length; i++) await Bun.sleep(100); };
  const closes = (page: Page) => page.locator("dialog[open] .dialog-close").dispatchEvent("click");
  const over = (page: Page, as = "done") => page.evaluate((value) => localStorage.setItem("bq:opinion", value), as === "done" ? '{"at":2,"games":[]}' : as); // the two questions are behind them
  const startsAlone = async (page: Page, quizId: string) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/en/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/en/${code}`);
    return code as string;
  };
  const makesAccount = async (page: Page, email = `end-${crypto.randomUUID()}@example.com`) => {
    await button(page, "Create a new account").click();
    await page.locator("input[name=email]").fill(email);
    await page.locator("input[name=password]").fill("o-parola-buna");
    await page.locator("form.sign-in button[type=submit]").click();
    return email;
  };

  test("the end of somebody's first game is theirs: nothing but the result and what to do next. The two questions come in a window once they have stayed, or as they leave; each has a field and nothing else, and nobody is asked again", () => visit((page) => withQuiz(async (quizId) => {
    await startsAlone(page, quizId);
    await plays(page);
    const asks = page.locator("dialog .opinion"), field = asks.locator("textarea"), taps = (name: string) => asks.locator("button", { hasText: name }).dispatchEvent("click");
    const kept = () => sql(`SELECT liked, better, way FROM opinion WHERE quiz_id = '${quizId}'`), began = Date.now();
    expect([await page.locator(".finish button").allInnerTexts(), await page.locator("dialog[open]").count()]).toEqual([["Save your score", "Invite friends", "Play again", "Start a new game"], 0]);
    await asks.getByText("How did you like the game?").waitFor({ state: "attached", timeout: 15_000 });
    expect(Date.now() - began).toBeGreaterThan(6000); // they saw how it went
    expect(await asks.locator("[type=submit]").isDisabled()).toBe(true); // nothing is said yet
    expect([await asks.locator("button").allInnerTexts(), (await asks.locator(".fine").textContent())!.startsWith("Your feedback is anonymous.")]).toEqual([["Next", "No, thanks"], true]); // nothing to choose from: their own words
    await field.fill("It was too easy");
    await taps("Next");
    await asks.getByText("How could we make the game even more interesting?").waitFor({ state: "attached" });
    expect([await field.inputValue(), await kept()]).toEqual(["", [{ liked: "It was too easy", better: null, way: "alone" }]]);
    await page.reload(); // goes on where they were, as they leave the page
    await button(page, "Play again").click();
    await asks.getByText("How could we make the game even more interesting?").waitFor({ state: "attached" });
    await field.fill("Songs. More pictures");
    await taps("Send");
    await page.locator("dialog", { hasText: "Thank you!" }).waitFor({ state: "attached" });
    expect(await kept()).toEqual([{ liked: "It was too easy", better: "Songs. More pictures", way: "alone" }]);
    await plays(page); // what they had pressed came by itself
    await button(page, "Play again").click();
    await plays(page);
    expect(await asks.count()).toBe(0);
  })), 60_000);

  test("whoever passes the two questions over goes where they were going, and is not asked again; who could do neither in two games, as the next one came, is left alone too", () => visit((page) => withQuiz(async (quizId) => {
    const asks = page.locator("dialog .opinion"), at0 = (games: string[]) => over(page, JSON.stringify({ at: 0, games }));
    const code = await startsAlone(page, quizId);
    await at0(["123456-1", "123456-2"]);
    await plays(page);
    await button(page, "Play again").click();
    await page.locator("button.tile").first().waitFor();
    await at0(["123456-1"]); // once more
    await plays(page);
    await page.locator(".play-top .back").click();
    await asks.locator("button", { hasText: "No, thanks" }).dispatchEvent("click");
    await at(page, "/en/");
    await page.goto(`${SITE}/en/${code}`);
    await page.locator(".end-acts").waitFor({ timeout: 15_000 });
    await page.locator(".play-top .back").click();
    await at(page, "/en/");
    expect([await asks.count(), await sql(`SELECT 1 FROM opinion WHERE quiz_id = '${quizId}'`)]).toEqual([0, []]);
  })), 60_000);

  test("the end of a game alone makes one offer without an account; signed in, that game is kept and on the leaderboard, with its place among the ones beside it, and so are the next ones", () => visit((page) => withQuiz(async (quizId, board) => {
    const code = await startsAlone(page, quizId), card = end(page);
    await over(page);
    await plays(page);
    // The end asks for nothing: the offer is behind a button, as another game is.
    await button(page, "Play again").waitFor();
    expect(await page.locator("dialog[open]").count()).toBe(0);
    await button(page, "Save your score").click();
    await card.getByRole("button", { name: "Sign in" }).waitFor();
    expect([await card.getByRole("button").allInnerTexts(), await card.locator(".my-rank").count()]).toEqual([["Sign in"], 0]);
    await card.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Sign in and your score is saved and added to the leaderboard.").waitFor();
    await page.locator(".top .back").click(); // not now
    await card.getByRole("button", { name: "Sign in" }).click();
    const email = await makesAccount(page);
    await card.getByText("This result is kept in").waitFor();
    // A new account has no name yet: it is typed beside the words that say who sees it, and nothing is there before.
    await card.getByText("This name will be displayed on the leaderboard.").waitFor();
    expect(await board()).toEqual([]);
    await card.locator("#name").fill("Clever Fox");
    await card.getByRole("button", { name: "Save" }).click();
    await card.locator(".own-place").waitFor();
    expect((await board()).map((r) => [r.name, r.alone])).toEqual([["Clever Fox", true]]);
    expect((await board())[0].score).toBeWithin(200, 501);
    // Their place at this quiz, which leads to its leaderboard. The ranking of all goes by online games alone, and they have played none.
    expect([await card.locator(".own-place").innerText(), await card.locator(".my-rank").count(), await page.evaluate(async () => (await fetch("/api/me/rank")).json())]).toEqual(["1st place in this quiz", 0, { rungs: [], of: 0 }]);
    // Removed, it does not come back with the page; the next game goes there by itself.
    await page.goto(`${SITE}/en/top/${quizId}`);
    await button(page, "Remove my result").click();
    await page.locator("dialog").getByRole("button", { name: "Remove my result" }).click();
    await page.getByText("No results on the leaderboard yet.").waitFor();
    await page.goto(`${SITE}/en/${code}`);
    await page.reload();
    await button(page, "Play again").waitFor({ timeout: 15_000 });
    await button(page, "Your place").click();
    await card.getByText("This result is kept in").waitFor();
    expect(await board()).toEqual([]);
    await closes(page);
    await button(page, "Play again").click();
    await plays(page);
    await onBoard(board); // by itself: nobody opened anything
    expect((await board()).map((r) => r.name)).toEqual(["Clever Fox"]);
    // A page whose sign-in ended meanwhile, as in another window, removes nothing and says so.
    await page.goto(`${SITE}/en/top/${quizId}`);
    const cookies = await page.context().cookies();
    await button(page, "Remove my result").waitFor();
    await page.context().clearCookies();
    await button(page, "Remove my result").click();
    await page.locator("dialog").getByRole("button", { name: "Remove my result" }).click();
    await page.locator("[role=alert]", { hasText: /\w/ }).waitFor();
    expect(await board()).toHaveLength(1);
    await page.context().addCookies(cookies);
    // Off: no place is told, only the way back.
    await page.goto(`${SITE}/en/results`);
    await page.locator(".own").nth(1).locator("li").nth(1).waitFor(); // both games alone
    await page.getByRole("switch").click();
    await button(page, "Take me off").click();
    await page.getByText("You won't be on the leaderboard.").waitFor();
    expect([await board(), await sql(`SELECT count(*)::int AS n FROM solo_game s JOIN "user" u ON u.id = s.user_id WHERE u.email = '${email}'`)]).toEqual([[], [{ n: 2 }]]);
    await page.goto(`${SITE}/en/${code}`);
    await page.locator(".end-acts").waitFor({ timeout: 15_000 });
    await button(page, "Your place").click();
    await card.getByRole("button", { name: "Put me on the leaderboard" }).waitFor({ timeout: 15_000 });
    expect(await card.locator(".my-rank").count()).toBe(0);
    // Google sent them back without signing them in: the way to their game is still there.
    await page.evaluate(() => fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    await page.goto(`${SITE}/en/login?game=${code}&error=access_denied`);
    expect(await page.getByRole("link", { name: "Back to the result" }).getAttribute("href")).toContain(`/${code}`);
  })), 60_000);

  test("an online game too: a guest is offered to sign in at its end, and is then on the leaderboard with all its points", () => visit((page) => withQuiz(async (quizId, board) => {
    const { code } = (await new Person().send("POST", "/api/online", { quizId })).body, friend = await Seat.player(code, { shown: true });
    await page.goto(`${SITE}/en/${code}`);
    await page.locator(".online-lobby").waitFor();
    await over(page);
    await callMe(page, "Guest");
    friend.say({ t: "ready" });
    await page.getByRole("button", { name: "Let's start sooner" }).click();
    await page.locator("button.tile:not([disabled])", { hasText: "Noah" }).click({ timeout: 15_000 });
    friend.answer(1); // the question closes once everybody has answered
    await page.locator(".finish .moved").waitFor({ timeout: 25_000 });
    expect([await board(), await page.locator("main.finish h1").innerText(), await page.locator(".finish .moved").innerText()]).toEqual([[], "You won!", expect.stringMatching(/Your online score[\s\S]*1,020[\s\S]*\+20/)]);
    // The other one wants to play them again, and they see it beside their own button for that.
    const again = (await new Person().send("POST", "/api/online/again", { code, id: friend.joined!.id, token: friend.joined!.token })).body.code;
    await page.locator(".rematch").getByText(`${friend.name} wants a rematch!`).waitFor();
    await button(page, "Save your score").click();
    await end(page).getByText("Make an account to keep your points and your place in the ranking.").waitFor();
    await end(page).getByRole("button", { name: "Sign in" }).click();
    await makesAccount(page);
    await end(page).getByRole("button", { name: "Save" }).waitFor();
    expect(await end(page).locator("#name").inputValue()).toBe("Guest"); // as they were called in the game
    await end(page).getByRole("button", { name: "Save" }).click();
    await end(page).locator(".my-rank li.me", { hasText: /Guest\s*You\s*1,020/ }).waitFor();
    const [row, ...rest] = await board();
    expect([row.name, row.alone, rest]).toEqual(["Guest", false, []]);
    expect(row.score).toBeGreaterThan(500);
    await end(page).getByRole("button", { name: "How do I move up?" }).click();
    await page.locator("dialog").getByText("From third place on, points are lost.").last().waitFor();
    await page.locator("dialog:has(.rank-up) .dialog-close").last().dispatchEvent("click");
    await page.locator(".rank-up").waitFor({ state: "detached" });
    await closes(page);
    await button(page, "I want a rematch").click();
    await at(page, `/en/${again}`);
  })), 60_000);

  test("the ranking is one list with whoever looks at it, also without an account: what they won online is there, and goes with them into the account they make; their own results are a page of their own", () => visit(async (page) => {
    const mine = page.locator(".ranking li.me"), opens = async () => { await page.goto(`${SITE}/en/top`); await mine.waitFor(); };
    await page.goto(`${SITE}/en/`);
    await page.locator(".menu").getByRole("link", { name: "Ranking" }).click();
    await mine.waitFor();
    expect([await page.locator("main h1").innerText(), await page.locator("main ol, main ul, main h2").count(), await mine.count(), await mine.locator("strong").innerText(), await mine.locator("b").innerText()]).toEqual(["Ranking", 1, 1, expect.stringMatching(/^You\s*Only you see your place\. Sign in$/), expect.stringMatching(/^1,000\s*points$/)]);
    const key = crypto.randomUUID().replaceAll("-", "");
    await sql(`INSERT INTO guest_rating (guest, points, games, at, game, was) VALUES ('${secretHash(key)}', 1234, 3, ${Date.now()}, 'x', 1200)`);
    await page.evaluate((key) => localStorage.setItem("bq:guest", key), key); // as their online games left it
    await opens();
    expect(await mine.locator("b").innerText()).toMatch(/^1,234\s/);
    await signUp(page, "Silver Fir");
    await page.waitForFunction(() => localStorage.getItem("bq:guest") === null);
    await opens();
    expect([await mine.locator("strong").innerText(), await mine.locator("b").innerText()]).toEqual([expect.stringMatching(/^(Silver Fir\s*You|You\s*Only you see your place\. Change)$/), expect.stringMatching(/^1,234\s/)]);
    await page.goto(`${SITE}/en/account`);
    await page.locator('.my-account a[href="/en/results"]').click();
    await page.locator("h1", { hasText: "My results" }).waitFor();
    expect(await page.locator(".ranking, .my-rank").count()).toBe(0);
  }));

  test("an account from before, whose name never stood beside those words, sees it so where a game alone starts, and comes on with that game, not with older ones", () => visit((page) => withQuiz(async (quizId, board) => {
    await signUp(page, "Old Oak");
    const id = await page.evaluate(async () => (await (await fetch("/api/me")).json()).id);
    await sql(`UPDATE "user" SET "topName" = NULL WHERE id = '${id}'`);
    await sql(`INSERT INTO solo_game (id, user_id, quiz_id, title, score, hits, questions, at) VALUES ('before-${id}', '${id}', '${quizId}', '{"ro":"x","en":"x"}', 990, 1, 1, ${Date.now() - 1000})`);
    await page.goto(`${SITE}/en/quiz/${quizId}`);
    expect(await board()).toEqual([]);
    await asksFor(page, "What would you like to play?");
    await answer(page, "Quiz for points");
    await asksFor(page, "Who are you playing with?");
    await page.getByText("You'll be displayed on the leaderboard as Old Oak.").waitFor();
    await answer(page, "Just me");
    await plays(page);
    await onBoard(board);
    const [row, ...more] = await board();
    expect([row.name, row.score <= 500, more]).toEqual(["Old Oak", true, []]);
  })), 60_000);

  test("or it is asked before the lobby, and then goes straight in", () => visit((page) => withQuiz(async (quizId) => {
    await signUp(page, "Older Oak");
    const id = await page.evaluate(async () => (await (await fetch("/api/me")).json()).id), topName = async () => (await sql(`SELECT "topName" AS name FROM "user" WHERE id = '${id}'`))[0].name;
    await sql(`UPDATE "user" SET "topName" = NULL WHERE id = '${id}'`);
    const waits = async () => { await page.goto(`${SITE}/en/quiz/${quizId}`); await asksFor(page, "What would you like to play?"); await answer(page, "Quiz for points"); await asksFor(page, "Who are you playing with?"); await answer(page, "With players online"); };
    await waits();
    await page.locator("form.entry").getByText("This name will be displayed on the leaderboard.").waitFor();
    await page.waitForFunction("document.querySelector('#name').value"); // the form is there before the site has said who is signed in
    expect([await page.inputValue("#name"), await topName()]).toEqual(["Older Oak", null]);
    await goIn(page);
    await page.locator(".online-lobby").waitFor();
    expect([await called(page), await topName()]).toEqual(["Older Oak", "Older Oak"]);
    await waits();
    await page.locator(".online-lobby, form").first().waitFor();
    expect([await page.locator("form").count(), await called(page)]).toEqual([0, "Older Oak"]);
  })), 60_000);

  test("another language keeps the player in the game with the answers they chose, and is offered where the game is elsewhere or none", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), text = (ro: string, en: string) => ({ ro, en });
    const quizId = (await maker.send("POST", "/api/quizzes", {
      format: "bible-quiz/1", title: text("Corabia", "The ark"),
      slides: [{ type: "question", text: text("Cine a fost pe corabie?", "Who was on the ark?"), seconds: 60, options: [{ text: text("Noe", "Noah"), correct: true }, { text: text("Sem", "Shem"), correct: true }, { text: text("Avraam", "Abraham") }] }],
    })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, alone: true })).body;
    const language = page.locator("header .language"), chosen = page.locator("button.tile[aria-pressed=true]");
    const speak = async (id: "ro" | "en") => {
      await language.click();
      await page.locator(`#language-${id}`).click();
      await page.locator("dialog").waitFor({ state: "detached" });
    };
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    await at(page, `/en/${code}`);
    await page.locator("button.tile", { hasText: "Shem" }).click({ timeout: 10_000 });
    await speak("ro");
    expect([await page.locator(".sheet").innerText(), await chosen.count(), (await chosen.innerText()).trim()]).toEqual(["Cine a fost pe corabie?", 1, "Sem"]);
    await at(page, `/${code}`);

    const pass = JSON.parse((await page.evaluate((code) => localStorage.getItem(`bq:player:${code}`), code))!);
    const seat = await Seat.open(code, { role: "player", id: pass.id, token: pass.token });
    await page.getByRole("heading", { name: "Joci în altă fereastră" }).waitFor();
    await speak("en");
    await page.getByRole("heading", { name: "You're playing in another window" }).waitFor();
    await at(page, `/en/${code}`);
    seat.leave();

    await page.goto(`${SITE}/000001`);
    await page.locator("main.notice").waitFor();
    expect(await language.count()).toBe(1);
  }));

  test("the leaderboard opened while the big screen holds its breath waits for the answer as the screen does, and then has the new points", () => visit(async (page) => {
    const ana = await Person.signedUp("ana"), text = (en: string) => ({ ro: en, en });
    const slides = [{ type: "question", text: text("Who built the ark?"), options: [{ text: text("Lot") }, { text: text("Noah"), correct: true }], seconds: 60 }];
    const { id } = (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: text("Trial"), slides })).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: id, friends: true })).body;
    await Seat.open(code, { role: "screen" });
    const starter = await Seat.player(code, { name: "Eva", host: token });
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Dan");
    await goIn(page);
    await starter.until((s) => s.view!.players === 2 && s.view!.screens! > 0);
    starter.next();
    await page.locator(".tiles button").first().click(); // the page has the question
    // What stands there each time it changes: the leaderboard, and whether the answer was told by then.
    await page.evaluate(() => {
      const seen: [boolean, string][] = ((globalThis as any).seen = []);
      setInterval(() => {
        const board = document.querySelector(".live-board .rows"), now: [boolean, string] = [Boolean(document.querySelector(".turn.told")), board?.textContent ?? ""];
        if (String(seen.at(-1)) !== String(now)) seen.push(now);
      }, 10);
    });
    starter.answer(1);
    await starter.phase("reveal");
    await page.locator(".my-place").click();
    const read = () => page.evaluate(() => (globalThis as any).seen as [boolean, string][]), points = /\d{3}/; // 996, or 1,000
    let seen = await read();
    for (const end = Date.now() + 6000; !points.test(seen.at(-1)?.[1] ?? "") && Date.now() < end; seen = await read()) await Bun.sleep(50);
    expect(points.test(seen.at(-1)![1])).toBe(true);
    expect(seen.filter(([told, board]) => !told && points.test(board))).toEqual([]);
  }));

  test("alone, the clock on the page stands still while it is hidden, and goes on with the seconds that were left", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, alone: true })).body;
    await page.addInitScript(([key, pass]) => {
      localStorage.setItem(key!, pass!);
      let state = "visible";
      Object.defineProperty(document, "visibilityState", { get: () => state });
      (globalThis as any).look = (to: string) => ((state = to), document.dispatchEvent(new Event("visibilitychange")));
    }, [`bq:host:${code}`, JSON.stringify({ token, quizId: READY, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const clock = page.locator(".time.goes b"), seconds = async () => Number(await clock.innerText()), look = (to: string) => page.evaluate((to) => (globalThis as any).look(to), to);
    await clock.waitFor();
    await Bun.sleep(1500);
    await look("hidden");
    const left = await seconds();
    await Bun.sleep(3500);
    expect(await seconds()).toBeWithin(left - 1, left + 1);
    await look("visible");
    expect(await seconds()).toBeWithin(left - 1, left + 1);
    await Bun.sleep(2500);
    expect(await seconds()).toBeWithin(left - 4, left - 1); // it goes again
  }));

  test("a connection that a failed server never answers is given up after some seconds, and the next one brings the game", () => visit(async (page) => {
    // It takes every connection and says nothing, as a server whose power went looks from outside.
    const silent = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    try {
      const { code } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
      await page.addInitScript((silent) => {
        const Real = WebSocket, wait = setTimeout, w = window as unknown as { asked: number; WebSocket: unknown; setTimeout: unknown };
        w.asked = 0;
        w.WebSocket = new Proxy(Real, { construct: (_, [url]) => new Real(w.asked++ ? url : silent) });
        w.setTimeout = (run: () => void, ms = 0) => wait(run, ms > 5000 ? ms / 10 : ms); // the test has less time than a person
      }, `ws://127.0.0.1:${silent.port}`);
      await page.goto(`${SITE}/${code}`);
      await button(page, "I'm in!").waitFor();
      expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(2);
    } finally {
      silent.stop(true);
    }
  }));

  test("alone, the game stands still while a report is written, also when its player looks away meanwhile, and goes on with the time that was left", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, alone: true })).body;
    await page.addInitScript(([key, pass]) => {
      localStorage.setItem(key!, pass!);
      let state = "visible";
      Object.defineProperty(document, "visibilityState", { get: () => state });
      (globalThis as any).look = (to: string) => ((state = to), document.dispatchEvent(new Event("visibilitychange")));
    }, [`bq:host:${code}`, JSON.stringify({ token, quizId: READY, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const clock = page.locator(".time.goes b"), seconds = async () => Number(await clock.innerText()), look = (to: string) => page.evaluate((to) => (globalThis as any).look(to), to);
    const dialog = page.locator("dialog"), report = () => page.locator("header .report-open").click();
    const close = async () => (await dialog.getByRole("button", { name: "Close", exact: true }).first().click(), await dialog.waitFor({ state: "detached" }));
    await clock.waitFor();
    await Bun.sleep(1200);
    await report();
    await dialog.getByText("The game is paused").waitFor();
    const left = await seconds();
    await look("hidden");
    await look("visible"); // back in the window, and not in the game
    await Bun.sleep(3500);
    expect(await seconds()).toBeWithin(left - 1, left + 1);
    await close();
    await Bun.sleep(2500);
    expect(await seconds()).toBeWithin(left - 4, left - 1); // it goes again, from there

    await page.locator("button.tile:not([disabled])").first().click();
    await page.locator(".go").waitFor();
    await report();
    await page.locator("#report-answer").fill("Noah");
    await dialog.getByRole("button", { name: "Send", exact: true }).click();
    await dialog.getByText("Thank you, it's sent!").waitFor();
    await Bun.sleep(9000); // longer than an answer stays
    const number = page.locator(".mine-foot .nth > :first-child");
    expect(await number.innerText()).toStartWith("1/");
    await close();
    await page.locator(".mine-foot .nth > :first-child", { hasText: /^2\// }).waitFor({ state: "attached", timeout: 10_000 }); // by itself
  }));

  test("whoever is away stands on the others' phones as paused, until they are back", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Ruth");
    await goIn(page);
    await page.locator(".who-is-here").waitFor();
    const starts = await Seat.player(code, { name: "Dan", host: token }), eva = await Seat.player(code, { name: "Eva" });
    starts.next();
    await page.locator(".time.goes").waitFor();
    const mark = page.locator(".mine-foot .away-now");
    expect(await mark.count()).toBe(0);
    for (const who of [starts, eva]) who.say({ t: "away", on: true });
    await mark.filter({ hasText: "+1" }).waitFor();
    expect((await mark.innerText()).replace(/\s+/g, " ")).toMatch(/^Paused: (Dan|Eva) ?\+1$/);
    starts.say({ t: "away", on: false });
    await mark.filter({ hasText: "Eva" }).waitFor();
    eva.say({ t: "away", on: false });
    await mark.waitFor({ state: "detached" });
    expect(await page.locator(".time.goes").count()).toBe(1); // the question went on all the while
  }));

  test("before the start, whoever is away has a sign in their team, until they are back", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Ruth");
    await goIn(page);
    await page.locator(".who-is-here").waitFor();
    const starts = await Seat.player(code, { name: "Eva", host: token }), dan = await Seat.player(code, { name: "Daniel" });
    starts.say({ t: "teams", teams: 2 });
    dan.say({ t: "away", on: true });
    const signs = page.locator(".team-list .is-away");
    await page.locator(".team-list p span", { hasText: "Daniel" }).locator(".is-away").waitFor();
    expect(await signs.count()).toBe(1);
    dan.say({ t: "away", on: false });
    await signs.waitFor({ state: "detached" });
    expect(await page.locator(".team-list", { hasText: "Daniel" }).count()).toBe(1);
  }));

  test("a host's names for the teams are on the phones, and are there again in their next game", () => visit(async (page) => {
    const ana = await Person.signedUp("ana");
    /** A new game of the same host, at its page with two teams, with somebody in it. */
    const game = async () => {
      const { code, token } = (await ana.send("POST", "/api/games", { quizId: READY })).body;
      const [dan] = [await Seat.player(code), await Seat.player(code)];
      await page.goto(SITE);
      await page.evaluate(([code, token, quizId]) => localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, quizId })), [code, token, READY]);
      await page.goto(`${SITE}/host/${code}`);
      await button(page, "Game settings").click();
      await button(page, "2 teams").click();
      await dan.until((s) => s.view!.teams?.length === 2);
      return dan;
    };
    const first = await game();
    expect(first.view!.teamNames).toEqual({}); // nothing written: the ready names
    await button(page, "Team names").click();
    await page.getByLabel("Team 2", { exact: true }).fill("Blue"); // as the first one is called already
    await button(page, "Save").click();
    await page.getByText("Two teams have the same name.").waitFor();
    await page.getByLabel("Team 2", { exact: true }).fill("🦁🦁"); // no name for a player either: told, not dropped
    await button(page, "Save").click();
    await page.getByText("A name needs at least one letter or number.").waitFor();
    await page.getByLabel("Team 2", { exact: true }).fill("Eagles");
    await button(page, "Save").click();
    await first.until((s) => s.view!.teamNames?.[1] === "Eagles");
    await page.locator(".team-people .team-tag", { hasText: "Eagles" }).waitFor();
    const next = await game();
    await next.until((s) => s.view!.teamNames?.[1] === "Eagles");
    expect(next.view!.teamNames).toEqual({ 1: "Eagles" });
    // The first one gets the ready name of a team that comes only later: still no two are called the same.
    await button(page, "Team names").click();
    await page.getByLabel("Team 1", { exact: true }).fill("white");
    await button(page, "Save").click();
    await button(page, "3 teams").click();
    await page.locator(".team-people .team-tag", { hasText: "White 2" }).waitFor();
    expect(await page.locator(".team-people .team-tag").allInnerTexts()).toEqual(["white", "Eagles", "White 2"]);
  }));

  test("who chose what is of the question on the phone, also in the next game in the same room, where the question with that number has fewer answers", () => visit(async (page) => {
    const ana = await Person.signedUp("ana"), names = ["Noah", "Lot", "Saul", "David"], both = (words: string) => ({ ro: words, en: words });
    const quiz = async (answers: number) => (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both(`Ark ${answers}`), slides: [{ type: "question", text: both("Who built the ark?"), showText: true, seconds: 60, points: 1000, options: names.slice(0, answers).map((name, i) => ({ text: both(name), correct: !i })) }] })).body.id;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: await quiz(4) })).body, broke: string[] = [];
    page.on("pageerror", (e) => broke.push(e.message));
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Ruth");
    await goIn(page);
    await page.locator(".who-am-i").waitFor();
    const host = await Seat.open(code, { role: "host", token }), dan = await Seat.player(code, { name: "Dan" });
    await host.until((s) => s.view?.players === 2);
    /** One question with this many answers, of which Dan gives this one: what the window says then. */
    const asks = async (answers: number, dans: number) => {
      host.next();
      await host.phase("open", 0);
      await page.locator("button.tile:enabled").first().click();
      await Bun.sleep(Math.max(0, host.view!.opensAt - Date.now()) + 100);
      dan.answer(dans);
      await host.phase("reveal", 0);
      // The names stand under the columns by themselves, one's own as "You"; a press on the graph has all of them.
      const under = page.locator(".graph-names > span");
      await under.nth(dans).getByText("Dan", { exact: true }).waitFor();
      expect([await under.count(), await under.nth(0).innerText()]).toEqual([answers, "You"]);
      await Bun.sleep(750); // sooner, a press is taken for the one that was still meant for an answer
      await button(page, "Who chose what").dispatchEvent("click"); // the graph itself, which also keys reach
      const lists = page.locator(".who-chose section");
      await lists.nth(dans).getByText("Dan", { exact: true }).waitFor();
      expect(await lists.locator("h3 .words").allInnerTexts()).toEqual(names.slice(0, answers));
      expect(await lists.nth(0).locator("li").allInnerTexts()).toEqual(["Ruth"]);
      expect(await lists.nth(dans).locator("li").allInnerTexts()).toEqual(["Dan"]);
    };
    await asks(4, 3);
    host.next();
    await host.phase("podium");
    expect((await ana.send("PUT", `/api/games/${code}/quiz`, { quizId: await quiz(2), token })).status).toBe(204);
    await host.phase("lobby");
    await page.locator(".who-am-i").waitFor();
    await asks(2, 1);
    expect(broke).toEqual([]);
  }));

  test("whoever comes once the game has begun is told so, sees it without answering, and plays in the next one without joining again", () => visit(async (page) => {
    const { code, token } = (await (await Person.signedUp("ana")).send("POST", "/api/games", { quizId: READY })).body;
    const host = await Seat.open(code, { role: "host", token }), dan = await Seat.player(code, { name: "Dan" });
    await host.until((s) => s.view?.players === 1);
    host.next();
    await host.phase("ready");
    await page.goto(`${SITE}/${code}`);
    await page.getByText("The game has begun. Watch this one, and play in the next.").waitFor();
    await page.fill("#name", "Ruth");
    await goIn(page);
    const says = async () => { await page.getByText("You are watching").waitFor(); await page.getByText("You play in the next game").waitFor(); };
    await says();
    await page.locator("button.tile").first().waitFor({ timeout: 15_000 });
    expect(await page.locator("button.tile:not([disabled])").count()).toBe(0);
    await dan.phase("open");
    await Bun.sleep(Math.max(0, dan.view!.opensAt - Date.now()) + 100);
    dan.answer(0);
    await host.phase("reveal"); // at once: nobody waits for her
    await page.getByText("The right answer", { exact: true }).waitFor();
    await says();
    expect(await page.getByText(/^(Right|Wrong|Time's up)/).count()).toBe(0);
    host.say({ t: "end" });
    await page.getByText("The game is over").waitFor({ timeout: 15_000 });
    await page.getByText("You play in the next game").waitFor();
    expect([await page.locator(".facts").count(), await page.locator(".opinion").count()]).toEqual([0, 0]);
    host.say({ t: "again" });
    await page.locator(".who-am-i").waitFor();
    host.next();
    await page.locator("button.tile:not([disabled])").first().click({ timeout: 15_000 });
    await host.until((s) => s.view!.answered === 1 || s.heard.at(-1)!.includes('"answered":1'));
    expect(await page.getByText("You are watching").count()).toBe(0);
  }));

  test("who leads a group finds the next game without leaving this one, four times in a row: with surprise questions of their categories, by a theme of their own, from the list, and the same once more; everybody stays, in the same teams", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, friends: true })).body;
    await page.addInitScript(([key, pass]) => localStorage.setItem(key!, pass!), [`bq:host:${code}`, JSON.stringify({ token, quizId: READY, plays: true })]);
    await page.goto(`${SITE}/en/${code}`);
    await page.fill("#name", "Ruth");
    await goIn(page);
    await page.locator(".press .btn").waitFor();
    const dan = await Seat.player(code, { name: "Dan" }), lead = await Seat.open(code, { role: "host", token }); // another device of whoever opened it, to go through each game quickly
    lead.say({ t: "teams", teams: 2 });
    await dan.until((s) => s.view!.teams?.length === 2);
    const team = dan.view!.me!.team, titles: string[] = [];
    /** In the window: this browser gives it no width, and takes what is in it to be hidden. */
    const asks = async (what: string) => { await page.locator(".next-game .asks-now", { hasText: what }).waitFor({ state: "attached" }); await Bun.sleep(450); };
    const presses = (what: string, which: string) => page.locator(`.next-game ${which}`, { hasText: what }).first().dispatchEvent("click", undefined, { timeout: 15_000 });
    const over = async () => {
      if (dan.view!.phase === "lobby") lead.next();
      await lead.until((s) => s.view!.phase !== "lobby");
      lead.say({ t: "end" });
      await button(page, "Start a new game").click({ timeout: 15_000 });
      await asks("Pick a quiz");
    };
    const begins = async () => {
      await dan.phase("lobby");
      titles.push(dan.view!.title.en);
      expect([dan.view!.code, dan.view!.players, dan.view!.me!.name, dan.view!.me!.team, dan.closed]).toEqual([code, 2, "Dan", team, null]);
      await page.locator(".press .btn").waitFor();
      expect(await page.locator("dialog").count()).toBe(0);
    };
    await over();
    await presses("Settings", ".to-set");
    await asks("Pick your questions");
    await presses("The Prophets", ".cat");
    await presses("", ".cats-on");
    await asks("Pick a quiz");
    await presses("We pick them by your settings", ".pick");
    await begins();

    await over();
    await presses("I have a topic in mind", ".pick");
    await asks("I have a topic in mind");
    await page.fill("#wish", "8 questions about Moses", { force: true });
    await presses("", ".wish-box button");
    await page.locator(".next-game details").waitFor({ state: "attached" });
    expect(await page.locator(".next-game details").getAttribute("open")).toBeNull(); // who leads plays too: the questions are seen only when asked for
    await presses("Start the game", ".btn");
    await page.locator("input[type=email]").waitFor();
    await page.evaluate(() => fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ana", email: `ana-${crypto.randomUUID()}@example.com`, password: "o-parola-buna" }) }));
    await page.reload(); // as Google sends people back
    await presses("Start the game", ".btn");
    await begins();
    const mine = await page.evaluate(async () => (await (await fetch("/api/quizzes?mine")).json()) as { id: string; public: boolean }[]);
    expect(mine.map((q) => q.public)).toEqual([false]);
    expect((await sql(`SELECT share FROM quiz WHERE id = '${mine[0]!.id}'`))[0].share).toBe("no"); // nobody asked whether it is for everyone

    await over();
    await presses("I have a topic in mind", ".pick"); // looked for, and then closed: it never opens by itself
    await asks("I have a topic in mind");
    await page.fill("#wish", "8 questions about Moses", { force: true });
    await presses("", ".wish-box button");
    await page.locator(".next-game details").waitFor({ state: "attached" });
    await page.reload();
    await button(page, "Start a new game").waitFor({ timeout: 15_000 });
    await Bun.sleep(300);
    expect(await page.locator("dialog").count()).toBe(0);
    await button(page, "Start a new game").click();
    await asks("Pick a quiz");
    await presses("A ready-made quiz", ".pick");
    await asks("Pick from the list");
    await page.fill(".next-game input[type=search]", "Joseph", { force: true });
    await presses("Joseph", ".found-quizzes .pick-list button");
    await begins();
    expect([titles[0], titles[2]]).toEqual([expect.stringContaining("random questions"), expect.stringContaining("Joseph")]);
    expect(new Set(titles).size).toBe(3);

    await over();
    await presses("The same quiz", ".pick");
    await begins();
    expect(titles[3]).toBe(titles[2]!);
  }), 60_000);

  test("whoever is moved to another team is told on their phone, which one it is, and nobody else; it goes away by itself", () => visit(async (page) => {
    const { code, token } = (await (await Person.signedUp("ana")).send("POST", "/api/games", { quizId: READY })).body;
    await page.goto(`${SITE}/${code}`);
    await page.fill("#name", "Ruth");
    await goIn(page);
    await page.locator(".who-am-i").waitFor();
    const dan = await Seat.player(code, { name: "Dan" }), host = await Seat.open(code, { role: "host", token });
    await host.until((s) => s.view?.players === 2);
    host.say({ t: "teams", teams: 2, names: ["Lions", "Eagles"] });
    await page.locator(".team-list").waitFor();
    const player = (name: string) => host.view!.names!.find((p) => p.name === name)!, note = page.locator(".moved-note");
    const move = async (name: string) => {
      const team = 1 - player(name).team!;
      host.say({ t: "move", id: player(name).id, team });
      await host.until(() => player(name).team === team);
      return ["Lions", "Eagles"][team]!;
    };
    await move("Dan");
    await dan.until((s) => Boolean(s.view!.me!.moved));
    expect(await note.count()).toBe(0); // it was not Ruth
    const team = await move("Ruth");
    await note.waitFor();
    expect((await note.innerText()).replace(/\s+/g, " ")).toBe(`The host moved you to ${team}`);
    await note.waitFor({ state: "detached" });
  }));

  test("the big screen names as many of those away as its line holds, and counts the others", () => visit(async (page) => {
    const { code, token } = (await (await Person.signedUp("ana")).send("POST", "/api/games", { quizId: READY })).body;
    await page.goto(`${SITE}/screen/${code}`);
    await page.locator(".big-start .link").click();
    const seats = await Promise.all(["Ruth", "Alexandru-Constantin", "Maria-Magdalena", "Dan"].map((name) => Seat.player(code, { name })));
    const host = await Seat.open(code, { role: "host", token });
    await host.until((s) => s.view !== null);
    for (const seat of seats.slice(0, 3)) (seat.say({ t: "away", on: true }), await Bun.sleep(20)); // Maria-Magdalena goes last
    const away = page.locator(".lobby-people li.away");
    await away.nth(2).waitFor();
    expect(await away.locator(".is-away").count()).toBe(3);
    host.next();
    const mark = page.locator(".foot .away-now");
    await mark.waitFor({ timeout: 20_000 });
    expect((await mark.innerText()).replace(/\s+/g, " ")).toBe("Paused: Maria-Magdalena +2");
  }));

  test("whoever only hosts hears the answer beside a big screen no sooner than it is shown, and can still mute the players at the end", () => visit(async (page) => {
    const ana = await Person.signedUp("ana"), text = (en: string) => ({ ro: en, en });
    const slides = [{ type: "question", text: text("Who built the ark?"), options: [{ text: text("Lot") }, { text: text("Noah"), correct: true }], seconds: 60 }];
    const { id } = (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: text("Trial"), slides })).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: id })).body;
    // This browser has no sound: one that is made up notes when each begins.
    await page.addInitScript(([key, pass]) => {
      localStorage.setItem(key!, pass!);
      const began: number[] = ((globalThis as any).began = []);
      const any = (own: object = {}): any => new Proxy(function () {}, { get: (_, name) => (name in own ? (own as any)[name] : name === "start" ? () => void began.push(Date.now()) : name === "then" || typeof name === "symbol" ? undefined : any()), set: () => true, apply: () => any() });
      (globalThis as any).AudioContext = function () {
        const audio = any({ state: "running", sampleRate: 48000, resume: async () => {}, suspend: async () => {}, close: async () => {}, decodeAudioData: async () => ({ duration: 1, length: 48000, sampleRate: 48000, getChannelData: () => new Float32Array(1) }) });
        return new Proxy(audio, { get: (of, name) => (name === "currentTime" ? performance.now() / 1000 : of[name]) });
      };
    }, [`bq:host:${code}`, JSON.stringify({ token, quizId: id, plays: false })]);
    await page.goto(`${SITE}/host/${code}`);
    const dan = await Seat.player(code, { name: "Dan" });
    await Seat.open(code, { role: "screen" });
    const mute = page.getByRole("switch", { name: /Mute the players/ }), began = () => page.evaluate(() => (globalThis as any).began as number[]);
    await button(page, "Game settings").click();
    await page.getByRole("switch", { name: /Hear it here too/ }).click();
    await page.locator(".dialog-close").dispatchEvent("click"); // this browser knows no layers: a press would meet the bar under the window
    await button(page, "Start the game").click();
    await dan.phase("open");
    await page.evaluate(() => {
      const timer = setInterval(() => document.querySelector(".tile.right") && (((globalThis as any).shown = Date.now()), clearInterval(timer)), 5);
    });
    await Bun.sleep(Math.max(0, dan.view!.opensAt - Date.now()) + 300); // it can be answered, and the tension of the clock has begun
    const before = (await began()).length;
    expect(before).toBeGreaterThan(0);
    dan.answer(1);
    await page.waitForFunction((n) => (globalThis as any).shown && (globalThis as any).began.length > n, before);
    expect((await began())[before]! - (await page.evaluate(() => (globalThis as any).shown as number))).toBeGreaterThan(-100);
    await page.locator(".host-next .huge").click();
    await dan.phase("podium");
    await page.getByText("Play again").waitFor();
    await button(page, "Game settings").click();
    expect(await mute.getAttribute("aria-checked")).toBe("true");
    await mute.click();
    await dan.until((s) => s.view!.sounds === true);
  }));
});

describe("the page a game is hosted from", () => {
  test("shows only what runs the game; everything else is behind the gear, where each control still works", () => visit(async (page) => {
    const ana = await Person.signedUp("ana"), text = (en: string) => ({ ro: en, en });
    const slides = ["Who built the ark?", "Who led Israel out of Egypt?"].map((q) => ({ type: "question", text: text(q), options: [{ text: text("Moses") }, { text: text("Noah"), correct: true }], seconds: 60 }));
    const { id } = (await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: text("Trial"), slides })).body;
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: id })).body;
    await page.addInitScript(([key, pass]) => localStorage.setItem(key!, pass!), [`bq:host:${code}`, JSON.stringify({ token, quizId: id, plays: false })]);
    await page.goto(`${SITE}/host/${code}`);
    const dan = await Seat.player(code, { name: "Dan" }), eva = await Seat.player(code, { name: "Eva" });
    const gear = button(page, "Game settings"), panel = page.locator(".host-settings"), start = button(page, "Start the game");
    const headings = () => panel.locator("h3, .people h2").allInnerTexts();
    /** What can be pressed or set on the page itself, outside the bar at the top. */
    const inView = () => page.locator(".host-main :is(button, select, input), .host-next button").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label") ?? e.textContent!.trim()));

    await button(page, "Remove from the game: Eva").waitFor();
    expect(await inView()).toEqual(["Enlarge the QR code", "Copy the link", "On another device", "Open the big screen", "Remove from the game: Dan", "Remove from the game: Eva", "Start the game"]);
    await gear.click();
    expect(await headings()).toEqual(["Are you playing too?", "Pace of the game", "The map", "Play in teams?", "Is everyone in the same room?", "Sound and music"]);
    await panel.getByRole("switch", { name: /The game moves on by itself/ }).click();
    await panel.getByRole("switch", { name: /The game moves on by itself/, checked: false }).waitFor();
    await panel.locator("select").selectOption("1");
    await panel.getByText(/In this quiz: after/).waitFor();
    await button(page, "2 teams").click();
    await dan.until((s) => s.view!.teams?.length === 2);
    await button(page, "No, apart").click();
    await dan.until((s) => s.view!.sounds === true);
    await button(page, "No teams").click();
    await dan.until((s) => !s.view!.teams);
    await page.locator(".dialog-close").dispatchEvent("click"); // this browser knows no layers: a press would meet the bar under the window
    await panel.waitFor({ state: "detached" });

    await start.click();
    await dan.phase("open");
    await button(page, "End the question").waitFor();
    expect(await inView()).toEqual(["End the question"]);
    await gear.click();
    expect(await headings()).toEqual(["Is everyone in the same room?", "Sound and music", "Add a TV", "2 players"]);
    await panel.getByRole("button", { name: "Remove from the game: Eva" }).click();
    await eva.until((s) => s.closed !== null);
    await page.getByText("1 player", { exact: true }).waitFor();
    await button(page, "End the game").click();
    await page.locator("dialog .btn.ruby").click(); // it asks first
    await dan.phase("podium");
    await at(page, "/en/");
    await page.goto(`${SITE}/en/host/${code}`); // and comes back to how it ended
    await button(page, "Play again").waitFor();
    await gear.click();
    await button(page, "New game, with other players").waitFor();
    await button(page, "Leave").click();
    await at(page, "/en/");
    expect([dan.closed, dan.view!.phase]).toEqual([null, "podium"]); // who looks at it still does
  }));

  for (const how of ["the arrow", "the browser's Back"] as const) test(`out of a game is the first page, by ${how}: alone, among friends and online, in the middle and at the end, as host and as player; and no step back leads into it again`, () => visit(async (page) => {
    const arrow = how === "the arrow", bySite = new Person();
    const back = async () => {
      if (arrow) return page.locator("header .back").click();
      await page.waitForFunction(() => history.state?.held > 0); // the page takes the step back for itself a moment after it is drawn
      await page.goBack();
    };
    const inWindow = (what: ReturnType<Page["locator"]>) => what.dispatchEvent("click"); // this browser knows no layers: a real press would meet what lies under the window
    /** They go out; then a step back. */
    const home = async (code: string) => {
      await at(page, "/en/");
      expect(await page.locator("dialog").count()).toBe(0);
      await page.goBack();
      await page.waitForLoadState();
      expect(new URL(page.url()).pathname).not.toContain(code);
    };
    const leave = async (code: string) => (await back(), await inWindow(button(page, "Leave")), await home(code));
    const opens = async (path: string, code?: string, pass?: object) => {
      await page.goto(`${SITE}/en/quizzes`);
      if (pass) await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code!, JSON.stringify({ quizId: READY, at: Date.now(), ...pass })]);
      await page.goto(`${SITE}/en/${path}`);
    };
    const game = async (more: object = {}) => (await bySite.send("POST", "/api/games", { quizId: READY, ...more })).body as { code: string; token: string };
    const playing = page.locator(".play-top.on");

    const alone = await game({ alone: true });
    await opens(alone.code, alone.code, { token: alone.token, plays: true, alone: true });
    await playing.waitFor();
    await leave(alone.code);

    // As a player: in the lobby, in the middle, and at the end.
    const hall = await game(), boss = await Seat.open(hall.code, { role: "host", token: hall.token });
    await opens(hall.code);
    await page.fill("#name", "Ana");
    await goIn(page);
    await page.locator("#name").waitFor({ state: "detached" });
    await back();
    await home(hall.code);
    await opens(hall.code);
    await page.fill("#name", "Ana"); // whoever left before the start has given up their place
    await goIn(page);
    await boss.until((s) => s.view!.players > 0);
    boss.next();
    await playing.waitFor();
    await leave(hall.code);
    await opens(hall.code);
    await playing.waitFor();
    boss.say({ t: "end" });
    await page.locator(".end-acts").waitFor();
    await page.waitForFunction(() => history.state?.held > 1);
    await back();
    await inWindow(page.locator("dialog .opinion .link")); // after somebody's first game its two questions come before they are out
    await home(hall.code);

    // As whoever opened it and plays too: they end it, and the others see how.
    const friends = await game({ friends: true });
    await opens(friends.code, friends.code, { token: friends.token, plays: true });
    await page.fill("#name", "Ana");
    await goIn(page);
    const dan = await Seat.player(friends.code, { name: "Dan" });
    await button(page, "Start the game").click();
    await dan.until((s) => s.view!.phase !== "lobby");
    await button(page, "Game settings").click();
    await inWindow(button(page, "End the game"));
    await inWindow(page.locator("dialog .btn.ruby"));
    await dan.phase("podium");
    await home(friends.code);
    await opens(friends.code);
    await page.locator(".end-acts").waitFor();
    await back();
    await home(friends.code);
    expect([dan.closed, dan.view!.phase]).toEqual([null, "podium"]);

    await online(page);
    const code = new URL(page.url()).pathname.slice(-6), eva = await Seat.player(code, { name: "Eva" });
    await button(page, "Let's start sooner").click();
    eva.say({ t: "ready" });
    await playing.waitFor();
    await leave(code);
  }), 60_000);

  test("on another device of the host: whoever played goes to the controls once they just host, and their own song is stopped there too", () => visit(async (page) => {
    const email = `ana-${crypto.randomUUID()}@example.com`, ana = await Person.signedUp("ana", email);
    await page.goto(`${SITE}/en/`);
    expect(await page.evaluate((email) => fetch("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "o-parola-buna" }) }).then((r) => r.status), email)).toBe(200);
    await page.goto(`${SITE}/en/`);
    const { code, token } = (await ana.send("POST", "/api/games", { quizId: READY, friends: true })).body;
    // They play on this device.
    await page.evaluate(async ([code, quizId]) => {
      const { token } = await (await fetch(`/api/games/${code}/host`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
      const { id } = await (await fetch("/api/me")).json();
      localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, quizId, plays: true, by: id }));
    }, [code, READY]);
    await page.goto(`${SITE}/en/${code}`);
    await page.fill("#name", "Ana");
    await goIn(page);
    await button(page, "Start the game").waitFor();
    const other = await Seat.open(code, { role: "host", token }), wall = await Seat.open(code, { role: "screen" });
    other.say({ t: "lead", plays: false });
    await at(page, `/en/host/${code}`);
    await button(page, "Start the game").waitFor();
    // The song is on the other device alone.
    other.say({ t: "music", choice: "none", loud: 40, effects: 55, off: false, stopped: false, by: "other" });
    await button(page, "Stop the music").first().waitFor({ state: "detached" });
    other.say({ t: "music", choice: "own", loud: 40, effects: 55, off: false, stopped: false, by: "other" });
    await button(page, "Stop the music").first().click();
    await wall.until((s) => s.view!.music?.stopped === true && s.view!.music.choice === "own");
    await button(page, "Start the music").first().click();
    await wall.until((s) => s.view!.music!.stopped === false && s.view!.music!.choice === "own");
    // While it plays, no music at all is chosen there instead.
    await button(page, "Game settings").click();
    await page.locator(".host-settings .music-now", { hasText: "Your own song" }).dispatchEvent("click");
    await page.locator("dialog li", { hasText: "No music" }).locator("input").dispatchEvent("click");
    await wall.until((s) => s.view!.music!.choice === "none");
    other.say({ t: "end" });
  }), 40_000);

  test("a game left in the middle is not on the first page; its address leads back into it, and once it is over says so and offers a new one", () => visit(async (page) => {
    await page.goto(`${SITE}/en/`);
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY, alone: true })).body;
    await page.evaluate(([code, token, quizId]) => localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, quizId, plays: true, alone: true, at: Date.now() })), [code, token, READY]);
    await page.goto(`${SITE}/en/${code}`);
    await page.locator(".play-top.on").waitFor();
    await page.goto(`${SITE}/en/`);
    await page.getByRole("button", { name: "Start a game" }).waitFor();
    await page.waitForLoadState("networkidle");
    expect(await page.locator(`a[href*="${code}"]`).count()).toBe(0);
    await page.goto(`${SITE}/en/${code}`);
    await page.locator(".play-top.on").waitFor();

    const hall = (await new Person().send("POST", "/api/games", { quizId: READY })).body, boss = await Seat.open(hall.code, { role: "host", token: hall.token });
    // Its code leads back too, as the app has no line for an address: whoever runs it from here to its controls.
    await page.evaluate(([code, token, quizId]) => localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token, quizId, plays: false, at: Date.now() })), [hall.code, hall.token, READY]);
    for (const [typed, path] of [[code, code], [hall.code, `host/${hall.code}`]]) {
      await page.goto(`${SITE}/en/`);
      await button(page, "I have a code").click();
      await page.fill("#code", typed!);
      await at(page, `/en/${path}`);
    }
    boss.say({ t: "end" });
    await boss.until((s) => s.closed !== null);
    for (const path of [hall.code, `host/${hall.code}`]) {
      await page.goto(`${SITE}/en/${path}`);
      await page.getByRole("heading", { name: "This game is over" }).waitFor();
      await page.getByText("A game lasts one hour at most.").waitFor();
      expect(await page.getByRole("link", { name: "Start a new game" }).getAttribute("href")).toBe("/en/play");
    }
  }));

  test("at the end the host presses what a player suggested, and everyone goes on to it", () => visit(async (page) => {
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId: READY })).body;
    await page.addInitScript(([key, pass]) => localStorage.setItem(key!, pass!), [`bq:host:${code}`, JSON.stringify({ token, quizId: READY, plays: false })]);
    await page.goto(`${SITE}/en/host/${code}`);
    const dan = await Seat.player(code, { name: "Dan" });
    await button(page, "Start the game").click();
    await dan.until((s) => s.view!.phase !== "lobby");
    dan.say({ t: "suggest", quizId: "rc-people-david-1" }); // too early
    const boss = await Seat.open(code, { role: "host", token });
    boss.say({ t: "end" });
    await button(page, "Play again").waitFor();
    expect(await page.getByText("The players suggest").count()).toBe(0);
    dan.say({ t: "suggest", quizId: "rc-people-david-1" });
    const one = page.locator(".suggested .pick-list button"), pick = page.getByRole("button", { name: "Start a new game" });
    await pick.locator(".votes", { hasText: "1" }).waitFor(); // the button says that there is one
    await pick.click();
    await one.waitFor({ state: "attached" });
    expect(await one.textContent()).toMatch(/David[\s\S]*Dan[\s\S]*1/);
    await Bun.sleep(550); // sooner, a press is taken for what lay there before
    await one.dispatchEvent("click");
    await dan.until((s) => s.view!.phase === "lobby" && s.view!.title.en.startsWith("David"));
    await page.locator("dialog").waitFor({ state: "detached" }); // over the waiting room nobody needs it
  }));
});

describe("what a quiz is about", () => {
  test("a ready quiz has its picture with its name beside it, in the list and in its window; one that somebody made keeps its cover", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.goto(`${SITE}/quizzes`);
    // Not one of the general quizzes: those are drawn anew for each game, so there is nothing to copy.
    const card = page.locator(".covers .cover", { hasNotText: "Random" }).first(), picture = card.locator("img.picture");
    await picture.waitFor();
    const name = await card.locator("strong").innerText(), src = (await picture.getAttribute("src"))!;
    const file = await fetch(new URL(src, SITE));
    expect([name.length > 0, file.status, file.headers.get("content-type")]).toEqual([true, 200, "image/webp"]);
    await card.click();
    expect([await page.locator(".quiz-dialog h2").innerText(), await page.locator(".quiz-dialog img.picture").getAttribute("src")]).toEqual([name, src]);

    // The very same quiz, copied to their own: it is theirs now, whatever they make of it.
    await button(page, "Copy to my quizzes").click();
    await page.waitForURL(/\/panel\/.+/);
    await page.goto(`${SITE}/panel`);
    const own = page.locator(".quiz-open").first();
    await own.waitFor();
    expect([await own.locator("strong").innerText(), await own.locator(".face").count(), await own.locator("img").count()]).toEqual([name, 1, 0]);
  }));
});

describe("a quiz of one's own from our questions", () => {
  const rows = (page: Page) => page.locator(".picked li:not(.took-out)").count();
  const texts = (page: Page) => page.locator(".picked strong").allTextContents();
  const ask = async (page: Page, wish: string) => (await page.fill("#wish", wish), await button(page, "Choose the questions").click());
  /** In the window where a question is added. Its button that goes on is another one in each of its two parts. It is pressed with no pointer: this browser has no top layer, and takes the page's own button to lie over it. */
  const goOn = (page: Page) => page.locator(".add-one footer:not([hidden]) .btn");
  const byHand = async (page: Page, words: string) => { await page.locator(".add-row").click(); await page.fill(".add-one input[type=search]", words); await page.locator(".to-pick .round:not([aria-disabled=true])").first().click(); await goOn(page).dispatchEvent("click"); await page.locator(".add-one").waitFor({ state: "detached" }); };
  const wantsToWrite = async (page: Page) => { await page.locator(".add-row").click(); await button(page, "Write a new one").click(); };
  const joins = (page: Page) => page.evaluate(() => fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ana", email: `ana-${crypto.randomUUID()}@example.com`, password: "o-parola-buna" }) }));
  const field = (page: Page, name: string) => page.locator(`.add-one [aria-label="${name}"]`);
  const writes = async (page: Page, question: string) => {
    await field(page, "Write the question here").fill(question);
    for (const [n, option] of ["Noah", "Moses"].entries()) await field(page, `Option ${n + 1}`).fill(option);
    await page.locator(".add-one .tick").first().click();
  };

  test("said over the list of quizzes, without an account: the questions come without their answers, and once signed in it is kept and the next page asks how to play it", () => visit(async (page) => {
    await page.goto(`${SITE}/quizzes`);
    await page.locator(".create .ideas button:not([disabled])").first().waitFor();
    await page.fill("#wish", "8 questions about Moses");
    await page.keyboard.press("Enter");
    await page.locator(".picked li").first().waitFor();
    expect([new URL(page.url()).pathname, await rows(page), await page.locator(".picked b").count(), await page.locator(".ways").count()]).toEqual(["/en/make", 8, 0, 0]);
    const chosen = await texts(page);
    await button(page, "Create the quiz").click();
    await page.locator("input[type=email]").waitFor();
    await page.evaluate(() => fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ana", email: `ana-${crypto.randomUUID()}@example.com`, password: "o-parola-buna" }) }));
    await page.reload(); // as Google sends people back
    await page.getByText("What would you like to play?").waitFor();
    const id = /^\/en\/make\/([\w-]{36})$/.exec(new URL(page.url()).pathname)![1]!;
    const kept = await page.evaluate(async (id) => (await (await fetch(`/api/quizzes/${id}`)).json()), id);
    expect([kept.quiz.slides.map((s: { text: { en: string } }) => s.text.en), kept.quiz.theme, kept.public, kept.problems]).toEqual([chosen, "made", false, []]);
    // It waits for the owner by itself; whoever wants it for themselves says so here.
    expect(kept.shared.standing).toBe("waiting");
    await page.getByText("once we approve it, anyone finds it in the list of quizzes").waitFor();
    await button(page, "No, I don't want it public").click();
    await page.getByText("Only those who get the link from you can play it.").waitFor();
    expect(await page.evaluate(async (id) => (await (await fetch(`/api/quizzes/${id}`)).json()).shared.standing, id)).toBe("private");
    // The way back leads to where they said it, not to a list that is a quiz already.
    await page.goBack();
    await page.waitForURL(`${SITE}/en/quizzes`);
    await page.goto(`${SITE}/make?describe`);
    await page.locator("#wish").waitFor();
    expect(await rows(page)).toBe(0);
  }));

  test("from the first page, a window asks what the game should be about, and has the way to build it by hand; what was typed there is not lost when it is closed", () => visit(async (page) => {
    const opens = async () => { await button(page, "Create your own game").click(); await page.locator("dialog[open] .ideas button:not([disabled])").first().waitFor(); };
    await page.goto(SITE);
    await opens();
    await page.locator("dialog").getByRole("link", { name: "Or add the questions yourself" }).dispatchEvent("click"); // this browser has no top layer: what is under the window covers it
    await at(page, "/en/make");
    expect(await page.locator("dialog, #wish").count()).toBe(0); // by hand: its name, then its questions
    await page.goto(SITE);
    await opens();
    expect(await page.locator("dialog .btn").isDisabled()).toBe(true); // nothing is said yet
    await page.fill("#wish", "8 questions about Moses");
    await page.locator("dialog .dialog-close").dispatchEvent("click");
    await page.locator("dialog").waitFor({ state: "detached" });
    await at(page, "/en/");
    await opens();
    expect(await page.inputValue("#wish")).toBe("8 questions about Moses");
    await page.locator("dialog .btn", { hasText: "Suggest questions" }).dispatchEvent("click");
    await at(page, "/en/make");
    await page.locator(".picked li").first().waitFor();
    expect([await rows(page), await page.locator("dialog").count()]).toEqual([8, 0]);
  }));

  test("where nothing can be described, the first page leads straight to building a game by hand", () => visit(async (page) => {
    await page.addInitScript(() => {
      const real = globalThis.fetch;
      globalThis.fetch = (async (url: string, init?: RequestInit) => (String(url).endsWith("/site") ? Response.json({ ...(await (await real(url, init)).json()), ai: false }) : real(url, init))) as typeof fetch;
    });
    await page.goto(SITE);
    await page.getByRole("link", { name: "Create your own game" }).click();
    await at(page, "/en/make");
    await page.locator(".quiz-name input").waitFor();
    expect(await page.locator("dialog, #wish").count()).toBe(0);
  }));

  test("the box itself shows what is being done, as the site tells it, and nothing around it says how; what is quick or fails leaves nothing of it behind", () => visit(async (page) => {
    // The site's own lines are in tests/wish.test.ts. Here they come one by one, when this test says so: this light browser gets a whole answer at once.
    await page.addInitScript(() => {
      const real = globalThis.fetch;
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        if (!String(url).endsWith("/wish") || !(globalThis as any).slow) return real(url, init);
        return { ok: true, status: 200, body: new ReadableStream({ start: (to) => void ((globalThis as any).tell = (what: object) => to.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(what)}\n\n`))) }) };
      }) as typeof fetch;
    });
    await page.goto(`${SITE}/make?describe`);
    await page.locator("#wish").waitFor();
    await page.evaluate(() => void ((globalThis as any).slow = true));
    // Whether what is beside the search shows: the questions chosen before, adding others by hand, the ideas.
    const beside = () => page.evaluate(() => [".picked", ".add-row", ".ideas"].map((part) => { const it = document.querySelector(part); return Boolean(it && it.getClientRects().length); }));
    expect(await beside()).toEqual([false, true, true]);
    const box = () => page.evaluate(() => [document.querySelectorAll(".wish-box .turns").length, ...[...document.querySelectorAll(".wish-box .steps-now li")].map((li) => li.className)]);
    const tell = async (what: object) => { await page.evaluate((what) => (globalThis as any).tell(what), what); await Bun.sleep(100); };
    await ask(page, "8 questions about Moses in his old age");
    await page.locator(".turns").waitFor();
    expect([await box(), await page.locator("#wish").evaluate((box) => (box as HTMLTextAreaElement).readOnly)]).toEqual([[1, "", "", ""], true]); // at once, before the site says a word
    for (const [step, shown] of [["verses", ["now", "", ""]], ["questions", ["done", "now", ""]], ["choosing", ["done", "done", "now"]]] as const) {
      await tell({ step });
      expect([await box(), await beside()]).toEqual([[1, ...shown], [false, false, false]]); // only the search
    }
    await tell({ error: "ai" });
    await page.getByText("We couldn't choose the questions just now.").waitFor();
    expect([await box(), await beside()]).toEqual([[0], [false, true, true]]);
    await page.evaluate(() => void ((globalThis as any).slow = false));
    await ask(page, "8 questions about Moses");
    await page.locator(".picked li").first().waitFor();
    expect([await box(), await rows(page), await beside()]).toEqual([[0], 8, [true, true, false]]);
    // The questions they had step aside, too, and are there again when another search finds nothing.
    await page.evaluate(() => void ((globalThis as any).slow = true));
    await ask(page, "8 questions about nothing we have");
    await page.locator(".turns").waitFor();
    expect(await beside()).toEqual([false, false, false]);
    await tell({ step: "questions" }); // a quick search never looks for verses: that step isn't ticked
    expect(await box()).toEqual([1, "", "now", ""]);
    await tell({ done: { title: { ro: "", en: "" }, wanted: 8, questions: [] } });
    await page.locator(".turns").waitFor({ state: "detached" });
    expect([await rows(page), await beside()]).toEqual([8, [true, true, false]]);
    for (const at of ["/make?describe", "/en/make?describe", "/quizzes", "/en/quizzes"]) {
      await page.goto(SITE + at);
      await page.locator("#wish").waitFor();
      expect([at, /\b(AI|IA)\b|inteligen|artificial|Claude|model/i.exec(await page.locator(".create").first().innerText())]).toEqual([at, null]);
    }
    await page.goto(`${SITE}/en/make?describe`);
    await page.locator(".create .fine a").click();
    await page.getByText("Claude Haiku").first().waitFor(); // the privacy page says who gets what they write
  }));

  // `now`: as Chrome tries it out; `next`: as the draft of 2026-12-23 has it.
  for (const which of ["now", "next"] as const) test(`the browser's own assistant finds questions on a subject and makes a quiz of them in two calls (${which})`, () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.addInitScript((which) => {
      const tools: Record<string, any> = ((globalThis as any).tools = {}), registerTool = async (tool: any) => void (tools[tool.name] = tool);
      if (which === "now") Object.defineProperty(Document.prototype, "modelContext", { value: { registerTool }, configurable: true });
      else Object.defineProperty(globalThis, "toolManager", { value: { registerTool, waitForToolsUntil: (ready: Promise<unknown>) => ((globalThis as any).ready = ready) }, configurable: true });
    }, which);
    await page.goto(`${SITE}/panel`);
    await page.waitForFunction(() => (globalThis as any).tools?.delete_quiz);
    const said = await page.evaluate(() => Object.values((globalThis as any).tools).map(({ execute: _, ...tool }: any) => tool)) as any[];
    const search = said.find((t) => t.name === "search_questions"), words = search.naturalLanguageProperties ?? search, away = said.find((t) => t.name === "delete_quiz");
    expect([words.title, /\S/.test(words.description), words.inputSchema.type]).toEqual(["Search the public questions", true, "object"]);
    if (which === "now") expect([search.annotations, away.annotations.consequentialHint]).toEqual([{ readOnlyHint: true, untrustedContentHint: true, consequentialHint: false }, true]);
    else expect([words.annotations, away.naturalLanguageProperties.annotations.effectHint, typeof words.outputSchema, await page.evaluate(() => (globalThis as any).ready.then(() => "all there"))]).toEqual([{ effectHint: "none", outputTrustHint: "untrusted", audienceHint: "user" }, "consequential", "object", "all there"]);
    const run = (name: string, input: unknown) => page.evaluate(([name, input]) => (globalThis as any).tools[name as string].execute(input, { signal: new AbortController().signal }), [name, input] as const) as Promise<any>;
    const found = await run("search_questions", { closest: { passages: ["Psalms 90:12", "Lamentations 3:22-23"], words: ["numără zilele"] }, language: "ro", count: 10 });
    expect([found.questions.length, found.questions.some((q: any) => q.verse.startsWith("Psalmii 90:12"))]).toEqual([10, true]);
    expect(JSON.stringify(found).length).toBeLessThan(3500);
    const made = await run("create_quiz", { title: { ro: "Sfârșit de an", en: "The end of the year" }, questions: found.questions.map((q: any) => q.id) });
    expect(made).toMatchObject({ slides: 10, problems: [], public: false });
    await page.getByText("The end of the year").first().waitFor(); // the page shows it at once
    // What is refused is said in words to act on; and without an account there are no right answers for it either.
    expect((await run("get_quiz", { id: "nothing-here" })).error).toContain("list_quizzes gives the ids");
    await page.evaluate(() => fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect((await run("search_questions", { closest: { words: ["Moise"] } })).error).toContain("not signed in");
  }));

  test("once the day's are used up, whoever has no account is asked to sign in, and then their wish goes on by itself; whoever has one is told to write to us", () => visit(async (page) => {
    await page.goto(`${SITE}/make?describe`);
    await page.locator("#wish").waitFor();
    await page.route("**/wish", (route) => route.fulfill({ status: 429, json: { error: "ai-nobody" } }), { times: 1 });
    await ask(page, "8 questions about Moses");
    await page.getByText("Sign in and you have 20 a day.").waitFor();
    await page.locator(".wish-failed").getByRole("button", { name: "Sign in" }).click();
    await page.locator("input[type=email]").waitFor();
    await page.evaluate(() => fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ana", email: `ana-${crypto.randomUUID()}@example.com`, password: "o-parola-buna" }) }));
    await page.reload();
    await page.locator(".picked li").first().waitFor();
    expect([await rows(page), await page.locator(".wish-failed").count()]).toEqual([8, 0]);
    await page.route("**/wish", (route) => route.fulfill({ status: 429, json: { error: "ai-often" } }), { times: 1 });
    await ask(page, "8 questions about David");
    const letter = page.locator(".wish-failed a");
    await letter.waitFor();
    const [email, { contact }] = await page.evaluate(async () => [(await (await fetch("/api/me")).json()).email, await (await fetch("/api/site")).json()]);
    const to = new URL((await letter.getAttribute("href"))!);
    expect([to.protocol, to.pathname, to.searchParams.get("body")?.endsWith(email)]).toEqual(["mailto:", contact, true]);
  }));

  test("whoever turns back from signing in has made nothing: signing in later, for something else, only signs them in", () => visit(async (page) => {
    await page.goto(`${SITE}/make?describe`);
    await ask(page, "8 questions about Moses");
    await page.locator(".picked li").first().waitFor();
    await button(page, "Create the quiz").click();
    await page.locator("input[type=email]").waitFor();
    await page.goto(`${SITE}/make?describe`);
    await page.locator("#wish").waitFor();
    await page.goto(`${SITE}/account`); // for something else
    await page.locator("input[type=email]").waitFor();
    await page.evaluate(() => fetch("/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ana", email: `ana-${crypto.randomUUID()}@example.com`, password: "o-parola-buna" }) }));
    await page.goto(`${SITE}/make?describe`);
    await page.locator(".picked li").first().waitFor();
    await Bun.sleep(400);
    expect([new URL(page.url()).pathname, await rows(page), await page.evaluate(async () => (await (await fetch("/api/quizzes?mine")).json()).length)]).toEqual(["/en/make", 8, 0]);
  }));

  test("without an account our questions are added from the list; to write one people sign in, and by every way back the same quiz is there", () => visit(async (page) => {
    await page.goto(`${SITE}/make?describe`);
    await ask(page, "8 questions about Moses");
    await page.locator(".picked li").first().waitFor();
    await page.locator(".picked .round").first().click();
    await byHand(page, "Goliath");
    const left = await texts(page), same = async () => { await page.locator(".picked li").first().waitFor(); expect([new URL(page.url()).pathname, await texts(page), await page.locator(".add-one").count()]).toEqual(["/en/make", left, 0]); };
    expect([left.length, await page.locator(".picked b").count()]).toEqual([8, 0]); // and no right answer is shown
    const toSignIn = async () => { await wantsToWrite(page); expect(await page.locator(".add-one .tile").count()).toBe(0); await page.locator(".add-sign .btn").click(); await page.locator("input[type=email]").waitFor(); };
    // Turned back: by the button below, the one at the top, the browser's own, and by loading the page again.
    for (const turn of [() => button(page, "Back to the quiz").click(), () => page.locator("header .back").click(), () => page.goBack(), () => page.reload()]) { await toSignIn(); await turn(); await same(); }
    // Signed in on the page itself, the window to write is open at once.
    await toSignIn();
    await button(page, "Create a new account").click();
    await page.fill("[name=email]", `${crypto.randomUUID()}@example.com`);
    await page.fill("[name=password]", "o-parola-buna");
    await page.locator("button[type=submit]").click();
    await page.locator(".add-one .tile").first().waitFor();
    expect(await texts(page)).toEqual(left);
    await writes(page, "Who built the ark?");
    await goOn(page).dispatchEvent("click");
    await page.locator(".add-one").waitFor({ state: "detached" });
    expect(await texts(page)).toEqual([...left, "Who built the ark?"]);
  }));

  test("by Google too: whoever comes back signed in goes on to write, and whoever turned back there finds the quiz", () => visit(async (page) => {
    const asked: any[] = [];
    await page.route("**/site", (route) => route.fulfill({ json: { google: true, mail: true, ai: true, ebiblia: false, files: false, controller: "", contact: "" } }));
    await page.route("**/sign-in/social", (route) => (asked.push(route.request().postDataJSON()), route.fulfill({ json: { url: `${SITE}/en/login?make&error=access_denied` } })));
    await page.goto(`${SITE}/make?describe`);
    await ask(page, "8 questions about Moses");
    await page.locator(".picked li").first().waitFor();
    const left = await texts(page), toGoogle = async () => { await wantsToWrite(page); await page.locator(".add-sign .btn").click(); await page.locator(".google").click(); await page.waitForURL("**/login?make**"); };
    await toGoogle();
    expect([asked[0].callbackURL, asked[0].errorCallbackURL]).toEqual(["/en/make", "/en/login?make&by=google"]);
    await page.getByRole("link", { name: "Back to the quiz" }).click();
    await page.locator(".picked li").first().waitFor();
    expect([await texts(page), await page.locator(".add-one").count()]).toEqual([left, 0]);
    // This time they do sign in there.
    await toGoogle();
    await joins(page);
    await page.goto(`${SITE}/en/make?describe`);
    await page.locator(".add-one .tile").first().waitFor();
    expect(await texts(page)).toEqual(left);
  }));

  test("the list of found questions: a lost connection is said beside the button for more, which then goes on, and without an account it says why it ends at 100", () => visit(async (page) => {
    await page.goto(`${SITE}/make?describe`);
    await page.locator(".add-row").click();
    await page.fill(".add-one input[type=search]", "Jesus");
    const more = button(page, "Load more questions"), shown = () => page.locator(".to-pick li").count(), ends = page.locator(".add-body .notice-box");
    await more.waitFor();
    await page.route(/\/questions$/, (route) => route.abort());
    await more.click();
    await page.locator(".add-body .btn + .error").waitFor();
    expect([await shown(), await page.locator(".add-body .error").count(), await ends.count()]).toEqual([10, 1, 0]);
    await page.unroute(/\/questions$/);
    for (let n = 20; n <= 100; n += 10) {
      await more.click();
      await page.waitForFunction((n) => document.querySelectorAll(".to-pick li").length === n, n);
      expect(await page.locator(".add-body .error").count()).toBe(0);
    }
    expect([await more.count(), await ends.textContent()]).toEqual([0, "Without an account you see the first 100 questions. For others, search with other words or sign in."]);
  }));

  test("a question of their own: what is missing is said, half of one is still there after a reload, it can be changed in the list, and the quiz is kept with it", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.goto(`${SITE}/make?describe`);
    await wantsToWrite(page); // also before there is any list
    const missing = async () => { await goOn(page).dispatchEvent("click"); expect(await page.locator(".add-one [role=alert] p").allTextContents()).toEqual(["The text is missing.", "Write at least two options."]); };
    await missing();
    for (const [name, words] of [["Write the question here", " "], ["Option 1", "Noah"], ["Option 2", " "]] as const) await field(page, name).fill(words); // a space alone is no text
    await missing();
    await field(page, "Write the question here").fill("Who built");
    await page.reload();
    await wantsToWrite(page);
    expect(await field(page, "Write the question here").inputValue()).toBe("Who built");
    await writes(page, "Who built the ark?");
    await goOn(page).dispatchEvent("click");
    await page.locator(".picked li").first().waitFor();
    expect([await texts(page), await page.locator(".picked b").textContent()]).toEqual([["Who built the ark?"], "Noah"]);
    await button(page, "Edit: Who built the ark?").click();
    await field(page, "Write the question here").fill("Who made the ark?");
    await goOn(page).dispatchEvent("click");
    await page.locator(".add-one").waitFor({ state: "detached" });
    // A new wish leaves it where it is, and the next one they write begins empty.
    await ask(page, "8 questions about Moses");
    await page.waitForFunction(() => document.querySelectorAll(".picked li").length === 9);
    expect((await texts(page))[0]).toBe("Who made the ark?");
    await wantsToWrite(page);
    expect(await field(page, "Write the question here").inputValue()).toBe("");
    await page.locator(".dialog-close").click();
    const left = await texts(page);
    await button(page, "Create the quiz").click();
    await page.getByText("What would you like to play?").waitFor();
    const kept = await page.evaluate(async () => (await (await fetch(`/api/quizzes/${location.pathname.split("/").pop()}`)).json()).quiz.slides);
    expect([kept.map((s: any) => s.text.en || s.text.ro), kept[0].options.length]).toEqual([left, 2]);
  }));

  test("some are taken out, one is put back, another is added by hand, and it is kept as they left it", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.goto(`${SITE}/make?describe`);
    await ask(page, "8 questions about Moses");
    await page.locator(".picked li").first().waitFor();
    expect([await rows(page), await page.locator(".picked b").count()]).toEqual([8, 8]); // with the right answers, for whoever has an account
    const [first, second] = await texts(page);
    // Whoever leaves right after a tap finds it done, too: the moment the list on the page changes, it is kept.
    await page.evaluate(() => {
      const seen = { changes: 0, late: 0 };
      new MutationObserver(() => {
        const shown = document.querySelectorAll(".picked li:not(.took-out)").length;
        seen.changes++;
        if (JSON.parse(sessionStorage.getItem("bq:make")!).draft.list.length !== shown) seen.late++;
      }).observe(document.querySelector(".picked")!, { childList: true });
      Object.assign(window, { seen });
    });
    // The way back stands right where the question was: a second tap there takes out no other.
    const cross = page.locator(".picked .round").first(), { x, y, width, height } = (await cross.boundingBox())!;
    for (const _ of [1, 2]) await page.mouse.click(x + width / 2, y + height / 2);
    expect([await rows(page), await page.locator(".picked li").first().getAttribute("class")]).toEqual([7, "took-out"]);
    await cross.click();
    await button(page, "Put it back").click();
    expect([await rows(page), await page.locator(".picked strong").first().textContent()]).toEqual([7, second!]);
    await byHand(page, "Goliath");
    expect(await rows(page)).toBe(8);
    const left = await texts(page);
    expect(left).not.toContain(first!);
    expect(await page.evaluate(() => (window as unknown as { seen: object }).seen)).toEqual({ changes: 4, late: 0 });
    // Loaded again, or left and come back to: nothing of it is lost.
    await page.reload();
    await page.locator(".picked li").first().waitFor();
    expect([await page.inputValue("#wish"), await texts(page)]).toEqual(["8 questions about Moses", left]);
    await page.fill("section label input", "Youth night");
    await button(page, "Create the quiz").click();
    await page.getByText("What would you like to play?").waitFor();
    const kept = await page.evaluate(async () => { const [q] = await (await fetch("/api/quizzes?mine")).json(); const { quiz } = await (await fetch(`/api/quizzes/${q.id}`)).json(); return [quiz.title.en, quiz.slides.map((s: { text: { en: string } }) => s.text.en)]; });
    expect(kept).toEqual(["Youth night", left]);
  }));

  test("asked again: the name they gave stays, and what they had too when nothing fits; more than 40 is told", () => visit(async (page) => {
    await signUp(page, "Olga");
    await page.goto(`${SITE}/make?describe`);
    const told = async (wish: string, then: string) => (await ask(page, wish), page.getByText(then).waitFor());
    // The quiz is named by itself, and by each new wish again, until they give it a name.
    const name = () => page.inputValue("section label input");
    await ask(page, "7 questions about David and Goliath");
    await page.locator(".picked li").first().waitFor();
    expect(await name()).toBe("David and Goliath");
    await told("90 questions about Moses", "At most 40 questions are chosen at once, not 90.");
    expect(await name()).toBe("Moses");
    await page.fill("section label input", "Youth night");
    await told("football results", "the ones from before stay");
    expect([await rows(page), await page.inputValue("section label input")]).toEqual([40, "Youth night"]);
    await told("broken", "We couldn't choose the questions just now.");
    expect([await rows(page), await page.getByText("the ones from before stay").count()]).toEqual([40, 0]);
    // The list is much longer than the screen: the page stays where the message is, at its top.
    await page.evaluate(() => new Promise((then) => requestAnimationFrame(() => requestAnimationFrame(then))));
    expect(await page.locator(".create .error").evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThan(0);
    await ask(page, "7 questions about David");
    await page.waitForFunction(() => document.querySelectorAll(".picked li:not(.took-out)").length === 7);
    expect(await page.inputValue("section label input")).toBe("Youth night");
  }));

  test("when the AI doesn't answer, the page says so, keeps what they wrote, and the search still works", () => visit(async (page) => {
    await signUp(page, "Dan");
    await page.goto(`${SITE}/make?describe`);
    await ask(page, "broken, please");
    await page.getByText("We couldn't choose the questions just now.").waitFor();
    expect(await page.inputValue("#wish")).toBe("broken, please");
    await byHand(page, "Goliath");
    expect(await rows(page)).toBe(1);
  }));

  test("an idea is one tap; random questions online need no account, and nobody is told of a leaderboard", () => visit(async (page) => {
    await page.goto(`${SITE}/quizzes`);
    await page.locator(".create .ideas button:not([disabled])", { hasText: "Paul's journeys" }).click();
    await page.locator(".picked li").first().waitFor();
    expect(await page.inputValue("#wish")).toBe("Paul's journeys");
    await page.goto(`${SITE}/make/random`); // where they were asked for before
    await at(page, "/en/play");
    await toWho(page, "Quiz for points", ["The Apostles and the Church"]);
    await answer(page, "With players online");
    await page.locator(".online-lobby").waitFor();
    expect(await page.locator("main").innerText()).not.toMatch(/Apostles|random/); // nothing is said of questions at random
    expect(await page.getByText(/on the leaderboard/).count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("bq:top"))).toBeNull(); // no answer to what they were not asked
  }));
});

test("a person's quizzes are in their account, not in the menu: the three changed last, to play or to open, and the way to all of them", () => visit(async (page) => {
  await signUp(page, "Green Oak");
  await page.goto(`${SITE}/en/account`);
  await page.getByText("The quizzes you create will appear here").waitFor();
  expect(await page.locator(".menu a").evaluateAll((all) => all.map((a) => a.getAttribute("href")))).toEqual(["/en/", "/en/top", "/en/account"]);
  const made = await page.evaluate(async () => {
    const all: number[] = [];
    for (const n of [1, 2, 3, 4]) {
      all.push(await fetch("/api/quizzes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ format: "bible-quiz/1", title: { ro: "", en: `Evening ${n}` }, slides: [] }) }).then((r) => r.status));
      await new Promise((ok) => setTimeout(ok, 20)); // each later than the one before
    }
    return all;
  });
  expect(made).toEqual([201, 201, 201, 201]);
  // Players reported two questions: the number stands at the account, where the line that leads to them is.
  await page.route(/\/(-|api)\/me$/, async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), reports: 2 } }));
  await page.goto(`${SITE}/en/account`);
  const mine = page.locator('[aria-labelledby="my-quizzes"]');
  await mine.locator(".window").first().waitFor();
  expect(await mine.locator("li:has(.window) strong").allInnerTexts()).toEqual(["Evening 4", "Evening 3", "Evening 2"]);
  expect([await page.locator('.menu a[href="/en/account"] .count').innerText(), await mine.locator('.line[href="/en/panel"] .count').innerText()]).toEqual(["2", "2"]);
  await mine.getByRole("button", { name: "Start: Evening 3" }).dispatchEvent("click"); // this browser knows no layers
  await page.locator("dialog").waitFor({ state: "attached" });
  await page.goto(`${SITE}/en/account`);
  await mine.getByRole("link", { name: "See all (4)" }).click();
  await page.locator(".quiz-list li").nth(3).waitFor();
  expect([new URL(page.url()).pathname, await page.locator('.menu [aria-current="page"]').getAttribute("href"), await page.locator(".top .back").count()]).toEqual(["/en/panel", "/en/account", 1]);
}));

describe("sharing a quiz", () => {
  const write = async (page: Page, title: string) => {
    await button(page, "Create a new quiz").click();
    await page.waitForURL(/panel\/./);
    await page.getByLabel("Title", { exact: true }).first().fill(title);
    await page.locator(".strip ol .strip-item").first().click();
    await page.locator(".paper textarea, .paper input").first().fill("Who built the ark?");
    for (const [i, name] of ["Noah", "Lot"].entries()) await page.locator(".options textarea").nth(i).fill(name);
    await page.locator(".options .tick").first().click();
  };
  const card = (page: Page, title: string) => page.locator(".quiz-list li", { hasText: title });

  test("whoever leaves a finished quiz is offered its link, once; to make it public is another button", () => visit(async (page) => {
    await signUp(page, "Miriam");
    await write(page, "First");
    await button(page, "Done").click();
    await page.locator("dialog .share").waitFor();
    expect(await page.locator("dialog h2").textContent()).toBe("Your quiz is ready!");
    expect(await page.locator("dialog").innerText()).not.toMatch(/public|private|only mine/i);
    await page.locator("dialog[open] .dialog-close").dispatchEvent("click"); // this browser draws nothing, so it can't tell what a finger would reach
    await page.locator("dialog").waitFor({ state: "detached" });
    expect(await card(page, "First").locator(".state-tag").textContent()).toBe("Only mine");

    await card(page, "First").getByRole("link", { name: "Edit" }).click();
    await page.locator(".strip ol .strip-item").first().click();
    await page.locator(".paper textarea, .paper input").first().fill("Who built the big ark?");
    await button(page, "Done").click();
    await card(page, "First").waitFor();
    await Bun.sleep(300); // it would be there by now
    expect(await page.locator("dialog").count()).toBe(0);

    await button(page, "Make it public: First").click();
    expect(await page.locator("dialog h2").textContent()).toBe("Do you want it to be public?");
    await button(page, "No, I don't want it public").click();
    await page.locator("dialog").waitFor({ state: "detached" });
    await button(page, "Make it public: First").click();
    await button(page, "Yes, make it public").click();
    await button(page, "OK").click();
    await card(page, "First").getByText("Waiting for approval").waitFor();
  }));

  /** The link that the open window sends, which closes then. The code to scan has the same one. */
  const linkIn = async (page: Page) => {
    const sends = page.locator('dialog .share .invites a[href^="https://wa.me/"]');
    await sends.waitFor({ state: "attached" });
    const link = decodeURIComponent((await sends.getAttribute("href"))!).split(" ").pop()!;
    expect(await page.locator("dialog .share .qr").getAttribute("aria-label")).toBe(link.replace("/en/", "/"));
    await page.locator("dialog[open]:has(.share) .dialog-close").dispatchEvent("click");
    await sends.waitFor({ state: "detached" });
    return link;
  };

  test("whoever made a quiz shares its link at once, and somebody without an account plays it from there", async () => {
    let link = "", id = "";
    await visit(async (page) => {
      await signUp(page, "Estera");
      await write(page, "By link");
      id = /panel\/([\w-]+)/.exec(page.url())![1]!;
      await button(page, "Done").click();
      await page.locator("dialog").getByRole("button", { name: "Share", exact: true }).click();
      link = await linkIn(page);
      expect(link).toBe(`${SITE}/en/quiz/${id}`);
      await card(page, "By link").getByText("Open by link").waitFor();
      // The same link wherever the quiz is.
      await button(page, "Share: By link").click();
      expect(await linkIn(page)).toBe(link);
      await card(page, "By link").getByRole("button", { name: "Start" }).click();
      await page.locator(".quiz-dialog").getByRole("button", { name: "Share", exact: true }).click();
      expect(await linkIn(page)).toBe(link);
      for (const [path, there] of [[`/en/panel/${id}`, ".editor-top"], [`/en/make/${id}`, ".start-here"]] as const) {
        await page.goto(SITE + path);
        await page.locator(there).getByRole("button", { name: "Share", exact: true }).click();
        expect([path, await linkIn(page)]).toEqual([path, link]);
      }
    });
    await visit(async (page) => {
      await page.goto(link);
      await asksFor(page, "What would you like to play?");
      expect(await page.locator("h1").innerText()).toBe("By link");
      expect(await page.locator("main").innerText()).not.toContain("Who built the ark?");
      await answer(page, "Quiz for points");
      await asksFor(page, "Who are you playing with?");
      expect(await page.locator(".pick b").allInnerTexts()).toEqual(["Just me", "With my friends"]); // no strangers: it is in no list
      await answer(page, "Just me");
      await page.getByText("Who built the ark?").waitFor();
      // At the end they can send it on: the same link, and nothing that only its maker may do.
      await page.locator("button", { hasText: "Noah" }).click({ timeout: 15_000 });
      await page.locator("button.go").first().click();
      await button(page, "Invite friends").click();
      expect(await linkIn(page)).toBe(link);
    });
  });

  test("a ready quiz, random questions and a game that goes on have a Share button too", () => visit(async (page) => {
    await page.goto(`${SITE}/en/quizzes`);
    await page.locator(".covers .cover").first().click();
    await page.locator(".quiz-dialog").getByRole("button", { name: "Share", exact: true }).click();
    const link = await linkIn(page);
    expect(link).toMatch(new RegExp(`^${SITE}/en/quiz/[\\w-]+$`));
    await page.goto(link);
    await page.locator(".start-here").getByRole("button", { name: "Share", exact: true }).click();
    expect(await linkIn(page)).toBe(link);
    const code = await page.evaluate(async (quizId) => {
      const { code, token } = await (await fetch("/api/games", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quizId }) })).json();
      localStorage.setItem(`bq:host:${code}`, JSON.stringify({ token }));
      return code;
    }, READY);
    await page.goto(`${SITE}/en/host/${code}`);
    await page.locator("header").getByRole("button", { name: "Invite more friends", exact: true }).click();
    expect(await linkIn(page)).toBe(`${SITE}/en/${code}`);
    // At the end of a game with friends the link is this game's: who comes now plays the next one.
    const random = (await new Person().send("POST", "/api/games", { quizId: "random-5" })).body;
    await page.goto(`${SITE}/en/${random.code}`);
    await page.fill("#name", "Ana");
    await goIn(page);
    await page.getByText("You're in").first().waitFor();
    const boss = await Seat.open(random.code, { role: "host", token: random.token });
    await boss.until((s) => s.view !== null);
    boss.next();
    await boss.phase("open");
    boss.next(); // closes it, whatever it asks for: one tap isn't an answer to every question
    await boss.until((s) => s.view!.phase !== "open");
    boss.say({ t: "end" });
    await button(page, "Invite more friends").click();
    await page.locator("dialog", { hasText: "Anyone joining now plays from the next game." }).waitFor({ state: "attached" });
    expect((await page.locator("dialog .the-code").innerText()).replace(/\D/g, "")).toBe(random.code);
    expect(await linkIn(page)).toBe(`${SITE}/en/${random.code}`);
  }));

  test("a refused one says why where its maker looks, and once changed it can be sent again", () => visit(async (page) => {
    await signUp(page, "Lea");
    await write(page, "Refused");
    await button(page, "Done").click();
    await page.locator("dialog[open] .dialog-close").dispatchEvent("click");
    await page.locator("dialog").waitFor({ state: "detached" });
    await button(page, "Make it public: Refused").click();
    await button(page, "Yes, make it public").click();
    await button(page, "OK").click();
    await card(page, "Refused").getByText("Waiting for approval").waitFor();
    await sql("UPDATE quiz SET share = 'refused', share_why = 'Only one question.' WHERE share = 'waiting' AND data::jsonb #>> '{title,en}' = 'Refused'");
    await page.reload();
    await card(page, "Refused").getByText("Only one question.").waitFor();
    await card(page, "Refused").getByRole("link", { name: "Edit" }).click();
    await page.locator(".refusal").getByText("Only one question.").waitFor();
    await page.locator(".strip ol .strip-item").first().click();
    await page.locator(".paper textarea, .paper input").first().fill("Who built the big ark?");
    await button(page, "Done").click();
    await page.locator("dialog").getByText("Only one question.").waitFor();
    await page.locator("dialog").getByRole("button", { name: "Send it again" }).click();
    await button(page, "OK").click();
    await card(page, "Refused").getByText("Waiting for approval").waitFor();
  }));

  test("closing the window is a no: the link isn't offered again", () => visit(async (page) => {
    await signUp(page, "Rut");
    await write(page, "Closed");
    await button(page, "Done").click();
    await page.locator("dialog .share").waitFor();
    await page.locator(".dialog-close").dispatchEvent("click"); // this browser draws nothing, so it can't tell what a finger would reach
    await page.locator("dialog").waitFor({ state: "detached" });
    await page.reload(); // the editor's own memory is gone too
    await card(page, "Closed").getByRole("link", { name: "Edit" }).click();
    await page.locator(".strip ol .strip-item").first().click();
    await page.locator(".paper textarea, .paper input").first().fill("Who built the big ark?");
    await button(page, "Done").click();
    await card(page, "Closed").waitFor();
    await Bun.sleep(300);
    expect(await page.locator("dialog").count()).toBe(0);
  }));

  test("an unfinished quiz is not asked about, and the owner's address shows nothing to anyone else", () => visit(async (page) => {
    await signUp(page, "Dan");
    await button(page, "Create a new quiz").click();
    await page.waitForURL(/panel\/./);
    await button(page, "Done").click();
    await page.locator(".quiz-list li").waitFor();
    await Bun.sleep(300);
    expect([await page.locator("dialog").count(), await page.locator(".menu a").count()]).toEqual([0, 3]);
    const said = async (path: string) => { await page.goto(`${SITE}${path}`); await page.locator("main.notice h1").waitFor(); return page.locator("main").innerText(); };
    expect(await said("/admin")).toBe(await said("/nothing-here"));
  }));
});

const OWNER = process.env.OWNER_EMAIL ?? "stapan@example.com";
/** Somebody at this browser who looks after the site, for as long as `run` takes. */
const asOwner = (run: (page: Page) => Promise<void>) => visit(async (page) => {
  // Theirs by the site's own rule: the address is OWNER_EMAIL and it is proven.
  if (!(await sql(`SELECT 1 FROM "user" WHERE email = '${OWNER}'`)).length) await Person.signedUp("stapan", OWNER);
  await sql(`UPDATE "user" SET "emailVerified" = true WHERE email = '${OWNER}'`);
  const id = (await sql(`SELECT id FROM "user" WHERE email = '${OWNER}'`))[0].id;
  await signUp(page, "Eva");
  // Whoever is signed in here becomes the owner for a while: their password is another test's.
  const eva = (await page.evaluate(() => fetch("/api/me").then((r) => r.json()))).email as string;
  await sql(`UPDATE "user" SET email = 'was-${OWNER}' WHERE id = '${id}'`);
  await sql(`UPDATE "user" SET email = '${OWNER}', "emailVerified" = true WHERE email = '${eva}'`);
  try {
    await run(page);
  } finally {
    await sql(`UPDATE "user" SET email = '${eva}' WHERE email = '${OWNER}'`);
    await sql(`UPDATE "user" SET email = '${OWNER}' WHERE id = '${id}'`);
  }
});

describe("the owner's pages", () => {
  test("each that the menu of Admin names is there, and one has what players said after a game", () => asOwner(async (page) => {
    const word = crypto.randomUUID();
    await sql(`INSERT INTO opinion (id, at, quiz_id, way, liked, better) VALUES ('${word}', ${Date.now()}, 'random-15', 'alone', 'Nice ${word}', NULL)`);
    await page.goto(`${SITE}/en/admin`);
    await page.locator(".admin-tabs a").first().waitFor();
    const tabs = await page.locator(".admin-tabs a").evaluateAll((all) => all.map((a) => [a.textContent!.replace(/\d+$/, ""), (a as HTMLAnchorElement).pathname] as const));
    expect(tabs.length).toBeGreaterThan(6);
    for (const [name, to] of tabs) {
      await page.goto(SITE + to);
      await page.locator('.admin-tabs [aria-current="page"]', { hasText: name }).waitFor();
    }
    await page.goto(`${SITE}/en/admin/opinions`);
    const said = page.locator(".an-opinion", { hasText: word });
    await said.waitFor();
    expect(await said.innerText()).toMatch(/How did you like the game\?\s+Nice [\w-]+\s+.* · Alone · Questions at random/i);
    await sql(`DELETE FROM opinion WHERE id = '${word}'`);
  }));
});

describe("the owner's page of a quiz", () => {
  test("anybody's quiz opens in the editor from its page there, and what the owner changes is saved in it", () => asOwner(async (page) => {
    const maker = await Person.signedUp("maker"), quiz = { format: "bible-quiz/1", title: { ro: "Arca", en: "The ark" }, slides: [{ type: "question", text: "Who built the ark?", options: [{ text: "Noah", correct: true }, { text: "Abraham" }] }] };
    const { id } = (await maker.send("POST", "/api/quizzes", quiz)).body;
    // To anybody else its address in the editor shows nothing.
    expect((await (await Person.signedUp("other")).send("GET", `/api/quizzes/${id}`)).status).toBe(404);
    for (const one of [READY, id]) {
      await page.goto(`${SITE}/admin/quizzes/${one}`);
      await page.locator(".stand-row").waitFor();
      const shares = page.locator(".stand-row").getByRole("button", { name: "Share", exact: true });
      if (one === READY) {
        await shares.click();
        expect(decodeURIComponent((await page.locator("dialog .invites a").getAttribute("href"))!)).toEndWith(` ${SITE}/en/quiz/${one}`);
        await page.locator("dialog[open] .dialog-close").dispatchEvent("click");
      } else expect(await shares.count()).toBe(0); // only its maker opens it to others
      await page.locator(".stand-row").getByRole("link", { name: "Edit" }).click();
      await page.waitForURL(`**/panel/${one}`);
      await page.locator(".strip .about").click();
      await page.locator("main.desk input").first().waitFor();
      expect([one, await page.getByText("This quiz is somebody else's.").count()]).toEqual([one, one === id ? 1 : 0]);
    }
    await page.locator("main.desk input").first().fill("The ark of Noah");
    await button(page, "Done").click();
    await page.waitForURL(`**/admin/quizzes/${id}`);
    await page.locator(".stand-row").waitFor();
    expect((await maker.send("GET", `/api/quizzes/${id}`)).body).toMatchObject({ mine: true, public: false, quiz: { title: { en: "The ark of Noah" } } });
    // It is still its maker's: the owner's own list, where their account leads, doesn't have it.
    await page.goto(`${SITE}/en/panel`);
    await page.locator(".make-ways").waitFor();
    expect(await page.locator(".quiz-list").getByText("The ark").count()).toBe(0);
  }));
});

describe("hiding somebody's quiz", () => {
  test("the owner comes from its page to the editor and hides it there: the link opens nothing until it is shown again", async () => {
    const email = `maker-${crypto.randomUUID()}@example.com`, maker = await Person.signedUp("maker", email), quiz = { format: "bible-quiz/1", title: { ro: "De ascuns", en: "To be hidden" }, slides: [{ type: "question", text: "Who built the ark?", options: [{ text: "Noah", correct: true }, { text: "Abraham" }] }] };
    const { id } = (await maker.send("POST", "/api/quizzes", quiz)).body, seen = async () => (await new Person().raw("GET", `/quiz/${id}`)).status;
    await maker.send("POST", `/api/quizzes/${id}/link`);
    await maker.send("POST", `/api/me/name?of=${(await maker.send("GET", "/api/me")).body.id}`, { name: "Maker", top: false }); // or they are asked for it first
    const saved = (page: Page) => page.waitForResponse((r) => r.request().method() === "PUT"), switchOf = (page: Page) => page.getByRole("switch", { name: /Hide this quiz/ });
    await asOwner(async (page) => {
      await page.goto(`${SITE}/en/quiz/${id}`);
      await page.getByRole("link", { name: "Edit" }).click();
      const hide = switchOf(page);
      await hide.waitFor();
      expect([await hide.getAttribute("aria-checked"), await seen()]).toEqual(["false", 200]);
      await Promise.all([saved(page), hide.click()]);
      await page.getByText("Hidden by the site").waitFor();
      expect(await seen()).toBe(404);
    });
    // Its maker, who shared it before, is given no link that opens nothing: they read why.
    await visit(async (page) => {
      await page.goto(`${SITE}/en/privacy`);
      await page.evaluate((email) => fetch("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "o-parola-buna" }) }), email);
      await page.goto(`${SITE}/en/panel`);
      await page.getByRole("button", { name: /^Share: To be hidden/ }).click();
      await page.locator("dialog .error").getByText("have hidden this quiz").waitFor();
      expect(await page.locator("dialog .share .invites").count()).toBe(0);
    });
    await asOwner(async (page) => {
      const hide = switchOf(page);
      await page.goto(`${SITE}/en/panel/${id}`);
      await hide.waitFor();
      // What the owner changes after that is saved, and it stays hidden.
      await Promise.all([saved(page), page.locator("main.desk input").first().fill("Hidden and changed")]);
      await page.getByText("Saved").first().waitFor();
      expect([await hide.getAttribute("aria-checked"), await seen()]).toEqual(["true", 404]);
      await page.goto(`${SITE}/en/admin/quizzes/${id}`);
      await page.locator(".stand-row").getByText("Hidden").waitFor();
      await page.locator(".stand-row").getByRole("link", { name: "Edit" }).click();
      await Promise.all([saved(page), hide.click()]);
      await page.getByText("Open by link").waitFor();
      expect(await seen()).toBe(200);
    });
  });
});

describe("the questions with problems", () => {
  test("the owner goes through them one by one, writes their own, and takes it back", () => asOwner(async (page) => {
    const lent = await Person.signedUp("lent");
    const count = async () => Number((await page.locator(".one-by-one h2").innerText()).match(/\d+/)![0]);
    const press = (name: string) => button(page, name).dispatchEvent("click"); // this browser draws nothing, so it can't tell what a finger would reach
    const asked = () => page.locator(".doubtful h3").first().innerText();
    await page.goto(`${SITE}/admin/questions`);
    await page.locator(".doubtful").waitFor();
    const [all, first] = [await count(), await asked()];
    await press("Later");
    await page.waitForFunction((was) => document.querySelector(".doubtful h3")!.textContent !== was, first);
    expect(await count()).toBe(all);
    const second = await asked();
    const read = page.waitForResponse((r) => r.url().endsWith("/admin/doubts") && r.request().method() === "GET");
    await press("Keep it");
    await page.getByText("The question stays as it was.").waitFor();
    expect(await count()).toBe(all - 1);
    const third = await asked();
    expect([first, second]).not.toContain(third);
    // The list comes anew behind it: the one that is read stays, and the one for later does not come back before the others.
    await (await read).finished();
    await Bun.sleep(300);
    expect(await asked()).toBe(third);
    await press("Undo");
    await page.waitForFunction((was) => document.querySelector(".doubtful h3")!.textContent === was, second);
    await press("Write my own");
    await page.locator("dialog .paper textarea, dialog .paper input").first().fill("Is this my own question?");
    await page.locator("dialog").getByRole("button", { name: /^Save/ }).dispatchEvent("click");
    await page.getByText(/^Your correction is saved/).waitFor();
    await page.goto(`${SITE}/admin/questions?show=settled`);
    await page.getByText("Is this my own question?").waitFor();
    await page.locator(".ad-rows button").first().click();
    await page.getByText("The decision is undone.").waitFor();
    // Decided in another window while the owner writes: their words are for that question, and never go to the next one.
    await page.goto(`${SITE}/admin/questions`);
    await page.locator(".doubtful").waitFor();
    const [mine, next] = (await page.evaluate(() => fetch("/api/admin/doubts").then((r) => r.json()))).open;
    await press("Write my own");
    await page.locator("dialog .paper textarea, dialog .paper input").first().fill("Whose words are these?");
    await page.evaluate((d) => fetch("/api/admin/doubts/decide", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: d.id, decision: "kept", was: d.question }) }), mine);
    for (let i = 0; i < 2; i++) {
      const answer = page.waitForResponse((r) => r.url().endsWith("/doubts/decide"));
      await page.locator("dialog").getByRole("button", { name: /^Save/ }).dispatchEvent("click");
      expect((await answer).status()).toBe(409);
      await Bun.sleep(300);
    }
    const { open, settled } = await page.evaluate(() => fetch("/api/admin/doubts").then((r) => r.json()));
    expect([open.find((d: { id: string }) => d.id === next.id)?.question, settled.map((d: { id: string }) => d.id)]).toEqual([next.question, [mine.id]]);
    await page.evaluate((id) => fetch("/api/admin/doubts/undo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }), mine.id);
    // The last one: it says so there, with a way back, also when players reported something else.
    await sql("UPDATE doubt SET decision = 'kept', decided_at = 1, was = doubt::json ->> 'proposal' WHERE decision IS NULL AND question <> (SELECT question FROM doubt ORDER BY position LIMIT 1)");
    await sql(`INSERT INTO report (quiz_id, question, answer, times) SELECT id, data::json #>> '{slides,0,id}', 'Noe', 1 FROM quiz WHERE id = '${READY}' ON CONFLICT DO NOTHING`);
    await page.goto(`${SITE}/admin/questions`);
    await page.getByText("One question left").waitFor();
    await press("Keep it");
    await page.getByText("You have decided all the doubtful questions.").waitFor();
    await Bun.sleep(300);
    await press("Undo");
    await page.getByText("One question left").waitFor();
    await sql("UPDATE doubt SET decision = NULL, decided_at = NULL, was = NULL WHERE decided_at = 1");
    await sql(`DELETE FROM report WHERE quiz_id = '${READY}' AND answer = 'Noe'`);
    expect((await lent.send("GET", "/api/admin/doubts")).status).toBe(404);
  }));

  test("the owner notes something under a question, finds it again, and loses none of it by pressing another button", () => asOwner(async (page) => {
    const press = (at: Locator, name: string) => at.getByRole("button", { name, exact: true }).dispatchEvent("click");
    const card = (n: number) => page.locator(".slides > li").nth(n), note = page.locator(".own-note > p"), field = page.locator(".own-note textarea");
    const kept = async () => Object.values(await page.evaluate(() => fetch("/api/admin/notes").then((r) => r.json()))).map((n: any) => n.said).sort();
    await sql("DELETE FROM question_note");
    try {
      await page.goto(`${SITE}/admin/quizzes/${READY}`);
      await card(1).waitFor();
      expect(await page.locator(".noted-ones").count()).toBe(0);
      await press(card(1), "Add a note");
      await field.fill("Ask the pastor");
      await press(card(1), "Save");
      await note.waitFor();
      await page.reload();
      await note.waitFor();
      expect([await card(1).locator(".own-note > p").innerText(), await page.locator(".noted-ones a").allInnerTexts()]).toEqual(["Ask the pastor", ["2"]]);
      // In another window it says something else by now: nothing is written over it unseen.
      await press(card(1), "Change");
      await field.fill("Mine");
      await sql("UPDATE question_note SET said = 'Theirs'");
      await press(card(1), "Save");
      await page.getByText("It now says: Theirs").waitFor();
      expect([await field.inputValue(), await kept()]).toEqual(["Mine", ["Theirs"]]);
      await press(card(1), "Save");
      await note.waitFor();
      expect(await kept()).toEqual(["Mine"]);
      // Under a doubtful question: the owner decides about it before they save what they wrote.
      await page.goto(`${SITE}/admin/questions`);
      const doubtful = page.locator(".doubtful");
      await doubtful.waitFor();
      await press(doubtful, "Add a note");
      await field.fill("Kept, as the verse says so");
      await press(page.locator(".decide"), "Keep it");
      await page.getByRole("button", { name: "With notes (2)" }).dispatchEvent("click");
      await page.locator(".noted").nth(1).waitFor();
      expect(await note.allInnerTexts()).toEqual(["Kept, as the verse says so", "Mine"]);
      // Deleted by mistake, and back.
      const first = page.locator(".noted").first();
      await press(first, "Delete");
      await page.getByText("The note is deleted.").waitFor();
      expect(await kept()).toEqual(["Mine"]);
      await press(first, "Undo");
      await first.locator(".own-note").waitFor();
      expect(await kept()).toEqual(["Kept, as the verse says so", "Mine"]);
      // From the list to the question in its quiz.
      await page.locator(".noted").nth(1).locator("small a").dispatchEvent("click");
      await card(1).waitFor();
      expect(await page.evaluate(() => [location.hash.length > 3, document.activeElement?.id === location.hash.slice(1)])).toEqual([true, true]);
    } finally {
      await sql("DELETE FROM question_note");
      await sql("UPDATE doubt SET decision = NULL, decided_at = NULL, was = NULL, became = NULL, places = NULL WHERE decision = 'kept'");
    }
  }));
});

describe("the warm-up questions", () => {
  test("the owner writes them, changes their order, turns them on, and takes them out again", () => asOwner(async (page) => {
    const press = (name: string | RegExp) => page.getByRole("button", { name }).dispatchEvent("click");
    const write = async (question: string) => {
      await press("Add a question");
      await page.locator("dialog .paper textarea, dialog .paper input").first().fill(question);
      await page.locator("dialog").getByRole("button", { name: "Save" }).dispatchEvent("click");
      await page.locator("dialog .hint").first().waitFor(); // not kept while something is missing
      for (const [i, words] of ["Yes", "No"].entries()) await page.locator("dialog .tile textarea, dialog .tile input").nth(i).fill(words);
      await page.locator("dialog .tick").first().dispatchEvent("click");
      await page.locator("dialog").getByRole("button", { name: "Save" }).dispatchEvent("click");
      await page.locator(".warm-ups strong").filter({ hasText: question }).waitFor();
    };
    const kept = async () => { const { on, questions } = await page.evaluate(() => fetch("/api/admin/warm-up").then((r) => r.json())); return [on, questions.map((q: { text: { en: string } }) => q.text.en)]; };
    const first = (question: string) => page.waitForFunction((q) => document.querySelector(".warm-ups strong")?.textContent === q, question);
    await page.goto(`${SITE}/admin/warm-up`);
    await page.getByText("Write the first question").waitFor();
    expect(await page.locator("[role=switch]").count()).toBe(0);
    await write("Is it warm?");
    await write("Is it cold?");
    await press("Move up: Is it cold?");
    await first("Is it cold?");
    expect(await kept()).toEqual([false, ["Is it cold?", "Is it warm?"]]);
    await page.locator("[role=switch]").dispatchEvent("click");
    await page.locator("[role=switch][aria-checked=true]").waitFor();
    expect(await kept()).toEqual([true, ["Is it cold?", "Is it warm?"]]);
    for (const question of ["Is it cold?", "Is it warm?"]) {
      await press(`Delete: ${question}`);
      await page.locator("dialog").getByRole("button", { name: "Delete" }).dispatchEvent("click");
      await page.locator(".warm-ups strong").filter({ hasText: question }).waitFor({ state: "detached" });
    }
    expect(await kept()).toEqual([false, []]);
  }));

  test("what another window wrote meanwhile stays, also when the owner saves theirs again", () => asOwner(async (page) => {
    const put = (questions: object[]) => page.evaluate(async (questions) => {
      const { version } = await fetch("/api/admin/warm-up").then((r) => r.json());
      return fetch("/api/admin/warm-up", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: false, questions, version }) }).then((r) => r.status);
    }, questions);
    const kept = () => page.evaluate(() => fetch("/api/admin/warm-up").then((r) => r.json()).then((w) => w.questions.map((q: { text: { en: string } }) => q.text.en) as string[]));
    const save = async () => {
      const answer = page.waitForResponse((r) => r.url().endsWith("/admin/warm-up") && r.request().method() === "PUT");
      await page.locator("dialog").getByRole("button", { name: "Save" }).dispatchEvent("click");
      return (await answer).status();
    };
    try {
      expect(await put([ask("First?")])).toBe(200);
      await page.goto(`${SITE}/admin/warm-up`);
      await page.getByRole("button", { name: "Add a question" }).dispatchEvent("click");
      await page.locator("dialog .paper textarea, dialog .paper input").first().fill("Mine?");
      for (const [i, words] of ["Yes", "No"].entries()) await page.locator("dialog .tile textarea, dialog .tile input").nth(i).fill(words);
      await page.locator("dialog .tick").first().dispatchEvent("click");
      expect(await put([ask("First?"), ask("Theirs?")])).toBe(200);
      expect(await save()).toBe(409);
      await page.locator("dialog").getByText("changed in another window").waitFor();
      expect(await save()).toBe(200);
      expect(await kept()).toEqual(["First?", "Theirs?", "Mine?"]);
    } finally {
      await put([]);
    }
  }));

  test("a window with something written in it asks before it goes, and keeps it for whoever writes on", () => asOwner(async (page) => {
    await page.goto(`${SITE}/admin/warm-up`);
    const text = page.locator("dialog .paper textarea, dialog .paper input").first(), press = (name: string) => page.locator("dialog").getByRole("button", { name }).dispatchEvent("click");
    await page.getByRole("button", { name: "Add a question" }).dispatchEvent("click");
    await text.waitFor();
    await press("Close");
    await page.waitForFunction(() => !document.querySelector("dialog")); // nothing written, nothing asked
    await page.getByRole("button", { name: "Add a question" }).dispatchEvent("click");
    await text.fill("Half a question");
    await press("Close");
    await press("Keep writing");
    expect(await text.inputValue()).toBe("Half a question");
    await press("Cancel");
    await press("Close without saving");
    await page.waitForFunction(() => !document.querySelector("dialog"));
  }));

  const t = (s: string) => ({ ro: s, en: s }), ask = (s: string) => ({ type: "question", text: t(s), options: [{ text: t("Yes"), correct: true }, { text: t("No") }], reference: t("Genesis 1:1") });
  test("whoever makes a quiz writes some of its own, or turns its warm-up off", () => visit(async (page) => {
    await signUp(page, "Mia");
    const id = await page.evaluate((quiz) => fetch("/api/quizzes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(quiz) }).then((r) => r.json()).then((q) => q.id), { title: t("Mine"), slides: [ask("One?")] });
    const kept = () => page.evaluate((id) => fetch(`/api/quizzes/${id}`).then((r) => r.json()).then((q) => q.quiz.warmUp ?? null), id);
    /** What is written on the page is saved by itself a moment later. */
    const becomes = async (right: (warmUp: { on: boolean; questions: { text: { en: string } }[] } | null) => boolean) => { for (let i = 0; i < 60 && !right(await kept()); i++) await Bun.sleep(100); expect(right(await kept())).toBe(true); };
    await page.goto(`${SITE}/panel/${id}`);
    await page.locator(".strip button").first().dispatchEvent("click");
    await page.getByText("You haven't written any.").waitFor();
    expect(await kept()).toBeNull();
    await page.locator(".own-warm-up").getByRole("button", { name: "Add a question" }).dispatchEvent("click");
    await page.locator("dialog .paper textarea, dialog .paper input").first().fill("Warm?");
    for (const [i, words] of ["Yes", "No"].entries()) await page.locator("dialog .tile textarea, dialog .tile input").nth(i).fill(words);
    await page.locator("dialog .tick").first().dispatchEvent("click");
    await page.locator("dialog").getByRole("button", { name: "Save" }).dispatchEvent("click");
    await page.getByText("Only these come up").waitFor();
    await becomes((w) => w?.on === true && w.questions[0]?.text.en === "Warm?");
    await page.locator(".own-warm-up [role=switch]").dispatchEvent("click");
    await page.getByText("This quiz has no warm-up.").waitFor();
    await becomes((w) => w?.on === false && w.questions.length === 1); // and what was written stays
  }));

  test("on a phone in the lobby: opened by its player or by whoever leads, told right from wrong there, and gone when the game starts", () => visit(async (page) => {
    const maker = await Person.signedUp("cald"), { id } = (await maker.send("POST", "/api/quizzes", { title: t("Hot"), slides: [ask("One?")], warmUp: { on: true, questions: [ask("Warm?"), ask("Hot?")] } })).body;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId: id })).body, host = await Seat.open(code, { role: "host", token });
    const press = (name: string) => page.getByRole("button", { name }).dispatchEvent("click"), warming = page.locator(".warming");
    await page.goto(`${SITE}/${code}`);
    await page.locator("#name").fill("Pia");
    await page.locator("form button[type=submit]").click();
    await press("Warm up while you wait");
    await warming.getByText("Warm?").waitFor();
    await warming.locator("button.tile").nth(1).dispatchEvent("click");
    await warming.getByText("Not this time").waitFor();
    expect(await warming.locator(".tile.right").innerText()).toContain("Yes");
    expect(await warming.getByText("Those were all").count()).toBe(0);
    await press("Next question");
    await warming.getByText("Hot?").waitFor();
    await warming.locator("button.tile").first().dispatchEvent("click");
    await warming.getByText("Correct!").waitFor();
    await warming.getByText("Those were all the warm-up questions.").waitFor();
    await press("Start them again");
    await warming.getByText("Warm?").waitFor();
    await press("Close the warm-up");
    await warming.waitFor({ state: "detached" });
    host.say({ t: "warmAll", on: true });
    await warming.waitFor();
    host.next();
    await warming.waitFor({ state: "detached" });
    await page.getByText("One?").waitFor();
    await host.phase("ready");
    expect(host.view).toMatchObject({ index: 0, answered: 0, names: [{ name: "Pia", score: 0 }] });
  }));
});

describe("what PostHog would be told", () => {
  test("each step of a visit once, tied together, with nothing about who it is, and nothing kept in the browser", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), began = new Date().toISOString();
    const quizId = (await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: { ro: "Corabia", en: "The ark" }, slides: [{ type: "question", text: "Who was on the ark?", options: [{ text: "Noah", correct: true }, { text: "Abraham" }] }] })).body.id;
    const { code, token } = (await maker.send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/quizzes`);
    await page.locator(".covers .cover").first().click();
    await page.locator(".quiz-dialog").waitFor();
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    // Within the page, as a press on a link does: loaded anew it would be another visit.
    await page.evaluate((code) => { const a = document.createElement("a"); a.href = `/${code}`; document.body.append(a); a.click(); }, code);
    await page.locator("button.tile:not([disabled])").first().click({ timeout: 10_000 });
    await page.locator(".go").click({ timeout: 10_000 });
    const mine = await stepsSince(began, (s) => s.event === "game finished");
    expect(mine.map((s) => [s.event, s.properties.$pathname ?? s.properties.way])).toEqual([["$pageview", "/quizzes"], ["quiz opened", undefined], ["$pageview", "/game"], ["game joined", "alone"], ["game started", "alone"], ["game finished", "alone"]]);
    expect(new Set(mine.flatMap((s) => [s.distinct_id, s.properties.$session_id])).size).toBe(1);
    for (const secret of [code, quizId, token, "ark", "Corabia"]) expect(JSON.stringify(mine)).not.toContain(secret);
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
    expect(kept).not.toContain(mine[0]!.distinct_id);
  }));

  test("a quiz made is told once, and saved once however often it is changed", () => visit(async (page) => {
    await signUp(page, "Ana");
    const began = new Date().toISOString();
    await page.goto(`${SITE}/quizzes`);
    await page.locator(".covers .cover", { hasNotText: "Random" }).first().click(); // the general ones, drawn anew for each game, can't be copied
    await button(page, "Copy to my quizzes").click();
    await page.waitForURL(/\/panel\/.+/);
    const title = page.locator("main input:visible").first();
    for (const name of ["The first name", "Another name"]) {
      const saved = page.waitForResponse((r) => r.request().method() === "PUT");
      await title.fill(name);
      await saved;
    }
    await page.goto(`${SITE}/terms`); // the last step: all before it have come by then
    const mine = await stepsSince(began, (s) => s.properties.$pathname === "/terms");
    expect(mine.map((s) => s.properties.$pathname ?? s.event)).toEqual(["/quizzes", "quiz opened", "quiz made", "/panel/quiz", "quiz saved", "/terms"]);
    expect(JSON.stringify(mine)).not.toMatch(/first name|another name|Ana/);
  }));

  test("a call sent to friends is told once each time, by who plays and by who only hosts, without the link that was sent", () => visit(async (page) => {
    const maker = await Person.signedUp("maker"), began = new Date().toISOString();
    const quizId = quizzes.pop()!;
    await page.goto(SITE);
    // WhatsApp itself stays closed.
    await page.evaluate(() => document.addEventListener("click", (e) => void ((e.target as Element).closest("a[target=_blank]") && e.preventDefault())));
    const codes: string[] = [];
    for (const hosts of [false, true]) {
      const { code, token } = (await maker.send("POST", "/api/games", { quizId, friends: !hosts })).body;
      codes.push(code);
      await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: !hosts, alone: false })]);
      await page.evaluate((to) => { const a = document.createElement("a"); a.href = to; document.body.append(a); a.click(); }, hosts ? `/host/${code}` : `/${code}`);
      if (!hosts) {
        await page.locator("form.entry input, form input").first().fill("Ana");
        await page.locator("form button[type=submit]").click();
      }
      await page.locator(`.invites a[href*="${code}"]`).click();
    }
    await page.evaluate(() => { const a = document.createElement("a"); a.href = "/terms"; document.body.append(a); a.click(); });
    const mine = await stepsSince(began, (s) => s.properties.$pathname === "/terms");
    expect(mine.map((s) => s.properties.$pathname ?? s.event)).toEqual(["/", "/game", "game joined", "quiz shared", "/host", "quiz shared", "/terms"]);
    for (const secret of [...codes, quizId, "Ana"]) expect(JSON.stringify(mine)).not.toContain(secret);
  }));

  test("a page whose steps are blocked, as by an ad blocker, works the same", () => visit(async (page) => {
    let blocked = 0;
    const broke: Error[] = [];
    page.on("pageerror", (error) => broke.push(error));
    await page.route(/\/steps$/, (route) => (blocked++, route.abort()));
    await page.goto(`${SITE}/quizzes`);
    await page.locator(".covers .cover").first().click();
    await page.locator(".quiz-dialog").waitFor();
    expect(blocked).toBeGreaterThan(0);
    expect(broke).toEqual([]);
  }));
});

describe("where a quiz is made", () => {
  const file = (title: string, text: string) => {
    const words = (said: string) => ({ ro: said, en: said });
    const slides = [{ type: "question", text: words(text), options: [{ text: words("Yes"), correct: true }, { text: words("No") }] }];
    return { name: "quiz.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "bible-quiz/1", title: words(title), slides })) };
  };
  /** Up to what was found in the file: whether the window warns, and what its button does. */
  const bring = async (page: Page, ...from: [string, string]) => {
    await button(page, "Import").first().click();
    await page.locator("dialog input[type=file]").setInputFiles(file(...from));
    await page.locator("dialog .found").waitFor();
    return [await page.getByText("The file will replace everything now in this quiz.").count(), await page.locator("dialog .dialog-end .btn").last().innerText()];
  };
  const bringIn = async (page: Page) => (await page.locator("dialog .dialog-end .btn").last().click(), page.locator("dialog").waitFor({ state: "detached" }));

  test("a new one starts by the person's own quizzes, a file comes in on its page, and one with something in it is not replaced without a warning", () => visit(async (page) => {
    await signUp(page, "Ana");
    const make = button(page, "Create a new quiz");
    await make.waitFor();
    // It is in the page itself, under the words that say what will be there, beside the one other way: to describe a quiz. No Import there.
    expect([await make.count(), await page.locator("main .empty .btn").allInnerTexts(), await button(page, "Import").count()]).toEqual([1, ["Create a new quiz", "Describe your quiz"], 0]);
    await make.click();
    await page.waitForURL(/\/panel\/.+/);
    await page.locator("main input").first().waitFor();
    expect(await bring(page, "From a file", "First?")).toEqual([0, "Import"]);
    await bringIn(page);
    await page.getByText("First?").first().waitFor();

    expect(await bring(page, "Another file", "Second?")).toEqual([1, "Replace"]);
    await page.goto(`${SITE}/panel`); // away, without pressing it
    const own = page.locator(".quiz-list li");
    await own.first().waitFor();
    expect([await own.count(), await own.first().locator("strong").innerText()]).toEqual([1, "From a file"]);
    expect([await make.count(), await button(page, "Import").count()]).toEqual([1, 0]);
  }));

  test("a word typed a moment ago counts too, before it is saved", () => visit(async (page) => {
    await signUp(page, "Ana");
    await button(page, "Create a new quiz").click();
    await page.locator("main input").first().fill("Mine");
    expect(await bring(page, "From a file", "First?")).toEqual([1, "Replace"]);
  }));

  test("on a phone, what stands above the first field stays there as its first letter is typed", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.setViewportSize({ width: 320, height: 640 });
    await button(page, "Create a new quiz").click();
    const offer = page.locator("main .file-first"), title = page.locator("main input").first();
    await offer.waitFor();
    await title.fill("M");
    await page.locator(".status.saved").waitFor(); // drawn again since the letter
    expect([await title.inputValue(), await offer.count()]).toEqual(["M", 1]);
  }));
});

describe("a question whose answer players type", () => {
  test("its maker chooses that, and what they wrote for another way waits; then it is played by typing", () => visit(async (page) => {
    await signUp(page, "Lidia");
    await button(page, "Create a new quiz").click();
    await page.waitForURL(/panel\/./);
    await page.getByLabel("Title", { exact: true }).first().fill("The flood");
    await page.locator(".strip ol .strip-item").first().click();
    await page.locator(".paper textarea, .paper input").first().fill("How many days did it rain?");
    const options = page.locator(".options textarea");
    for (const [i, text] of ["7", "40"].entries()) await options.nth(i).fill(text);
    await page.locator(".options .tick").nth(1).click();
    await button(page, "Type a number").click();
    const right = page.getByLabel("The right number");
    expect(await right.inputValue()).toBe("40"); // it was the right option
    expect(await page.locator(".its-rule").innerText()).toContain("40 earns 1,000 points, 45 earns 750, and anything below 20 or above 60 earns nothing");
    await right.fill("forty");
    await page.getByText("Write the right answer.").first().waitFor();
    await button(page, "Pick an option").click();
    expect([await options.nth(0).inputValue(), await options.nth(1).inputValue(), await page.locator(".options .tick[aria-checked=true]").count()]).toEqual(["7", "40", 1]);
    await button(page, "Type a number").click();
    await right.fill("40");
    await page.locator(".status.saved").waitFor();
    const id = /panel\/([^?]+)/.exec(page.url())![1]!;
    const { quiz } = await page.evaluate((id) => fetch(`/-/quizzes/${id}`).then((r) => r.json()), id);
    expect(quiz.slides[0]).toMatchObject({ typed: "number", options: [{ text: { ro: "40", en: "40" }, correct: true }] });

    const { code, token } = await page.evaluate((quizId) => fetch("/-/games", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quizId, alone: true }) }).then((r) => r.json()), id);
    await page.evaluate(([key, pass]) => localStorage.setItem(key!, pass!), [`bq:host:${code}`, JSON.stringify({ token, quizId: id, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const field = page.getByLabel("Type a number"), send = button(page, "Send");
    await field.waitFor();
    await field.fill("many");
    await page.getByText("Digits only, such as 40.").waitFor();
    expect(await send.isDisabled()).toBe(true);
    await field.fill("38");
    await send.click();
    await page.locator(".turn.told").waitFor();
    expect(await page.locator(".typed-tile .tile-text").allTextContents()).toEqual(["40", "38"]);
    expect(await page.locator(".wash.almost").count()).toBe(1);
    await page.getByText("+900").first().waitFor();
  }));
});

describe("a picture or a video of a question", () => {
  /** The first question of a new quiz, open in the editor. `choose`: a file as it comes from the person's own computer; a large one only says that it is. */
  const editor = async (page: Page, run: (choose: (name: string, bytes: number[], size?: number) => Promise<void>, sent: string[]) => Promise<void>) => {
    await signUp(page, "Ana");
    const t = (words: string) => ({ ro: words, en: words }), sent: string[] = [];
    const id = await page.evaluate(async (quiz) => (await (await fetch("/api/quizzes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(quiz) })).json()).id as string,
      { title: t("Media"), slides: [{ type: "question", text: t("Who?"), options: [{ text: t("Noah"), correct: true }, { text: t("Lot") }] }] });
    page.on("request", (r) => /\/media/.test(r.url()) && sent.push(r.method()));
    await page.goto(`${SITE}/panel/${id}`);
    await page.locator(".strip-item").nth(1).click();
    await page.locator(".media-add").waitFor();
    await run((name, bytes, size) => page.evaluate(({ name, bytes, size }) => {
      const file = new File([new Uint8Array(bytes)], name), field = document.querySelector<HTMLInputElement>(".media input[type=file]")!;
      if (size) Object.defineProperty(file, "size", { value: size });
      Object.defineProperty(field, "files", { value: [file], configurable: true });
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }, { name, bytes, size }), sent);
  };
  const MP4 = [0, 0, 0, 24, ...Buffer.from("ftypisom"), ...Array(20).fill(0)];

  test("over 100 MB it is refused before anything is sent, with where to write for more, in both languages", () => visit(async (page) => editor(page, async (choose, sent) => {
    const says = page.locator(".media [role=alert]");
    await choose("film.mp4", MP4, 100 * 1024 * 1024 + 1);
    await says.waitFor();
    expect(await says.innerText()).toBe("This file has 100.1 MB, and the limit is 100 MB. If you need more, write to us at contact@versete-biblice.ro.");
    await page.locator("header .language").click();
    await page.locator("#language-ro").click();
    await page.locator("dialog").waitFor({ state: "detached" });
    await choose("film.mp4", MP4, 100 * 1024 * 1024 + 1);
    await page.getByText("scrie-ne la contact@versete-biblice.ro").waitFor();
    expect(await says.innerText()).toBe("Fișierul are 100,1 MB, iar limita este de 100 MB. Dacă ai nevoie de mai mult, scrie-ne la contact@versete-biblice.ro.");
    expect(sent).toEqual([]);
  })));

  test("what is no picture or video is refused whatever it is called, with nothing sent", () => visit(async (page) => editor(page, async (choose, sent) => {
    await choose("photo.jpg", [...Buffer.from("<html>not a picture</html>")]);
    const says = page.locator(".media [role=alert]");
    await says.waitFor();
    expect(await says.innerText()).toContain("We couldn't read this file.");
    expect(sent).toEqual([]);
  })));
});

test("the end of the first page has short links in two groups, what to do and then the papers, and not the site's name again", () => visit(async (page) => {
  await page.goto(SITE);
  const links = page.locator("footer .foot-links a");
  await links.first().waitFor();
  expect(await page.locator("footer .foot-links").evaluateAll((groups) => groups.map((g) => [...g.querySelectorAll("a")].filter((a) => !a.href.includes("github")).map((a) => a.textContent)))).toEqual([["Quizzes", "ChatGPT and Claude"], ["Privacy", "Terms"]]);
  expect(await page.locator("footer .logo").count()).toBe(0);
  for (const [path, title] of [["/quizzes", "All Bible quizzes"], ["/assistants", "Create a quiz with ChatGPT or Claude"], ["/privacy", "Privacy policy"], ["/terms", "Terms of use"]] as const) {
    expect(await page.locator(`footer a[href="/en${path}"]`).count()).toBe(1);
    expect(await (await fetch(SITE + path, { headers: { "accept-language": "en" } })).text()).toContain(`<h1>${title}</h1>`);
  }
  await page.evaluate(() => dispatchEvent(new Event("beforeinstallprompt"))); // the browser can install it: one link more
  await page.locator("footer .get-app").waitFor();
  await page.locator("footer .foot-links").first().locator(".get-app").click();
  await page.locator("dialog .install").waitFor();
}));

test("eBiblia's site has no footer, not even before the script runs; its account page has the privacy policy and the terms, signed in or not", () => visit(async (page) => {
  const there = SITE.replace("127.0.0.1", "ebiblia.localhost"), links = page.locator(".card .line, .card .fine a");
  const papers = async () => {
    await page.goto(`${there}/en/account`);
    for (const paper of ["/privacy", "/terms"]) await links.and(page.locator(`[href="/en${paper}"]`)).waitFor();
  };
  for (const lang of ["ro", "en"]) {
    expect(await (await fetch(there, { headers: { "accept-language": lang } })).text()).not.toMatch(/href="[^"]*\/(terms|privacy|assistants)"/);
    expect(await (await fetch(SITE, { headers: { "accept-language": lang } })).text()).toMatch(/href="[^"]*\/terms"/);
  }
  await page.goto(there);
  for (const [lang, width] of [["ro", 390], ["en", 1280]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate((to) => localStorage.setItem("bq:lang", to), lang);
    await page.goto(there);
    await page.locator(`html[lang=${lang}]`).waitFor({ state: "attached" });
    await page.locator(".play-now").waitFor();
    expect(await page.locator(".home-foot").count()).toBe(0);
  }
  await papers();
  await page.locator(".other-way").click();
  await page.fill("[name=email]", `${crypto.randomUUID()}@example.com`);
  await page.fill("[name=password]", "o-parola-buna");
  await page.locator("button[type=submit]").click();
  await page.locator('.my-account a[href="/en/results"]').waitFor(); // signed in, on the same page
  await papers();
  await links.and(page.locator('[href="/en/terms"]')).click();
  await page.locator("h1", { hasText: "Terms of use" }).waitFor();
}));

test("eBiblia's site names the source of the questions only in its terms; the main one, on each page as before", () => visit(async (page) => {
  const there = SITE.replace("127.0.0.1", "ebiblia.localhost"), source = page.locator("a[href*='resursecrestine.ro']"), id = "rc-people-moses-1";
  const cases: [path: string, shown: (page: Page) => Promise<unknown>][] = [
    ["/en/quizzes", (p) => p.locator(".covers li").first().waitFor()],
    [`/en/quiz/${id}`, (p) => p.locator(".quiz-asks details, .quiz-asks li").first().waitFor({ state: "attached" })],
    ["/en/play", (p) => p.locator(".way-asks").waitFor()],
  ];
  for (const [path, shown] of cases) {
    for (const [site, named] of [[there, false], [SITE, true]] as const) {
      if (path !== "/en/play") expect([site, path, (await (await fetch(site + path)).text()).includes("<a href=\"https://biblia.resursecrestine.ro")]).toEqual([site, path, named && path !== "/en/quizzes"]);
      await page.goto(site + path);
      await shown(page);
      if (named) await source.first().waitFor({ state: "attached" });
      expect([site, path, (await source.count()) > 0]).toEqual([site, path, named]);
    }
  }
  // The window where a game starts.
  await page.goto(`${there}/en/quizzes`);
  await page.locator(".cover").first().click();
  await page.locator(".quiz-dialog").waitFor();
  expect(await source.count()).toBe(0);
  for (const [site, count] of [[there, 1], [SITE, 0]] as const) expect((await (await fetch(`${site}/en/terms`)).text()).split('href="https://biblia.resursecrestine.ro').length - 1).toBe(count);
}));

describe("the admin area, with more than one domain", () => {
  test("whoever looks after them all chooses one; after them, in the same tab, another owner of the main one finds their own", () => visit(async (page) => {
    const boss = process.env.OWNER_EMAIL ?? "stapan@example.com", second = `${crypto.randomUUID()}@example.com`, other = new URL(SITE).host.replace("127.0.0.1", "ebiblia.localhost");
    await sql(`DELETE FROM "user" WHERE email = '${boss}'`);
    for (const email of [boss, second]) await Person.signedUp("stapan", email);
    await sql(`UPDATE "user" SET "emailVerified" = true WHERE email IN ('${boss}', '${second}')`); // as an emailed link does: tests/admin.test.ts
    await sql(`INSERT INTO owner (email, added_at) VALUES ('${second}', 0)`);
    const asked: string[] = [];
    page.on("request", (r) => void (/\/admin\/(now|quizzes)/.test(r.url()) && asked.push(r.url())));
    const signIn = async (email: string) => {
      await page.goto(`${SITE}/en/login`);
      await page.fill("[name=email]", email);
      await page.fill("[name=password]", "o-parola-buna");
      await page.locator("button[type=submit]").click();
      await page.waitForFunction(() => !location.pathname.endsWith("/login"));
      await page.goto(`${SITE}/en/admin`);
    };
    const figures = page.locator(".figures").first(), choice = page.locator(".domain-choice select");
    try {
      await signIn(boss);
      await choice.waitFor();
      await choice.selectOption(other);
      await figures.waitFor();
      expect(asked.at(-1)).toContain(encodeURIComponent(other));
      await page.goto(`${SITE}/en/account`);
      await button(page, "Sign out").click();
      await page.waitForFunction(() => !location.pathname.endsWith("/account"));
      asked.length = 0;
      await signIn(second);
      await figures.waitFor(); // and not "This page or quiz was not found."
      expect([asked.length > 0, asked.filter((url) => url.includes("site=")), await choice.count()]).toEqual([true, [], 0]);
    } finally {
      await sql(`DELETE FROM owner WHERE email = '${second}'`);
    }
  }));
});

test("the link of somebody named to look after a domain says, once it is over, to ask whoever named them", () => visit(async (page) => {
  await page.goto(`${SITE}/en/new-password#o-nothingofthekind`);
  await page.getByText("ask whoever added you").waitFor();
  expect(await page.locator('main a[href="/en/forgot"]').count()).toBe(0); // no email would come from there
  await page.goto("about:blank");
  await page.goto(`${SITE}/en/new-password#nothingofthekind`);
  await page.locator('main a[href="/en/forgot"]').waitFor();
}));

test("the end of the first page leads to the code by GitHub's name and mark, in both languages, and only once everyone can open it", async () => {
  const code = "https://github.com/radio-crestin/bible-quiz";
  for (const [url, language, words] of [[code, "en", "GitHub"], [code, "ro", "GitHub"], [null, "en", ""]] as const)
    await visit(async (page) => {
      let asked = 0;
      await page.route(/\/source$/, (route) => (asked++, route.fulfill({ contentType: "application/json", body: JSON.stringify({ url }) }))); // the site's answer; that it asks GitHub is in source.test.ts
      await page.addInitScript((language) => localStorage.setItem("bq:lang", language), language);
      await page.goto(SITE);
      await page.locator("footer .foot-links a").first().waitFor();
      const link = page.locator('footer a[href*="github"]');
      if (url) await link.waitFor();
      else await page.waitForLoadState("networkidle");
      expect([asked, await link.count()]).toEqual([1, url ? 1 : 0]);
      if (url) expect([await link.getAttribute("href"), (await link.innerText()).trim(), await link.locator("svg").count()]).toEqual([url, words, 1]);
    });
});

/** All that these pages ask of the sign-in library, of which only the named addresses are open: SIGN_IN in src/worker/index.ts. */
test("somebody makes an account, leaves it, comes back to let an assistant in, and deletes it", () => visit(async (page) => {
  const email = `${crypto.randomUUID()}@example.com`, submit = page.locator("button[type=submit]");
  const type = async (password: string) => {
    await page.fill("[name=email]", email);
    await page.fill("[name=password]", password);
    await submit.click();
  };
  await page.goto(`${SITE}/account`);
  await button(page, "Create a new account").click();
  await type("o-parola-buna");
  await button(page, "Sign out").click();
  await page.waitForURL(`${SITE}/en/`);

  const back = `${SITE}/privacy`;
  const { client_id } = (await new Person().send("POST", "/api/auth/oauth2/register", { client_name: "Un asistent", redirect_uris: [back], token_endpoint_auth_method: "none" })).body;
  await page.goto(`${SITE}/api/auth/oauth2/authorize?${new URLSearchParams({ client_id, response_type: "code", redirect_uri: back, state: "s", scope: "offline_access", code_challenge: "x".repeat(43), code_challenge_method: "S256" })}`);
  await type("nu-e-asta-deloc");
  await page.getByText("The email or the password is wrong.").waitFor();
  await type("o-parola-buna");
  await page.getByText("Un asistent").waitFor();
  await button(page, "Allow").click();
  await page.waitForURL((url) => url.pathname === "/en/privacy" && url.searchParams.has("code"));

  await page.goto(`${SITE}/account`);
  await page.getByRole("button", { name: /^Delete my account/ }).click(); // the whole line, with what goes with it
  await page.fill("dialog [name=password]", "o-parola-buna");
  await button(page, "Delete for good").click();
  await page.waitForURL(`${SITE}/en/`);
  expect((await new Person().send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" })).status).toBe(401);
}));

test("a quiz's own page says its name in the browser, keeps its questions closed until asked for, and starts a game; the lists lead to it", () => visit(async (page) => {
  // A subject in the list of all of them opens the list it is in at that subject, not at its top.
  await page.goto(`${SITE}/en/quizzes`);
  await page.locator('.subject-links a[href="/en/quizzes/people#joseph-son-of-jacob"]').click();
  await page.waitForFunction(() => document.activeElement?.id === "joseph-son-of-jacob");
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/en/quizzes/people#joseph-son-of-jacob");
  // Back from a quiz, they are where they were in the list, though it is asked for again. This browser draws nothing, so it is told where it stands, and says where it was sent.
  await page.evaluate(() => {
    Object.defineProperty(window, "scrollY", { value: 1234, configurable: true });
    Object.assign(window, { sent: [], scrollTo: (_: number, y: number) => void (window as any).sent.push(y) });
  });
  const it = page.locator(`.quiz-links a[href="/en/quiz/${READY}"]`), asks = page.locator(".quiz-asks details");
  await it.click();
  await asks.waitFor();
  await page.goBack();
  await it.waitFor();
  await page.waitForFunction(() => (window as any).sent.at(-1) === 1234);
  await it.click();
  await asks.waitFor();
  const name = await page.locator("h1").innerText();
  expect([await page.title(), await asks.locator("li p").first().isVisible()]).toEqual([expect.stringMatching(new RegExp(`^${name.replace(/[()]/g, "\\$&")}: \\d+ Bible questions · Bible Quiz$`)), false]);
  await asks.locator("summary").click();
  expect(await asks.locator("li p").first().isVisible()).toBe(true);
  // Opened by its address, it is drawn from what came with it: nothing about the quiz is asked for again.
  const asked: string[] = [];
  page.on("request", (r) => void (/\/quizzes\/[^/]+\/page/.test(r.url()) && asked.push(r.url())));
  await page.reload();
  await asks.waitFor();
  expect(asked).toEqual([]);
  await asksFor(page, "What would you like to play?");
  await answer(page, "Quiz for points");
  await asksFor(page, "Who are you playing with?");
  await answer(page, "Just me");
  await page.waitForURL(/\/en\/\d{6}$/);
}));

test("a quiz without a picture has its name on its cover, away from the edges", () => visit(async (page) => {
  const { body } = await (await Person.signedUp("ana")).send("POST", "/api/quizzes", { format: "bible-quiz/1", title: { ro: "Iona", en: "Jonah" }, slides: [{ type: "question", text: { ro: "Cine?", en: "Who?" }, options: [{ text: { ro: "Iona", en: "Jonah" }, correct: true }, { text: { ro: "Ilie", en: "Elijah" } }] }] });
  await sql(`UPDATE quiz SET public = 1 WHERE id = '${body.id}'`);
  await page.goto(`${SITE}/en/quiz/${body.id}`);
  const cover = page.locator(".quiz-play > .face");
  expect(await cover.innerText()).toBe("Jonah");
  const space = await cover.evaluate((face) => { const { paddingLeft, paddingRight, paddingBottom } = getComputedStyle(face); return [paddingLeft, paddingRight, paddingBottom].map(parseFloat); });
  expect(Math.min(...space)).toBeGreaterThanOrEqual(12);
}));

test("with Apple as with Google: each button leads there, whoever has a password for that email is told which of the two they came from, and joins that one with it", () => visit(async (page) => {
  const asked: any[] = [];
  await page.route("**/site", (route) => route.fulfill({ json: { google: true, apple: true, mail: true, ai: true, ebiblia: false, files: false, controller: "", contact: "" } }));
  for (const path of ["sign-in/social", "link-social"]) await page.route(`**/${path}`, (route) => (asked.push([path, route.request().postDataJSON().provider]), route.fulfill({ json: { url: `${SITE}/en/login?by=apple&error=account_not_linked` } })));
  await page.goto(`${SITE}/en/login`);
  await page.getByRole("button", { name: "Continue with Apple" }).click();
  await page.waitForURL("**/login?by=apple**");
  await page.getByText("next time Apple works too").waitFor();
  const email = `apple-${crypto.randomUUID()}@example.com`;
  await Person.signedUp("ana", email);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("o-parola-buna");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  while (asked.length < 2) await Bun.sleep(20);
  expect(asked).toEqual([["sign-in/social", "apple"], ["link-social", "apple"]]);
}));
