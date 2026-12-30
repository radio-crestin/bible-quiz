/**
 * Nobody at Google: this plays its part, for tests/google.test.ts, in a site started with it (bun --preload).
 * The "code" that comes back from Google is here the person themselves, as Google would describe them.
 */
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
globalThis.fetch = Object.assign(google, real);
export {};
