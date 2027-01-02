/**
 * Pages of the app beside the same pages of the website, at the same size, a picture each in .local/beside: `bun run beside /en/play /en/quiz/rc-people-adam-1`.
 * It needs the site (`bun run dev`), and the app open on an Android emulator or an iPhone simulator: docs/app.md.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { APP, APP_SCHEME } from "../src/shared/app";

const { PORT = "8787", SITE = `http://127.0.0.1:${PORT}` } = process.env, pages = process.argv.slice(2), TO = ".local/beside";
const run = async (...all: string[]) => { const its = Bun.spawn(all, { stdout: "pipe", stderr: "ignore" }), out = Buffer.from(await new Response(its.stdout).arrayBuffer()); return (await its.exited) ? null : out; };
const said = async (...all: string[]) => String((await run(...all).catch(() => null)) ?? "");

/** Of the phones that are on, one with the app in it: another may be somebody else's. */
const having = async (names: string[], ask: (name: string) => string[]) => { for (const name of names) if (await said(...ask(name))) return name; };
/** A phone that is on: how large it is in points, what its bars take, and how it opens a page and is photographed. */
interface Phone { wide: number; high: number; dots: number; top: number; bottom: number; open(link: string): Promise<unknown>; photo(): Promise<Buffer | null> }
/** An Android screen in points, by what the phone says of it. Its bars in whole points, as Chrome takes no others: at 420 dots an inch, the 128 of a bar are 48.76. A camera may reach lower than the bar at the top. */
export function screen(size: string, density: string, bars: string): Pick<Phone, "wide" | "high" | "dots" | "top" | "bottom"> {
  const [, x, y] = /(\d+)x(\d+)\s*$/.exec(size)!.map(Number) as [number, number, number], dots = Number(/(\d+)\s*$/.exec(density)![1]) / 160;
  const top = Math.max(0, ...[...bars.matchAll(/type=(?:statusBars|displayCutout) .*?frame=\[0,0\]\[(\d+),(\d+)\]/g)].map(([, wide, high]) => (Number(wide) === x ? Number(high) : 0))), bottom = y - Number(/type=navigationBars .*?frame=\[\d+,(\d+)\]/.exec(bars)?.[1] ?? y);
  return { wide: x / dots, high: y / dots, dots, top: Math.round(top / dots), bottom: Math.round(bottom / dots) };
}
async function android(): Promise<Phone | null> {
  const name = await having([...(await said("adb", "devices")).matchAll(/^(\S+)\tdevice$/gm)].map(([, one]) => one!), (one) => ["adb", "-s", one, "shell", "pm", "path", APP]), shell = (...all: string[]) => said("adb", "-s", name!, "shell", ...all);
  if (!name) return null;
  const [size, density, bars] = await Promise.all([shell("wm", "size"), shell("wm", "density"), shell("dumpsys", "window")]);
  await run("adb", "-s", name, "reverse", `tcp:${new URL(SITE).port}`, `tcp:${new URL(SITE).port}`);
  return { ...screen(size, density, bars), open: (link) => shell("am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", link, APP), photo: () => run("adb", "-s", name, "exec-out", "screencap", "-p") };
}
async function iphone(): Promise<Phone | null> {
  const name = await having([...(await said("xcrun", "simctl", "list", "devices", "booted")).matchAll(/\(([0-9A-F-]{36})\) \(Booted\)/g)].map(([, one]) => one!), (one) => ["xcrun", "simctl", "get_app_container", one, APP]);
  if (!name) return null;
  const [dots, x, y] = (await Promise.all(["SCALE", "WIDTH", "HEIGHT"].map((one) => said("xcrun", "simctl", "getenv", name, `SIMULATOR_MAINSCREEN_${one}`)))).map(Number) as [number, number, number], file = join(TO, "iphone.png");
  // Else it asks each time whether the app may open the link.
  await run("xcrun", "simctl", "spawn", name, "defaults", "write", "com.apple.launchservices.schemeapproval", `com.apple.CoreSimulator.CoreSimulatorBridge-->${APP_SCHEME}`, "-string", APP);
  return { wide: x / dots, high: y / dots, dots, top: 62, bottom: 34, open: (link) => run("xcrun", "simctl", "openurl", name, link), photo: async () => ((await run("xcrun", "simctl", "io", name, "screenshot", file)) ? Buffer.from(await Bun.file(file).arrayBuffer()) : null) };
}

if (import.meta.main) {
  if (!pages.length) throw new Error("Which pages? bun run beside /en/play /en/quizzes");
  await mkdir(TO, { recursive: true });
  const phone = (await android()) ?? (await iphone());
  if (!phone) throw new Error("No emulator and no simulator with the app is on: docs/app.md says how to open the app on one");
  const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch()), { wide, high, dots, top, bottom } = phone;
  const site = await browser.newPage({ viewport: { width: Math.round(wide), height: Math.round(high) }, deviceScaleFactor: dots, isMobile: true, hasTouch: true }), both = await browser.newPage({ viewport: { width: 2 * Math.round(wide) + 20, height: Math.round(high) }, deviceScaleFactor: 2 });
  await (await site.context().newCDPSession(site)).send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top, bottom, left: 0, right: 0 } } as never);
  for (const page of pages) {
    await Promise.all([phone.open(`${APP_SCHEME}:/${page}`), site.goto(SITE + page, { waitUntil: "networkidle" })]);
    await Bun.sleep(1500); // what comes in with a movement stands
    const [its, web] = await Promise.all([phone.photo(), site.screenshot()]), name = join(TO, `${page.replace(/^\/+|\/+$/g, "").replaceAll("/", "-") || "home"}.png`);
    if (!its) throw new Error("The phone gave no picture");
    await both.setContent(`<style>body { display: flex; gap: 20px; margin: 0; background: #fff; } img { width: ${Math.round(wide)}px; height: ${Math.round(high)}px; }</style>${[its, web].map((one) => `<img src="data:image/png;base64,${one.toString("base64")}">`).join("")}`);
    await both.screenshot({ path: name });
    console.log(`${name}: the app on the left, the website on the right`);
  }
  await browser.close();
}
