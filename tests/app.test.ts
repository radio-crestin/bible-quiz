import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { expo } from "../app/app.json";
import { screen } from "../scripts/beside";
import { SETTINGS } from "../src/settings";
import { APP, APP_LINKS, APP_SCHEME, FROM_APP } from "../src/shared/app";
import site from "../src/worker/index";

/** The app in app/ and the site's part in it. No site runs here. How the app draws the site's screens is in app-look.test.ts, how it gets new ones in updates.test.ts, and how it signs in with Google in google.test.ts. */

const home = SETTINGS.MOVED_TO, read = (file: string) => Bun.file(`app/${file}`).text();

test("on both phones it is the same app, and belongs to this site", async () => {
  expect([expo.ios.bundleIdentifier, expo.android.package, expo.scheme]).toEqual([APP, APP, APP_SCHEME]);
  expect(await read("site.ts")).toContain(`"${home}"`);
  expect(expo.updates.url).toBe(`${home}/-/app/updates`);
});

test("the site's pages know that they are in the app by what it says after the browser's name, and no browser says that", async () => {
  expect(await read("browser.ts")).toMatch(FROM_APP);
  for (const browser of ["", "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", "Mozilla/5.0 (Linux; Android 16) Chrome/145.0.0.0 Mobile Safari/537.36"]) expect(browser).not.toMatch(FROM_APP);
});

const env = (more: object) => ({ APPLE_TEAM: "", ANDROID_KEYS: "", ...more }) as unknown as Env;
const told = async (file: string, more: object) => {
  const answer = await site.fetch(new Request(`https://quiz.test/.well-known/${file}`), env(more));
  return answer.status === 200 ? { type: answer.headers.get("content-type"), says: (await answer.json()) as any } : answer.status;
};

test("which links open in the app is told to both phones alike, and only once there is an account at the store", async () => {
  expect([await told("apple-app-site-association", { ANDROID_KEYS: "AA" }), await told("assetlinks.json", { APPLE_TEAM: "TEAM" })]).toEqual([404, 404]);
  const apple = await told("apple-app-site-association", { APPLE_TEAM: "ABCDE12345" }), its = `ABCDE12345.${APP}`, { host } = new URL(home);
  expect(apple).toEqual({ type: "application/json", says: { applinks: { details: [{ appIDs: [its], components: APP_LINKS.map((link) => ({ "/": link })) }] }, webcredentials: { apps: [its] } } });
  expect(expo.ios.associatedDomains).toEqual([`applinks:${host}`, `webcredentials:${host}`]);
  const android = (await told("assetlinks.json", { ANDROID_KEYS: "AA:BB, CC:DD" })) as { type: string; says: any };
  expect(android.type).toBe("application/json");
  expect(android.says.map((one: any) => one.target)).toEqual([{ namespace: "android_app", package_name: APP, sha256_cert_fingerprints: ["AA:BB", "CC:DD"] }]);
  const links = expo.android.intentFilters[0]!.data as { scheme: string; host: string; pathPattern?: string; pathPrefix?: string }[];
  expect(links.map((link) => link.pathPattern?.replaceAll(".", "?") ?? `${link.pathPrefix}*`)).toEqual(APP_LINKS);
  for (const link of links) expect([link.scheme, link.host]).toEqual(["https", host]);
});

test("a game's link and a quiz's open in the app; signing in, the big screen and files stay in the browser", () => {
  const opens = (path: string) => APP_LINKS.some((link) => new RegExp(`^${link.replaceAll("?", "[^/]").replace("*", ".*")}$`).test(path));
  for (const path of ["/123456", "/en/123456", "/quiz/rc-people-david-1", "/en/quiz/rc-people-david-1"]) expect([path, opens(path)]).toEqual([path, true]);
  for (const path of ["/", "/en", "/login", "/en/login", "/consent", "/new-password", "/screen/123456", "/host/123456", "/panel", "/quizzes", "/mcp", "/api/auth/callback/google", "/api/auth/oauth2/authorize", "/assets/index.js"]) expect([path, opens(path)]).toEqual([path, false]);
});

