/**
 * The site with Google sign-in turned on, and nobody at Google: this plays its part, for tests/google.test.ts.
 * The "code" that comes back from Google is here the person themselves, as Google would describe them.
 * Run by Node: Wrangler's harness cannot reach its Worker from Bun. Prints the site's address, and stops with its input.
 * Asked for with the folder of the built pages: the one of this run, which is not always the dist/ of wrangler.jsonc.
 */
import { createTestHarness, experimental_readRawConfig } from "wrangler";

const real = globalThis.fetch;
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const google = async (input: ConstructorParameters<typeof Request>[0], init?: RequestInit) => {
  const request = new Request(input, init);
  if (!request.url.startsWith("https://oauth2.googleapis.com/token")) return real(request);
  const asked = new URLSearchParams(await request.text());
  const right = asked.get("client_secret") === "test-secret" || request.headers.get("authorization") === `Basic ${btoa("test-id:test-secret")}`;
  if (!right || !asked.get("code_verifier")) return Response.json({ error: "invalid_client" }, { status: 401 });
  const person = JSON.parse(asked.get("code")!);
  const id_token = [part({ alg: "none" }), part({ iss: "https://accounts.google.com", aud: "test-id", ...person }), ""].join(".");
  return Response.json({ access_token: "from-google", refresh_token: "from-google", id_token, token_type: "Bearer", expires_in: 3600, scope: "openid email" });
};
globalThis.fetch = google as typeof fetch;

const { rawConfig } = experimental_readRawConfig({ config: "wrangler.jsonc" });
const site = createTestHarness({
  workers: [{ config: { ...rawConfig, assets: { ...rawConfig.assets, directory: process.argv[2]! } }, secrets: { BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret" } }],
});
const { url } = await site.listen();
await site.getWorker().applyD1Migrations("DB");
console.log(`READY ${url.origin}`);
process.stdin.resume().on("end", () => void site.close().finally(() => process.exit(0)));
