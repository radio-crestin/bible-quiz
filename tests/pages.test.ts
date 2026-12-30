import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { CDPServer } from "@lightpanda/browser";
import { type Browser, type Page, chromium } from "playwright-core";
import { Person, SITE, Seat } from "./support";

/** The pages as a person uses them, in Lightpanda: a light browser that draws nothing. It has one visitor at a time, so these run in turn. */
setDefaultTimeout(30_000);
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
/** The page before an online game, each time of another quiz: this browser has no place in that lobby yet. */
async function online(page: Page) {
  const { code } = (await new Person().send("POST", "/api/online", { quizId: quizzes.pop() })).body;
  await page.goto(`${SITE}/${code}`);
  await page.locator("form.entry button[type=submit]").waitFor();
}
const asks = (page: Page) => page.getByText("Show your result on the leaderboard?").isVisible();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const goIn = (page: Page) => button(page, "I'm in!").click();
/** Goes in for the first time, up to the leaderboard question: it is not beside the name, and nobody is in the lobby before they answer. */
async function goInAsked(page: Page) {
  expect(await asks(page)).toBe(false);
  await goIn(page);
  await page.locator("dialog").waitFor();
  expect([await asks(page), await page.locator(".invites").count()]).toEqual([true, 0]);
}
/** Goes in with an answer given before: straight to the lobby. */
async function goInUnasked(page: Page) {
  await goIn(page);
  await page.locator(".invites, dialog").first().waitFor();
  expect([await asks(page), await page.locator(".invites").count()]).toEqual([false, 1]);
}
async function signUp(page: Page, name: string) {
  await page.goto(`${SITE}/panel`);
  await button(page, "Create a new account").click();
  await page.fill("[name=email]", `${name}-${crypto.randomUUID()}@example.com`);
  await page.fill("[name=password]", "o-parola-buna");
  await page.locator("button[type=submit]").click();
  await page.locator("#name").waitFor();
  await page.fill("#name", name);
  await button(page, "Save").click();
  await page.locator("#name").waitFor({ state: "detached" });
}

