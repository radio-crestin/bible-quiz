import { expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { Person, SITE } from "./support";

const redirect = "http://127.0.0.1:9999/callback";

/** What Claude does to sign in: finds the server, registers, sends the person to agree, and trades the code. */
async function connect(person: Person): Promise<string> {
  const metadata = (await person.send("GET", "/.well-known/oauth-protected-resource/mcp")).body;
  expect(metadata.resource).toBe(`${SITE}/mcp`);
  const server = (await person.send("GET", "/.well-known/oauth-authorization-server/api/auth")).body;
  const client = await fetch(server.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
  }).then((r) => r.json() as any);
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    client_id: client.client_id, response_type: "code", redirect_uri: redirect, state: "s", resource: metadata.resource, scope: "openid offline_access",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  const asked = new URL((await person.send("GET", `${new URL(server.authorization_endpoint).pathname}?${query}`)).location!, SITE);
  expect(asked.pathname).toBe("/consent"); // never without the person's yes
  const agreed = (await person.send("POST", "/api/auth/oauth2/consent", { accept: true, oauth_query: asked.search.slice(1) })).body;
  const token = await fetch(server.token_endpoint, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(agreed.url).searchParams.get("code")!, redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier, resource: metadata.resource }),
  }).then((r) => r.json() as any);
  return token.access_token;
}

async function rpc(token: string | null, method: string, params: unknown) {
  const response = await fetch(`${SITE}/mcp`, {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await response.text();
  const data = text.match(/^data: (.*)$/m)?.[1] ?? text;
  return { status: response.status, challenge: response.headers.get("www-authenticate"), body: JSON.parse(data) };
}
const call = async (token: string, name: string, args: unknown) => {
  const { result } = (await rpc(token, "tools/call", { name, arguments: args })).body;
  return { error: Boolean(result.isError), value: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) };
};

test("Claude signs in through the browser, then makes and reads that person's quizzes only", async () => {
  const [ana, dan] = await Promise.all([Person.signedUp("mcp-ana"), Person.signedUp("mcp-dan")]);
  const refused = await rpc(null, "tools/list", {});
  expect(refused.status).toBe(401);
  expect(refused.challenge).toContain("/.well-known/oauth-protected-resource/mcp");
  expect((await rpc("not-a-token", "tools/list", {})).status).toBe(401);

  const token = await connect(ana);
  const { tools } = (await rpc(token, "tools/list", {})).body.result;
  expect(tools.map((x: any) => x.name)).toContain("create_quiz");
  const quiz = { title: { ro: "De la Claude", en: "From Claude" }, slides: [{ type: "question", text: { ro: "Primul om?", en: "The first man?" }, options: [{ text: { ro: "Adam", en: "Adam" }, correct: true }, { text: { ro: "Noe", en: "Noah" } }] }] };
  const made = await call(token, "create_quiz", { quiz });
  expect(made).toMatchObject({ error: false, value: { version: 1, problems: [], public: false } });
  expect((await ana.send("GET", `/api/quizzes/${made.value.id}`)).body.quiz.title.en).toBe("From Claude");
  expect((await dan.send("GET", `/api/quizzes/${made.value.id}`)).status).toBe(404);

  const theirs = (await dan.send("POST", "/api/quizzes", quiz)).body;
  expect(await call(token, "get_quiz", { id: theirs.id })).toEqual({ error: true, value: "missing" });
  expect((await call(token, "delete_quiz", { id: theirs.id })).error).toBe(true);
}, 30_000);
