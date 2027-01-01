/** The light behind the stage as a picture, for the app, whose phones have no such rays of their own: `bun scripts/make/app-rays.ts`, after `body.stage::after` in base.css has changed. */
import { chromium } from "playwright-core";

const DOTS = 900, css = await Bun.file("src/client/styles/base.css").text(), says = (name: string) => new RegExp(`body\\.stage::after[^{]*{[^}]*[; ]${name}: ([^;]+);`).exec(css)![1]!;
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch()), page = await browser.newPage({ viewport: { width: DOTS, height: DOTS } });
await page.setContent(`<style>html { background: none; } body { margin: 0; } div { width: ${DOTS}px; height: ${DOTS}px; background: ${says("background")}; mask: ${says("mask")}; border-radius: 50%; }</style><div></div>`);
await page.screenshot({ path: "app/pictures/rays.png", omitBackground: true });
await browser.close();
