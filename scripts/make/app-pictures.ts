/**
 * Two pictures of the app, in app/pictures, from what the website draws: `bun scripts/make/app-pictures.ts`, after `body.stage::after` in base.css or the logo has changed.
 * The light behind the stage, as phones have no such rays of their own; and the book of the logo in white alone, as Android wants the sign of a notification.
 */
import { chromium } from "playwright-core";

const DOTS = 900, css = await Bun.file("src/client/styles/base.css").text(), says = (name: string) => new RegExp(`body\\.stage::after[^{]*{[^}]*[; ]${name}: ([^;]+);`).exec(css)![1]!;
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch()), page = await browser.newPage({ viewport: { width: DOTS, height: DOTS } });
await page.setContent(`<style>html { background: none; } body { margin: 0; } div { width: ${DOTS}px; height: ${DOTS}px; background: ${says("background")}; mask: ${says("mask")}; border-radius: 50%; }</style><div></div>`);
await page.screenshot({ path: "app/pictures/rays.png", omitBackground: true });
const [left, right] = [...(await Bun.file("public/logo.svg").text()).matchAll(/<path fill="#(?:fff|d6e3fe)" d="([^"]+)"/g)].map(([, line]) => line);
await page.setViewportSize({ width: 96, height: 96 });
await page.setContent(`<style>html { background: none; } body { margin: 0; }</style><svg width="96" height="96" viewBox="56 64 400 400" fill="#fff"><path d="${left}" transform="translate(-10 0)"/><path d="${right}" transform="translate(10 0)"/></svg>`);
await page.screenshot({ path: "app/pictures/note.png", omitBackground: true });
await browser.close();
