/**
 * Two pictures of the app, in app/pictures, from what the website draws: `bun scripts/make/app-pictures.ts`, after `body.stage::after` in base.css or the logo has changed.
 * The light behind the stage, as phones have no such rays of their own; and the book of the logo in white alone, as Android wants the sign of a notification.
 */
import { chromium } from "playwright-core";

// The whole of them, of which a screen shows the part over its lower edge: there their middle is at "50% 104%", and here in the middle. 260 hundredths of the screen are in it (`rays` in app/look.ts).
const DOTS = 900, FINER = 4, css = await Bun.file("src/client/styles/base.css").text(), says = (name: string) => new RegExp(`body\\.stage::after[^{]*{[^}]*[; ]${name}: ([^;]+);`).exec(css)![1]!.replace("50% 104%", "50% 50%").replaceAll("var(--reach)", `${DOTS / 260}px`);
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch()), page = await browser.newPage({ viewport: { width: DOTS, height: DOTS } });
// A browser draws the edge of a ray dot by dot, which shows as steps once the picture is made larger: so it is drawn finer first, and then made smaller.
const fine = await browser.newPage({ viewport: { width: DOTS, height: DOTS }, deviceScaleFactor: FINER });
await fine.setContent(`<style>html { background: none; } body { margin: 0; } div { width: ${DOTS}px; height: ${DOTS}px; background: ${says("background")}; mask: ${says("mask")}; border-radius: 50%; }</style><div></div>`);
const large = (await fine.screenshot({ omitBackground: true })).toString("base64");
await page.setContent(`<style>html { background: none; } body { margin: 0; } img { display: block; width: ${DOTS}px; }</style><img src="data:image/png;base64,${large}">`);
await page.locator("img").evaluate((img: HTMLImageElement) => img.decode());
await page.screenshot({ path: "app/pictures/rays.png", omitBackground: true });
const [left, right] = [...(await Bun.file("public/logo.svg").text()).matchAll(/<path fill="#(?:fff|d6e3fe)" d="([^"]+)"/g)].map(([, line]) => line);
await page.setViewportSize({ width: 96, height: 96 });
await page.setContent(`<style>html { background: none; } body { margin: 0; }</style><svg width="96" height="96" viewBox="56 64 400 400" fill="#fff"><path d="${left}" transform="translate(-10 0)"/><path d="${right}" transform="translate(10 0)"/></svg>`);
await page.screenshot({ path: "app/pictures/note.png", omitBackground: true });
await browser.close();