describe("before a game", () => {
  test("a name is typed or rolled, another at each press, and none is no name", () => visit(async (page) => {
    await online(page);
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

  test("the leaderboard is asked about once, and nobody is shown by the yes of whoever used this computer before", () => visit(async (page) => {
    await signUp(page, "Ana");
    await online(page);
    await goInAsked(page);
    await page.locator("dialog").getByRole("button", { name: "Close", exact: true }).click(); // no answer: still asked, and not in the lobby
    await page.locator("dialog").waitFor({ state: "detached" });
    await goInAsked(page);
    await button(page, "Yes, show it").click();
    await page.locator(".invites").waitFor();
    await online(page);
    expect([await asks(page), await page.getByText("You'll be on the leaderboard with this name.").isVisible()]).toEqual([false, true]);
    await goInUnasked(page);
    await page.goto(`${SITE}/account`);
    await button(page, "Sign out").click();
    await page.waitForFunction("location.pathname === '/'");
    await signUp(page, "Dan");
    await online(page);
    expect(await page.inputValue("#name")).toBe("Dan");
    await goInAsked(page);
    await button(page, "No, don't show it").click();
    await page.locator(".invites").waitFor();
    await online(page);
    expect([await asks(page), await page.getByText("You won't be on the leaderboard.").isVisible()]).toEqual([false, true]);
    await goInUnasked(page);
  }));

  test("whoever starts one with friends is asked whether all are in one room, and the page then says so", () => visit(async (page) => {
    for (const [answer, chosen] of [["Yes, we're together", "Yes, together"], ["No, in different places", "No, apart"]] as const) {
      await page.goto(`${SITE}/`);
      await page.locator("main button").filter({ hasText: /\d questions/ }).first().click();
      await page.locator(".ways button").filter({ hasText: "With friends" }).click();
      expect(await page.locator(".ways h3").innerText()).toBe("Is everyone in the same room?");
      await page.locator(".ways button").filter({ hasText: answer }).click();
      await page.locator("#name").waitFor();
      await page.fill("#name", "Ana");
      await goIn(page);
      expect(await button(page, chosen).getAttribute("aria-pressed")).toBe("true");
    }
  }));
});

describe("in a game", () => {
  test("a question is reported from an icon at the top, and a report begun before waits there", () => visit(async (page) => {
    const quizId = "easy-start"; // one right answer to each question
    const { code, token } = (await new Person().send("POST", "/api/games", { quizId, alone: true })).body;
    await page.goto(`${SITE}/`);
    await page.evaluate(([code, pass]) => localStorage.setItem(`bq:host:${code}`, pass!), [code, JSON.stringify({ token, quizId, plays: true, alone: true })]);
    await page.goto(`${SITE}/${code}`);
    const bug = page.locator("header .report-open"), box = page.locator("#report-answer"), dialog = page.locator("dialog");
    const close = async () => (await dialog.getByRole("button", { name: "Close", exact: true }).click(), await dialog.waitFor({ state: "detached" }));
    const number = (n: number) => page.locator("header .pill .short", { hasText: new RegExp(`^${n}/`) }).waitFor({ state: "attached", timeout: 10_000 });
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
    await page.locator("button.tile", { hasText: "Shem" }).click({ timeout: 10_000 });
    await speak("ro");
    expect([await page.locator(".sheet").innerText(), await chosen.count(), (await chosen.innerText()).trim()]).toEqual(["Cine a fost pe corabie?", 1, "Sem"]);

    const pass = JSON.parse((await page.evaluate((code) => localStorage.getItem(`bq:player:${code}`), code))!);
    const seat = await Seat.open(code, { role: "player", id: pass.id, token: pass.token });
    await page.getByRole("heading", { name: "Joci în altă fereastră" }).waitFor();
    await speak("en");
    await page.getByRole("heading", { name: "You're playing in another window" }).waitFor();
    seat.leave();

    await page.goto(`${SITE}/000001`);
    await page.locator("main.notice").waitFor();
    expect(await language.count()).toBe(1);
  }));
});

describe("what a quiz is about", () => {
  test("a ready quiz has its picture with its name beside it, on the home page and in its window; one that somebody made keeps its cover", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.goto(SITE);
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

describe("a quiz from our questions", () => {
  const rows = (page: Page) => page.locator(".picked li:not(.took-out)").count();
  test("described in words: some are taken out, one is put back, another is added by hand, and it is kept as they left it", () => visit(async (page) => {
    await signUp(page, "Ana");
    await page.goto(`${SITE}/make`);
    await page.fill("#wish", "8 questions about Moses");
    await button(page, "Choose the questions").click();
    await page.locator(".picked li").first().waitFor();
    expect(await rows(page)).toBe(8);
    const [first, second] = await page.locator(".picked strong").allTextContents();
    // The way back stands right where the question was: a second tap there takes out no other.
    const cross = page.locator(".picked .round").first(), { x, y, width, height } = (await cross.boundingBox())!;
    for (const _ of [1, 2]) await page.mouse.click(x + width / 2, y + height / 2);
    expect([await rows(page), await page.locator(".picked li").first().getAttribute("class")]).toEqual([7, "took-out"]);
    await cross.click();
    await button(page, "Put it back").click();
    expect([await rows(page), await page.locator(".picked strong").first().textContent()]).toEqual([7, second!]);
    await page.fill("section .find-box input", "Goliath");
    await page.locator(".to-pick button:not([disabled])").first().click();
    expect(await rows(page)).toBe(8);
    const left = await page.locator(".picked strong").allTextContents();
    expect(left).not.toContain(first!);
    // Loaded again, or left and come back to: nothing of it is lost.
    await page.reload();
    await page.locator(".picked li").first().waitFor();
    expect([await page.inputValue("#wish"), await page.locator(".picked strong").allTextContents()]).toEqual(["8 questions about Moses", left]);
    await button(page, "Keep it").click();
    await page.locator(".quiz-list li").first().waitFor();
    const kept = await page.evaluate(async () => { const [q] = await (await fetch("/api/quizzes?mine")).json(); return (await (await fetch(`/api/quizzes/${q.id}`)).json()).quiz.slides.map((s: { text: { en: string } }) => s.text.en); });
    expect(kept).toEqual(left);
  }));

  test("asked again: the name they gave stays, and what they had too when nothing fits; more than 40 is told", () => visit(async (page) => {
    await signUp(page, "Olga");
    await page.goto(`${SITE}/make`);
    const ask = async (wish: string, then: string) => (await page.fill("#wish", wish), await page.locator(".wish [type=submit]").click(), page.getByText(then).waitFor());
    await ask("90 questions about Moses", "At most 40 questions are chosen at once, not 90.");
    await page.fill("section label input", "Youth night");
    await ask("football results", "the ones from before stay");
    expect([await rows(page), await page.inputValue("section label input")]).toEqual([40, "Youth night"]);
    await ask("broken", "We couldn't choose the questions just now.");
    expect([await rows(page), await page.getByText("the ones from before stay").count()]).toEqual([40, 0]);
    // The list is much longer than the screen: the page stays where the message is, at its top.
    await page.evaluate(() => new Promise((then) => requestAnimationFrame(() => requestAnimationFrame(then))));
    expect(await page.locator(".wish .error").evaluate((e) => e.getBoundingClientRect().top)).toBeGreaterThan(0);
    await page.fill("#wish", "7 questions about David");
    await page.locator(".wish [type=submit]").click();
    await page.waitForFunction(() => document.querySelectorAll(".picked li:not(.took-out)").length === 7);
    expect(await page.inputValue("section label input")).toBe("Youth night");
  }));

  test("when the AI doesn't answer, the page says so, keeps what they wrote, and the search still works", () => visit(async (page) => {
    await signUp(page, "Dan");
    await page.goto(`${SITE}/make`);
    await page.fill("#wish", "broken, please");
    await button(page, "Choose the questions").click();
    await page.getByText("We couldn't choose the questions just now.").waitFor();
    expect(await page.inputValue("#wish")).toBe("broken, please");
    await page.fill("section .find-box input", "Goliath");
    await page.locator(".to-pick button").first().click();
    expect(await rows(page)).toBe(1);
  }));
});

describe("random questions", () => {
  test("a few taps, without an account: how many, about whom, and the game is on; online nobody is told of a leaderboard", () => visit(async (page) => {
    await page.goto(SITE);
    await page.locator(".starters button").click();
    await button(page, "10").click();
    await page.locator(".random-set .theme", { hasText: "People" }).click();
    await page.locator(".random-set select").selectOption("people-titus");
    await page.locator(".random-set .way", { hasText: "Online" }).click();
    await page.locator("form.entry button[type=submit]").waitFor();
    expect(await page.locator(".entry .tag").innerText()).toBe("Titus: 10 random questions");
    await page.fill("#name", "Ana");
    await goIn(page);
    await page.getByText("May the others see your name?").waitFor();
    expect(await page.getByText(/on the leaderboard/).count()).toBe(0);
    await button(page, "Yes, show it").click();
    await page.locator(".invites").waitFor();
    expect(await page.evaluate(() => localStorage.getItem("bq:top"))).toBeNull(); // no answer to what they were not asked
  }));
});
