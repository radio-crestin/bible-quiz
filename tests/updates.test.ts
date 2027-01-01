import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeNow } from "../app/native";
import kept from "../app/native.json";
import { ready } from "../app/update";
import { files } from "../src/host/serve";
import { updateFor } from "../src/worker/updates";

/** A release of the site reaches the app without the stores: app/update.ts writes down what there is, src/worker/updates.ts gives it out. No site runs here. */
const at = await mkdtemp(join(tmpdir(), "app-"));
afterAll(() => rm(at, { recursive: true }));
/** What `expo export` leaves behind, with this in it. */
async function exported(code: string): Promise<string> {
  const from = join(at, `export-${code}`), files = { "_expo/index.hbc": code, "assets/1": "a sound" };
  for (const [path, words] of Object.entries(files)) await Bun.write(join(from, path), words);
  await Bun.write(join(from, "metadata.json"), JSON.stringify({ version: 0, bundler: "metro", fileMetadata: Object.fromEntries(["ios", "android"].map((platform) => [platform, { bundle: "_expo/index.hbc", assets: [{ path: "assets/1", ext: "mp3" }] }])) }));
  return from;
}
const pages = join(at, "pages"), built = async (path: string) => { const file = Bun.file(join(pages, path)); return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 }); };
const asks = (more: Record<string, string> = {}) => updateFor(new Request("https://quiz.test/api/app/updates", { headers: { "expo-platform": "android", "expo-runtime-version": "1", ...more } }), built, "https://quiz.test");

test("the app is told of a new version once, and then no more", async () => {
  expect((await asks()).status).toBe(204); // a site that was built without the app
  await ready(await exported("one"), pages, "1", new Date("2027-01-02"));
  const first = await asks(), says = await first.json();
  expect([first.status, first.headers.get("content-type"), first.headers.get("expo-protocol-version")]).toEqual([200, "application/expo+json", "1"]);
  expect(says).toMatchObject({ runtimeVersion: "1", createdAt: "2027-01-02T00:00:00.000Z", assets: [{ fileExtension: ".mp3", contentType: "audio/mpeg" }] });
  expect(says.id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-8[\da-f]{3}-[\da-f]{12}$/);
  expect((await asks({ "expo-current-update-id": says.id })).status).toBe(204);
  for (const { url } of [says.launchAsset, ...says.assets]) {
    expect(url).toStartWith("https://quiz.test/assets/app-");
    expect((await built(new URL(url).pathname)).status).toBe(200);
  }
});

test("the same screens built again are no new version, and other ones are", async () => {
  const id = async () => (await (await asks()).json()).id, was = await id();
  await ready(await exported("one"), pages, "1");
  expect(await id()).toBe(was);
  await ready(await exported("two"), pages, "1");
  expect(await id()).not.toBe(was);
});

test("an app that lacks what the new version needs of the phone goes on with its own", async () => {
  await ready(await exported("three"), pages, "2");
  expect((await asks()).status).toBe(204);
  expect((await asks({ "expo-runtime-version": "2" })).status).toBe(200);
  expect((await asks({ "expo-platform": "toaster" })).status).toBe(404);
});

test("the code goes packed, and is what the phone is told it is", async () => {
  await ready(await exported("packed"), pages, "1");
  const { launchAsset } = await (await asks()).json(), packed = await (await built(new URL(launchAsset.url).pathname)).arrayBuffer();
  expect(createHash("sha256").update(Bun.gunzipSync(packed)).digest("base64url")).toBe(launchAsset.hash);
  await Bun.write(join(pages, "_headers"), Bun.file("public/_headers"));
  const { headers } = await (await files(pages)).fetch(launchAsset.url);
  expect(["content-type", "content-encoding"].map((name) => headers.get(name))).toEqual(["application/javascript", "gzip"]);
});

test("what is in the phone itself is what this version of the app says", async () => {
  // Fails? The app's packages, its own modules or app.json have changed: what the site now sends may need them. See app/native.ts.
  expect(await nativeNow()).toEqual(kept);
});
