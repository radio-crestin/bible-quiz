import { expect, setDefaultTimeout, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { came, keyIn, OLD_SITE, Person, SITE, stepsSince } from "./support";

setDefaultTimeout(60_000); // one of these is 33 requests in turn, three slow password hashes and an email sent a second later: about 4 of the usual 5 seconds even when all is well

const ASSISTANTS = [
  { name: "Claude", redirect: "http://127.0.0.1:9999/callback", site: SITE, where: "here", saysWhere: true },
  // ChatGPT doesn't say which address it asks access for, though the rules ask for it. Seen on the live site, 2026-12-28.
  { name: "ChatGPT", redirect: "https://chatgpt.com/connector/oauth/lGku5VxsHryh", site: SITE, where: "here", saysWhere: false },
  { name: "Claude", redirect: "http://127.0.0.1:9999/callback", site: OLD_SITE, where: "at the site's old address", saysWhere: true },
  { name: "ChatGPT", redirect: "https://chatgpt.com/connector_platform_oauth_redirect", site: OLD_SITE, where: "at the site's old address", saysWhere: false },
] as const;

const form = (url: string, fields: Record<string, string>, headers: Record<string, string>) => fetch(url, { method: "POST", headers, body: new URLSearchParams(fields) }).then((r) => r.json() as any);

/** What an assistant does to sign in: finds the server, registers, sends the person to agree, and trades the code. */
async function connect(person: Person, { name, redirect, site, saysWhere }: (typeof ASSISTANTS)[number]): Promise<string> {
  const metadata = (await person.send("GET", "/.well-known/oauth-protected-resource/mcp")).body;
  expect(metadata.resource).toBe(`${site}/mcp`);
  const server = (await person.send("GET", "/.well-known/oauth-authorization-server/api/auth")).body;
  expect(server.scopes_supported).toEqual(["offline_access"]); // nothing about who the person is
  const from = { "cf-connecting-ip": person.address }; // of its own, as the site takes only so many a minute from one
  const registered = await fetch(server.registration_endpoint, {
    method: "POST",
    headers: { ...from, "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
  });
  expect(registered.ok).toBe(true);
  const client = (await registered.json()) as any;
  const verifier = randomBytes(32).toString("base64url");
  const resource: Record<string, string> = saysWhere ? { resource: metadata.resource } : {};
  const ask = async (scope: string) => new URL((await person.send("GET", `${new URL(server.authorization_endpoint).pathname}?${new URLSearchParams({
    client_id: client.client_id, response_type: "code", redirect_uri: redirect, state: "s", ...resource, scope,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })}`)).location!, site);
  expect((await ask("openid email offline_access")).searchParams.get("error")).toBe("invalid_scope");
  const asked = await ask("offline_access");
  expect(asked.pathname).toBe("/consent"); // never without the person's yes
  for (const page of [asked.href, asked.href.replace("/consent", "/login")]) expect((await fetch(page, { redirect: "manual" })).status).toBe(200); // the pages that ask are where the request is
  const agreed = new URL((await person.send("POST", "/api/auth/oauth2/consent", { accept: true, oauth_query: asked.search.slice(1) })).body.url);
  expect(agreed.href).toStartWith(`${redirect}?`);
  if (server.authorization_response_iss_parameter_supported) expect(agreed.searchParams.get("iss")).toBe(server.issuer);
  const shared = { client_id: client.client_id, ...resource };
  const first = await form(server.token_endpoint, { ...shared, grant_type: "authorization_code", code: agreed.searchParams.get("code")!, redirect_uri: redirect, code_verifier: verifier }, from);
  const next = await form(server.token_endpoint, { ...shared, grant_type: "refresh_token", refresh_token: first.refresh_token }, from); // so that it stays connected
  for (const { access_token } of [first, next]) {
    expect((await rpc(site, access_token, "tools/list", {})).status).toBe(200); // the first key as well as each renewed one
    expect((await fetch(`${site}/api/auth/oauth2/userinfo`, { headers: { authorization: `Bearer ${access_token}` } })).status).toBe(404);
  }
  return next.access_token;
}

async function rpc(site: string, token: string | null, method: string, params: unknown) {
  const response = await fetch(`${site}/mcp`, {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "user-agent": "ChatGPT-User/1.0; +https://openai.com/bot", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await response.text();
  const data = text.match(/^data: (.*)$/m)?.[1] ?? text;
  return { status: response.status, challenge: response.headers.get("www-authenticate"), body: JSON.parse(data) };
}
const callAt = (site: string) => async (token: string, name: string, args: unknown) => {
  const { result } = (await rpc(site, token, "tools/call", { name, arguments: args })).body;
  return { error: Boolean(result.isError), value: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) };
};

test.each(ASSISTANTS)("$name signs in $where, through the browser, then makes and reads that person's quizzes only", async (assistant) => {
  const { site } = assistant, call = callAt(site);
  const [ana, dan] = await Promise.all(["ana", "dan"].map((who) => Person.signedUp(`mcp-${who}`, undefined, site))) as [Person, Person];
  const refused = await rpc(site, null, "tools/list", {});
  expect(refused.status).toBe(401);
  expect(refused.challenge).toContain("/.well-known/oauth-protected-resource/mcp");
  expect((await rpc(site, "not-a-token", "tools/list", {})).status).toBe(401);

  const token = await connect(ana, assistant);
  const { tools } = (await rpc(site, token, "tools/list", {})).body.result;
  expect(tools.map((x: any) => x.name)).toContain("create_quiz");
  // What the directories ask of each tool: a title, and in so many words whether it changes or destroys anything.
  for (const tool of tools) expect(tool).toMatchObject({ title: expect.stringMatching(/\S/), description: expect.stringMatching(/\S/), annotations: { readOnlyHint: /^(list|get|search)_/.test(tool.name), destructiveHint: /^(update|delete)_/.test(tool.name), openWorldHint: false } });
  const quiz = { title: { ro: "De la Claude", en: "From Claude" }, slides: [{ type: "question", text: { ro: "Primul om?", en: "The first man?" }, explanation: { ro: "Dumnezeu l-a făcut din țărână.", en: "God made him from dust." }, options: [{ text: { ro: "Adam", en: "Adam" }, correct: true }, { text: { ro: "Noe", en: "Noah" } }] }] };
  const began = new Date().toISOString();
  const made = await call(token, "create_quiz", { quiz });
  if (site === SITE) expect((await stepsSince(began, (s) => s.event === "quiz made")).map((s) => s.event)).toContain("quiz made"); // no page tells of it, so the site does
  expect(made).toMatchObject({ error: false, value: { version: 1, problems: [], public: false } });
  expect(made.value.url).toBe(`${SITE}/panel/${made.value.id}`); // a link that someone keeps is always the new address
  expect((await ana.send("GET", `/api/quizzes/${made.value.id}`)).body.quiz.title.en).toBe("From Claude");
  expect((await dan.send("GET", `/api/quizzes/${made.value.id}`)).status).toBe(404);
  const listed = async (person: Person) => (await person.send("GET", "/api/quizzes?mine")).body.some((q: any) => q.id === made.value.id);
  expect([await listed(ana), await listed(dan)]).toEqual([true, false]); // under My quizzes, its maker's alone

  const theirs = (await dan.send("POST", "/api/quizzes", quiz)).body;
  expect(await call(token, "get_quiz", { id: theirs.id })).toEqual({ error: true, value: expect.stringContaining("list_quizzes gives the ids") });
  expect((await call(token, "delete_quiz", { id: theirs.id })).error).toBe(true);
  const { id } = made.value;
  expect((await call(token, "update_quiz", { id, version: 1, quiz })).value.version).toBe(2);
  expect(await call(token, "update_quiz", { id, version: 1, quiz })).toEqual({ error: true, value: expect.stringContaining("Read it again with get_quiz") });
  expect(await call(token, "add_slides", { id, version: 2, slides: [{ type: "question", text: "?", options: [], points: 9999 }] })).toEqual({ error: true, value: expect.stringContaining("points") });
  // Questions whose answer players write: only the right ones are given, and what can't be an answer is named.
  const typed = (kind: string, ...right: string[]) => ({ type: "question", typed: kind, text: { ro: "Cât?", en: "How many?" }, options: right.map((text) => ({ text })) });
  const wrote = await call(token, "create_quiz", { quiz: { title: "Scris", slides: [typed("number", "40"), typed("text", "Sinai", "Horeb"), typed("number", "forty")] } });
  expect(wrote).toMatchObject({ error: false, value: { slides: 3, problems: [{ slide: 3, problem: "answer" }] } });
  expect((await call(token, "get_quiz", { id: wrote.value.id })).value.quiz.slides[1]).toMatchObject({ typed: "text", options: [{ correct: true }, { correct: true }] });
  // From questions that are there, and one of the assistant's own, to a game.
  const found = await call(token, "search_questions", { tags: ["Goliath"], bible: "1 Samuel 17", count: 2 });
  expect([found.value.next, found.value.questions.length, found.value.questions.every((q: any) => q.id && q.options.some((o: any) => o.correct))]).toEqual([2, 2, true]);
  // The quickest way: what comes closest to a subject in one call, short, and a quiz of it in a second one.
  const near = await call(token, "search_questions", { closest: { passages: ["1 Samuel 17:4-10"], tags: ["Goliath"], words: ["uriaș"] }, count: 6 });
  expect([near.error, near.value.questions.length, near.value.sources.length > 0]).toEqual([false, 6, true]);
  for (const q of near.value.questions) expect(q).toEqual({ id: expect.any(String), question: expect.stringMatching(/\S/), right: expect.stringMatching(/\S/), verse: expect.stringContaining("1 Samuel 17") });
  const ofThem = await call(token, "create_quiz", { title: { ro: "Goliat", en: "Goliath" }, questions: near.value.questions.map((q: any) => q.id) });
  expect(ofThem.value).toMatchObject({ slides: 6, problems: [], public: false });
  expect((await ana.send("GET", `/api/quizzes/${ofThem.value.id}`)).body.quiz.slides.map((s: any) => s.id)).toEqual(near.value.questions.map((q: any) => q.id));
  // A tag or a word with nothing in it finds nothing, and takes nothing from what stands beside it.
  for (const tag of ["", ",", "!!!", ", David"]) expect([tag, await call(token, "search_questions", { closest: { tags: [tag], words: [tag] } })]).toEqual([tag, { error: false, value: expect.objectContaining({ questions: tag === ", David" ? expect.any(Array) : [] }) }]);
  expect((await call(token, "search_questions", { closest: { tags: ["", "Goliath"] }, count: 3 })).value.questions.length).toBe(3);
  expect(await call(token, "search_questions", { closest: { passages: ["Narnia 3"] } })).toEqual({ error: true, value: expect.stringContaining("not one place in the Bible") });
  expect(await call(token, "create_quiz", { title: { ro: "Goliat", en: "Goliath" } })).toEqual({ error: true, value: expect.stringContaining("either quiz, or title and questions") });
  expect((await call(token, "list_question_tags", {})).value.people).toContainEqual({ ro: "Goliat", en: "Goliath" });
  expect(await call(token, "search_questions", { bible: "Narnia" })).toEqual({ error: true, value: expect.stringContaining("not one book") });
  const mixed = await call(token, "create_quiz", { quiz: { ...quiz, slides: [...found.value.questions.map((q: any) => ({ type: "public", id: q.id })), ...quiz.slides] } });
  expect(mixed.value).toMatchObject({ slides: 3, problems: [] });
  const saved = (await ana.send("GET", `/api/quizzes/${mixed.value.id}`)).body.quiz.slides;
  expect(saved.map((s: any) => s.text)).toEqual([...found.value.questions, ...quiz.slides].map((q: any) => q.text));
  expect(saved.map((s: any) => s.source?.name)).toEqual([...found.value.questions.map((q: any) => q.source), undefined]);
  expect((await ana.send("POST", "/api/games", { quizId: mixed.value.id })).status).toBe(201);
  // Nothing about the person comes with their quizzes.
  const read = await call(token, "get_quiz", { id });
  expect(read.value.quiz.slides[0].explanation).toEqual(quiz.slides[0]!.explanation); // made, changed and read again
  const all = JSON.stringify([await call(token, "list_quizzes", { which: "mine" }), read]);
  expect(all).toContain("From Claude");
  expect(all).not.toMatch(/@example\.com|owner|email/i);
}, 30_000);

test("many people's assistants renew their keys from one address, as ChatGPT's do, and none is sent away for it", async () => {
  const from = { "cf-connecting-ip": new Person().address };
  const answers = await Promise.all(Array.from({ length: 40 }, () => form(`${SITE}/api/auth/oauth2/token`, { client_id: "nobody", grant_type: "refresh_token", refresh_token: "none" }, from)));
  expect(new Set(answers.map((a) => a.error))).toEqual(new Set(["invalid_client"])); // each is looked at, not "too many requests"
});

test.each(ASSISTANTS)("after a forgotten password, $name connected $where gets in no more, until the person connects it again", async (assistant) => {
  const email = `mcp-uitat-${crypto.randomUUID()}@example.com`;
  const person = await Person.signedUp("uitat", email, assistant.site);
  const token = await connect(person, assistant);
  expect((await new Person().send("POST", "/api/forgot", { email, lang: "ro" })).status).toBe(204);
  const [mail] = await came(email, 1);
  expect((await new Person().send("POST", "/api/auth/reset-password", { token: keyIn(mail!), newPassword: "alta-parola-buna" })).status).toBe(200);

  const refused = await rpc(assistant.site, token, "tools/list", {}); // its key alone would be good for an hour
  expect(refused.status).toBe(401);
  expect(refused.challenge).toContain("/.well-known/oauth-protected-resource/mcp");
  const back = new Person(assistant.site);
  expect((await back.send("POST", "/api/auth/sign-in/email", { email, password: "alta-parola-buna" })).status).toBe(200);
  await connect(back, assistant); // which tries its new keys
  expect((await rpc(assistant.site, token, "tools/list", {})).status).toBe(401); // the old one stays shut
});

test("an assistant works only at the domain where the person let it in: its key is nothing at the others", async () => {
  const at = (domain: string) => SITE.replace("127.0.0.1", domain), other = at("ebiblia.localhost"); // each is a site of its own: scripts/dev.ts
  const connected = async (site: string) => connect(await Person.signedUp("mcp-domeniu", undefined, site), { ...ASSISTANTS[0], site });
  const [here, there] = await Promise.all([connected(SITE), connected(other)]);
  for (const [token, sites] of [[here, [other, at("resurse.localhost")]], [there, [SITE, OLD_SITE, at("resurse.localhost")]]] as const)
    for (const site of sites) expect([site, (await rpc(site, token, "tools/list", {})).status]).toEqual([site, 401]);
});
