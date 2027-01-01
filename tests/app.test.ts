import { expect, test } from "bun:test";
import { expo } from "../app/app.json";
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
