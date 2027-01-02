/**
 * Nobody at Google or Apple: this plays their part, for tests/google.test.ts and tests/apple.test.ts, in a site started with it (bun --preload).
 * The "code" that comes back from them is here the person themselves, as Google or Apple would describe them.
 */
import { createPublicKey, verify } from "node:crypto";

const real = globalThis.fetch;
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url"), read = (words: string) => JSON.parse(Buffer.from(words, "base64url").toString());
const signedBy = (person: object) => [part({ alg: "none" }), part(person), ""].join(".");

/** As Apple looks at the word that a site signs with its key: https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret */
function known(asked: URLSearchParams): boolean {
  const [head = "", claims = "", signature = ""] = (asked.get("client_secret") ?? "").split("."), now = Date.now() / 1000;
  if (!signature || !verify("sha256", Buffer.from(`${head}.${claims}`), { key: createPublicKey(process.env.APPLE_PRIVATE_KEY!.replaceAll("\\n", "\n")), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))) return false;
  const { alg, kid } = read(head), { iss, sub, aud, iat, exp } = read(claims);
  return asked.get("client_id") === "test.web" && alg === "ES256" && kid === "TESTKEY123" && iss === "TESTTEAM12" && sub === "test.web" && aud === "https://appleid.apple.com" && iat <= now + 1 && exp > now && exp < now + 15_777_000;
}

const pretend = async (input: ConstructorParameters<typeof Request>[0], init?: RequestInit) => {
  const request = new Request(input, init);
  const { origin, pathname } = new URL(request.url);
  if (origin === "https://appleid.apple.com") {
    const asked = new URLSearchParams(await request.text());
    if (!known(asked)) return Response.json({ error: "invalid_client" }, { status: 400 });
    if (pathname === "/auth/revoke") return real(process.env.APPLE_HEARS!, { method: "POST", body: asked.get("token") });
    const person = JSON.parse(asked.get("code")!);
    return Response.json({ access_token: "from-apple", refresh_token: `lasting-${person.sub}`, id_token: signedBy({ iss: origin, aud: "test.web", ...person }), token_type: "Bearer", expires_in: 3600 });
  }
  if (!request.url.startsWith("https://oauth2.googleapis.com/token")) return real(request);
  const asked = new URLSearchParams(await request.text());
  const right = asked.get("client_secret") === "test-secret" || request.headers.get("authorization") === `Basic ${btoa("test-id:test-secret")}`;
  if (!right || !asked.get("code_verifier")) return Response.json({ error: "invalid_client" }, { status: 401 });
  return Response.json({ access_token: "from-google", refresh_token: "from-google", id_token: signedBy({ iss: "https://accounts.google.com", aud: "test-id", ...JSON.parse(asked.get("code")!) }), token_type: "Bearer", expires_in: 3600, scope: "openid email" });
};
globalThis.fetch = Object.assign(pretend, real);
