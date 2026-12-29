import { afterAll, beforeAll, expect, test } from "bun:test";
import { CDPServer } from "@lightpanda/browser";
import { type Browser, type Page, chromium } from "playwright-core";
import { SITE } from "./support";

// The pages themselves, in Lightpanda, a light browser without a screen. What is heard is in sound.test.ts.
process.env.LIGHTPANDA_DISABLE_TELEMETRY = "true";
let server: Awaited<ReturnType<typeof CDPServer.launch>>, browser: Browser, page: Page;
beforeAll(async () => {
  server = await CDPServer.launch({ loadResources: ["stylesheet"] });
  browser = await chromium.connectOverCDP(server.wsEndpoint);
  page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(15_000);
}, 30_000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

const button = () => page.locator(".play-top .sound > button");
const off = () => page.locator(".play-top .sound [role=switch]"), music = () => page.locator(".play-top .sound input[type=range]").first();
/** From the home page into a game of the first quiz there: the last way to play is alone, the first with friends. */
async function plays(way: "first" | "last") {
  await page.goto(SITE);
  await page.locator("button", { hasText: /\d+ (questions|de întrebări|întrebări)/ }).first().click();
  await page.locator("button.way")[way]().click();
  await page.waitForURL(/\/\d{6}$/);
}

test("alone, the sound button is there from the first question to the right answer, and what was chosen is still so when the page is opened again; with friends there is none", async () => {
  await plays("last");
  await button().waitFor();
  await page.locator("button.tile:not(:disabled)").first().waitFor();
  expect(await button().count()).toBe(1);
  await button().click();
  await music().fill("20");
  await off().click();
  await button().click();
  await page.locator("button.tile:not(:disabled)").first().click();
  await page.locator("button.go").waitFor();
  expect(await button().count()).toBe(1);

  await page.reload();
  await button().click();
  expect([await off().getAttribute("aria-checked"), await music().inputValue()]).toEqual(["false", "20"]);

  await plays("first");
  await page.locator(".play-top").waitFor();
  await page.locator("form.join").waitFor();
  expect(await page.locator(".sound").count()).toBe(0);
}, 60_000);