/** The code of the screens as the app has it: each file that src/client/app.tsx leads to, and "x.native.ts" in the place of "x.ts". */
async function inApp(from = "src/client/app.tsx", all = new Map<string, string>()): Promise<Map<string, string>> {
  const beside = [".native.ts", ".native.tsx", "", ".ts", ".tsx"], at = (path: string) => beside.map((end) => path + end).find((one) => existsSync(one) && /\.tsx?$/.test(one));
  if (all.has(from)) return all;
  const code = await Bun.file(from).text();
  all.set(from, code);
  for (const [, to] of code.matchAll(/^(?:import|export)\b(?! type\b)[^"\n]*"(\.[^"]+)"/gm)) { const file = at(join(dirname(from), to!)); if (file && !file.startsWith("app/")) await inApp(file, all); }
  return all;
}
test("the screens ask for nothing that only a browser has", async () => {
  const files = await inApp(), given = (await Promise.all(["browser", "sound"].map((one) => Bun.file(`app/${one}.ts`).text()))).join("\n");
  expect(files.size).toBeGreaterThan(60);
  expect([...files].filter(([, code]) => code.includes("import.meta")).map(([name]) => name)).toEqual([]); // only Vite knows it: such a list of files has a file of its own, with one beside it for the app ("lands.ts", "lands.native.ts")
  const code = [...files.values()].join("\n"), named = (from: string, ask: RegExp) => new Set([...from.matchAll(ask)].map(([, name]) => name!));
  // What the language itself has, what React Native and Expo have, what app/browser.ts gives, and our own. Files of one's own are read only on the website.
  const known = new Set([...(runInNewContext("Object.getOwnPropertyNames(globalThis)") as string[]), ..."AbortController Blob Event File FormData Headers ReadableStream Request TextDecoder TextDecoderStream TextEncoder URL URLSearchParams WebSocket XMLHttpRequest DecompressionStream".split(" "), ...named(given, /\bworld\.(\w+) (?:\?\?)?=/g), ...named(given, /"(\w+Observer)"/g), ...named(given, /^ {2}(\w+): class\b/gm), ...named(given, /^ {2}(Audio)\b/gm), ...named(code, /\bclass (\w+)/g)]);
  const asked = [...named(code.replace(/"(\w+)" in globalThis \? new \1/g, ""), /\bnew ([A-Z]\w+)\b/g)].filter((name) => !known.has(name));
  expect(asked).toEqual([]); // give it in app/browser.ts, or do it another way in a file "x.native.ts"
  const spoken = new Set(["Collator", "DateTimeFormat", "NumberFormat", ...named(given, /^ {2}(\w+): class\b/gm)]); // what the phone's engine has of Intl
  expect([...named(code, /\bIntl\.(\w+)/g)].filter((name) => !spoken.has(name))).toEqual([]);
});

test("a new page is in the app too, unless it belongs to those that only the website has", async () => {
  const desk = (await Bun.file("src/client/main.tsx").text()).split("const DESK: Pages = [")[1]!.split("\n];")[0]!;
  expect([...desk.matchAll(/\[\/\^\\\/([\w-]+|\()/g)].map(([, name]) => name)).toEqual(["screen", "new-password", "(", "consent", "admin", "panel"]); // the big screen, a link from an email, papers, and where quizzes are made
});

test("a sentence with a robot's sign in it gives its words to the element around it, without which the app can't draw them, and no line breaks between the sign and the name", () => {
  // In a program of its own: the pages' code asks for a browser as soon as it is read.
  const code = `
    const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : k === "dataset" ? undefined : any), apply: () => any, construct: () => any, set: () => true }), kept = { getItem: () => null, setItem() {} };
    Object.assign(globalThis, { document: any, localStorage: kept, sessionStorage: kept, location: new URL("http://x/"), history: any, matchMedia: () => any, addEventListener() {}, window: globalThis });
    Object.defineProperty(globalThis, "navigator", { value: { languages: [], userAgent: "" } });
    const { signs } = await import("./src/client/ui"), { signed } = await import("./src/shared/names");
    console.log(JSON.stringify(["Nobody was right", signed("Ana") + " won Cluj from " + signed("Dan") + "!"].map((text) => signs(text).filter(Boolean).map((one) => (typeof one === "string" ? one : one.props?.class + one.props?.children[1])))));`;
  const { stdout, stderr } = Bun.spawnSync([process.execPath, "-e", code], { cwd: join(import.meta.dir, "..") });
  expect([String(stdout).trim(), String(stderr)]).toEqual([JSON.stringify([["Nobody was right"], ["signed\u2060Ana", " won Cluj from ", "signed\u2060Dan", "!"]]), ""]);
});

test("a picture of a page beside the website's can be made on any Android phone: the browser takes only whole points for its bars", () => {
  const bars = (top: number, bottom: number, high: number) => `type=statusBars mType=1 mFrame=[0,0] frame=[0,0][1080,${top}] visible=true\n type=navigationBars frame=[0,${high - bottom}][1080,${high}] visible=true`;
  expect(screen("Physical size: 1080x2400\n", "Physical density: 420\n", bars(128, 63, 2400))).toEqual({ wide: 1080 / 2.625, high: 2400 / 2.625, dots: 2.625, top: 49, bottom: 24 });
  for (const density of [240, 280, 320, 360, 400, 420, 440, 480, 560, 640]) {
    const its = screen("Physical size: 1440x3120\nOverride size: 1080x2340\n", `Physical density: 560\nOverride density: ${density}\n`, bars(101, 47, 2340)), exact = [101, 47].map((one) => (one * 160) / density);
    expect([its.top, its.bottom].map((one, n) => Number.isInteger(one) && Math.abs(one - exact[n]!) <= 0.5)).toEqual([true, true]);
  }
  const top = (said: string) => screen("Physical size: 1080x2400\n", "Physical density: 420\n", said).top, camera = (frame: string) => `\n type=displayCutout frame=${frame} visible=true`;
  expect([top(""), top(bars(136, 63, 2400) + camera("[0,0][1080,171]")), top(bars(136, 63, 2400) + camera("[0,0][53,2400]") + camera("[1027,0][1080,2400]"))]).toEqual([0, 65, 52]); // a camera lower than the bar; the sides of a bent screen
});
