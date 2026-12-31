import { expect, test } from "bun:test";
import { APP, APP_LINKS, FROM_APP } from "../src/shared/app";
import { SETTINGS } from "../src/settings";
import site from "../src/worker/index";

/** The app in app/ and the site's part in it. No site runs here: what the pages do inside the app is in pages.test.ts. */

const read = (file: string) => Bun.file(`app/${file}`).text();
const [gradle, manifest, kotlin, xcode, plist, rights, swift] = await Promise.all(["android/build.gradle.kts", "android/src/main/AndroidManifest.xml", "android/src/main/kotlin/Quiz.kt", "ios/Quiz.xcodeproj/project.pbxproj", "ios/Info.plist", "ios/Quiz.entitlements", "ios/Quiz/Quiz.swift"].map(read)) as [string, string, string, string, string, string, string];
const one = (text: string, what: RegExp) => text.match(what)?.[1];

test("on both phones it is the same app, in the same version, and shows this site", () => {
  expect([one(gradle, /applicationId = "(.+)"/), one(xcode, /PRODUCT_BUNDLE_IDENTIFIER = (.+);/)]).toEqual([APP, APP]);
  expect(one(gradle, /versionName = "(.+)"/)).toBe(one(xcode, /MARKETING_VERSION = (.+);/)!);
  expect(one(gradle, /versionCode = (\d+)/)).toBe(one(xcode, /CURRENT_PROJECT_VERSION = (\d+);/)!);
  expect([one(gradle, /getOrElse\("(.+)"\)/), one(xcode, /SITE = "(.+)";/), `https://${one(xcode, /SITE_HOST = (.+);/)}`]).toEqual(Array(3).fill(SETTINGS.MOVED_TO));
  expect(plist).toContain("<key>Site</key><string>$(SITE)</string>");
});

test("the site knows the app by what both say after the browser's name, and nobody else by it", () => {
  for (const code of [kotlin, swift]) expect(one(code, /[" ](\w+\/)[$\\]/)).toMatch(FROM_APP);
  for (const browser of ["", "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", "Mozilla/5.0 (Linux; Android 16; wv) Chrome/145.0.0.0 Mobile Safari/537.36"]) expect(browser).not.toMatch(FROM_APP);
});

const env = (more: object) => ({ APPLE_TEAM: "", ANDROID_KEYS: "", ...more }) as unknown as Env;
const told = async (file: string, more: object) => {
  const answer = await site.fetch(new Request(`https://quiz.test/.well-known/${file}`), env(more));
  return answer.status === 200 ? { type: answer.headers.get("content-type"), says: (await answer.json()) as any } : answer.status;
};

test("which links open in the app is told to both phones alike, and only once there is an account at the store", async () => {
  expect([await told("apple-app-site-association", { ANDROID_KEYS: "AA" }), await told("assetlinks.json", { APPLE_TEAM: "TEAM" })]).toEqual([404, 404]);
  const apple = await told("apple-app-site-association", { APPLE_TEAM: "ABCDE12345" }), its = `ABCDE12345.${APP}`;
  expect(apple).toEqual({ type: "application/json", says: { applinks: { details: [{ appIDs: [its], components: APP_LINKS.map((link) => ({ "/": link })) }] }, webcredentials: { apps: [its] } } });
  for (const what of ["applinks", "webcredentials"]) expect(rights).toContain(`<string>${what}:$(SITE_HOST)</string>`);
  const android = (await told("assetlinks.json", { ANDROID_KEYS: "AA:BB, CC:DD" })) as { type: string; says: any };
  expect(android.type).toBe("application/json");
  expect(android.says.map((one: any) => one.target)).toEqual([{ namespace: "android_app", package_name: APP, sha256_cert_fingerprints: ["AA:BB", "CC:DD"] }]);
  const links = [...manifest.matchAll(/android:path(Pattern|Prefix)="(.+)"/g)].map(([, kind, path]) => (kind === "Prefix" ? `${path}*` : path!.replaceAll(".", "?")));
  expect(links).toEqual(APP_LINKS);
});

test("a game's link and a quiz's open in the app; signing in, the big screen and files stay in the browser", () => {
  const opens = (path: string) => APP_LINKS.some((link) => new RegExp(`^${link.replaceAll("?", "[^/]").replace("*", ".*")}$`).test(path));
  for (const path of ["/123456", "/en/123456", "/quiz/rc-people-david-1", "/en/quiz/rc-people-david-1"]) expect([path, opens(path)]).toEqual([path, true]);
  for (const path of ["/", "/en", "/login", "/en/login", "/consent", "/new-password", "/screen/123456", "/host/123456", "/panel", "/quizzes", "/mcp", "/api/auth/callback/google", "/api/auth/oauth2/authorize", "/assets/index.js"]) expect([path, opens(path)]).toEqual([path, false]);
});
