import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import type { Database } from "../src/host/db";
import { freshDatabase } from "../src/host/testing";
import { Person } from "./support";

setDefaultTimeout(20_000);

const OWNER_EMAIL = "stapan@example.com";
let running: Bun.Subprocess<"ignore", "pipe", "inherit">;
let site = "";
let its: Database;
beforeAll(async () => {
  const { db, url } = await freshDatabase("migrations");
  its = db;
  const env = { ...process.env, DATABASE_URL: url, PORT: "0", HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: "tests", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", OWNER_EMAIL, GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret" };
  running = Bun.spawn(["bun", "--preload", "./tests/google-fake.ts", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  let said = "";
  for await (const chunk of running.stdout.pipeThrough(new TextDecoderStream())) if ((site = (said += chunk).match(/is at (\S+)$/m)?.[1] ?? "")) break;
  expect(site).not.toBe("");
}, 60_000);
afterAll(async () => {
  running.kill();
  await running.exited;
  await its.close();
});

const at = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;
const googler = (email: string, more = {}) => ({ sub: createHash("sha256").update(email).digest("hex"), email, email_verified: true, name: "Ana de la Google", ...more });

/** Goes to Google as `who` and comes back; the answer is where the site then sends them. */
async function throughGoogle(person: Person, who: object, path = "sign-in/social", more = {}): Promise<string> {
  const { status, body } = await person.send("POST", `/api/auth/${path}`, { provider: "google", callbackURL: "/panel", errorCallbackURL: "/login", ...more });
  expect(status).toBe(200);
  const google = new URL(body.url);
  expect(google.origin).toBe("https://accounts.google.com");
  expect(google.searchParams.get("prompt")).toBe("select_account");
  expect(google.searchParams.get("scope")).toBe("openid email"); // not their name or picture
  expect(google.searchParams.get("redirect_uri")).toBe(`${site}/api/auth/callback/google`);
  const back = await person.send("GET", `/api/auth/callback/google?${new URLSearchParams({ state: google.searchParams.get("state")!, code: JSON.stringify(who) })}`, undefined, { "sec-fetch-mode": "navigate" });
  return back.location!;
}
const me = async (person: Person) => (await person.send("GET", "/api/me")).body;

test("the button is there only where the keys are", async () => {
  expect((await new Person(site).send("GET", "/api/site")).body.google).toBe(true);
  expect((await new Person().send("GET", "/api/site")).body.google).toBe(false);
  expect((await new Person().send("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL: "/panel" })).status).toBe(404);
});

test("whoever was putting a quiz together and turns back at Google is sent to where it waits for them, with the reason", async () => {
  const person = new Person(site), { body } = await person.send("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL: "/en/make", errorCallbackURL: "/en/login?make" });
  const state = new URL(body.url).searchParams.get("state")!;
  const back = await person.send("GET", `/api/auth/callback/google?${new URLSearchParams({ state, error: "access_denied" })}`, undefined, { "sec-fetch-mode": "navigate" });
  expect([...new URL(back.location!, site).searchParams]).toEqual([["make", ""], ["error", "access_denied"]]);
});

test("somebody new signs in with Google, and finds the same quizzes on another machine", async () => {
  const who = googler(at("nou"));
  const ana = new Person(site);
  expect(await throughGoogle(ana, who)).toEndWith("/panel");
  expect(await me(ana)).toEqual({ id: expect.any(String), name: "", onTop: null, topName: null, email: who.email, password: false, owner: false, reports: 0 }); // no name taken from Google
  const made = await ana.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: { ro: "Al meu", en: "Mine" }, slides: [] });
  expect(made.status).toBe(201);
  // What Google gave to reach their account there was not kept.
  const { rows } = await its.pool.query('SELECT "accessToken", "refreshToken", "idToken" FROM account a JOIN "user" u ON u.id = a."userId" WHERE u.email = $1', [who.email]);
  expect(rows).toEqual([{ accessToken: null, refreshToken: null, idToken: null }]);

  const elsewhere = new Person(site);
  await throughGoogle(elsewhere, who);
  expect((await elsewhere.send("GET", `/api/quizzes/${made.body.id}`)).status).toBe(200);
});

test("a Google account joins the account with its email only after that account's password", async () => {
  const email = at("vechi");
  const old = await Person.signedUp("vechi", email, site);
  const made = await old.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: { ro: "Vechi", en: "Old" }, slides: [] });
  const who = googler(email);

  const person = new Person(site);
  expect(await throughGoogle(person, who)).toContain("error=account_not_linked");
  expect(await me(person)).toBeNull();

  // Signed in with the password, they add Google: only the one with the same email.
  expect((await person.send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" })).status).toBe(200);
  expect(await throughGoogle(person, googler(at("altul")), "link-social")).toContain("error=");
  expect(await throughGoogle(person, who, "link-social")).toEndWith("/panel");

  const later = new Person(site);
  expect(await throughGoogle(later, who)).toEndWith("/panel");
  expect((await later.send("GET", `/api/quizzes/${made.body.id}`)).status).toBe(200);
  expect(await me(later)).toMatchObject({ owner: false });
});

test("whoever took an email with a password first gets nothing of its real person", async () => {
  const email = at("luat");
  const thief = await Person.signedUp("hotul", email, site);
  const real = new Person(site);
  expect(await throughGoogle(real, googler(email))).toContain("error=account_not_linked");
  expect(await me(real)).toBeNull(); // not let into an account that someone else made and still opens
  expect(await throughGoogle(thief, googler(at("hotul")), "link-social")).toContain("error=");
});

test("Google proves whose the site is, but not to whoever took the owner's address with a password first", async () => {
  const thief = await Person.signedUp("hotul", OWNER_EMAIL, site);
  expect(await throughGoogle(new Person(site), googler(OWNER_EMAIL))).toContain("error=account_not_linked");
  expect(await throughGoogle(thief, googler(at("hotul")), "link-social")).toContain("error=");
  expect(await me(thief)).toMatchObject({ email: OWNER_EMAIL, owner: false });
  expect((await thief.send("GET", "/api/admin/now")).status).toBe(404);
  expect((await thief.send("POST", "/api/auth/delete-user", { password: "o-parola-buna" })).status).toBe(200);

  const owner = new Person(site);
  expect(await throughGoogle(owner, googler(OWNER_EMAIL, { email_verified: false }))).toContain("error=");
  expect(await throughGoogle(owner, googler(OWNER_EMAIL))).toEndWith("/panel");
  expect(await me(owner)).toMatchObject({ owner: true, password: false });
  expect((await owner.send("GET", "/api/admin/now")).status).toBe(200);
});

test("an email that Google has not checked opens nothing", async () => {
  const taken = at("luat");
  await Person.signedUp("ion", taken, site);
  for (const email of [taken, at("neverificat")]) {
    const person = new Person(site);
    expect(await throughGoogle(person, googler(email, { email_verified: false }))).toContain("error=");
    expect(await me(person)).toBeNull();
  }
});

test("someone else's way back from Google signs nobody in", async () => {
  const thief = new Person(site);
  const { body } = await thief.send("POST", "/api/auth/sign-in/social", { provider: "google", callbackURL: "/panel", errorCallbackURL: "/login" });
  const victim = new Person(site);
  const back = await victim.send("GET", `/api/auth/callback/google?${new URLSearchParams({ state: new URL(body.url).searchParams.get("state")!, code: JSON.stringify(googler(at("hot"))) })}`);
  expect(back.location).toContain("error=");
  expect(await me(victim)).toBeNull();
});

test("Claude's sign-in goes on after Google", async () => {
  const person = new Person(site);
  const redirect = "http://127.0.0.1:9999/callback";
  const client = (await person.send("POST", "/api/auth/oauth2/register", { client_name: "Claude", redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"] })).body;
  const query = new URLSearchParams({ client_id: client.client_id, response_type: "code", redirect_uri: redirect, state: "s", resource: `${site}/mcp`, scope: "offline_access", code_challenge: createHash("sha256").update("v".repeat(43)).digest("base64url"), code_challenge_method: "S256" });
  const asked = new URL((await person.send("GET", `/api/auth/oauth2/authorize?${query}`)).location!, site);
  expect(asked.pathname).toBe("/login");
  const after = await throughGoogle(person, googler(at("claude")), "sign-in/social", { oauth_query: asked.search.slice(1) });
  expect(new URL(after, site).pathname).toBe("/consent"); // still never without the person's yes
  const agreed = await person.send("POST", "/api/auth/oauth2/consent", { accept: true, oauth_query: new URL(after, site).search.slice(1) });
  expect(agreed.body.url).toStartWith(`${redirect}?`);
  expect(new URL(agreed.body.url).searchParams.get("code")).toBeTruthy();
});

// The app for phones: src/worker/in-app.ts. `phone` is the app, `browser` the one it opens over itself: they share nothing but what the address brings.
const begins = async (phone: Person) => (await phone.send("POST", "/api/auth/app/begin", {})).body as { proof: string; check: string };
/** Through Google in the phone's browser, and to where it then leads: into the app. */
async function inBrowser(browser: Person, check: string, who: object): Promise<URL> {
  const away = await browser.send("GET", `/api/app/sign-in/google?check=${check}`), google = new URL(away.location!);
  expect([away.status, google.origin, google.searchParams.get("prompt")]).toEqual([302, "https://accounts.google.com", "select_account"]);
  const back = await browser.send("GET", `/api/auth/callback/google?${new URLSearchParams({ state: google.searchParams.get("state")!, code: JSON.stringify(who) })}`);
  return new URL((await browser.send("GET", back.location!.replace(site, ""))).location!);
}
const take = (phone: Person, code: string | null, proof: string) => phone.send("POST", "/api/auth/app/take", { code: code ?? "", proof });

test("the app is signed in through the phone's browser, which then is not", async () => {
  const who = googler(at("telefon")), phone = new Person(site), browser = new Person(site), { proof, check } = await begins(phone);
  const into = await inBrowser(browser, check, who);
  expect([into.protocol, into.host]).toEqual(["concurs:", "signed-in"]);
  expect((await take(phone, into.searchParams.get("code"), proof)).status).toBe(200);
  expect((await me(phone)).email).toBe(who.email);
  expect(await me(browser)).toBeNull();
  const { rows } = await its.pool.query('SELECT count(*)::int AS n FROM session s JOIN "user" u ON u.id = s."userId" WHERE u.email = $1', [who.email]);
  expect(rows).toEqual([{ n: 1 }]);
});

test("a code works once, soon, and only for the app that began", async () => {
  const phone = new Person(site), other = new Person(site), { proof, check } = await begins(phone), theirs = await begins(other);
  const stolen = (await inBrowser(new Person(site), check, googler(at("furat")))).searchParams.get("code");
  expect((await take(other, stolen, theirs.proof)).status).toBe(400);
  expect((await take(phone, stolen, proof)).status).toBe(400); // tried once, it is worth nothing any more
  expect([await me(other), await me(phone)]).toEqual([null, null]);

  const late = await begins(phone), code = (await inBrowser(new Person(site), late.check, googler(at("tarziu")))).searchParams.get("code");
  await its.pool.query(`UPDATE verification SET "expiresAt" = now() - interval '1 second' WHERE identifier LIKE 'app-code:%'`);
  expect((await take(phone, code, late.proof)).status).toBe(400);
});

test("another app on the phone gets nothing out of a browser that somebody is signed in with", async () => {
  const email = at("acasa"), browser = await Person.signedUp("acasa", email, site), spy = new Person(site), { proof, check } = await begins(spy);
  const hand = async (of: string) => new URL((await browser.send("GET", `/api/auth/app/hand?check=${of}`)).location!);
  for (const of of [check, check, "A".repeat(43)]) expect((await hand(of)).search).toBe("?error=late");
  expect((await take(spy, "", proof)).status).toBe(400);
  expect((await me(browser)).email).toBe(email); // and they are not signed out by it
  expect((await browser.send("GET", "/api/app/sign-in/google?check=short")).status).toBe(404);
  expect((await browser.send("GET", `/api/app/sign-in/facebook?check=${check}`)).status).toBe(404);
});

test("nor out of a sign-in that somebody makes on the website after it began: with a password, or with Google", async () => {
  const who = googler(at("pe-site")), email = at("pe-site-parola"), spy = new Person(site);
  const withPassword = await Person.signedUp("pe-site", email, site);
  expect((await withPassword.send("POST", "/api/auth/sign-out", {})).status).toBe(200);
  for (const [browser, theirs, signsIn] of [
    [withPassword, email, (its: Person) => its.send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" })],
    [new Person(site), who.email, (its: Person) => throughGoogle(its, who)],
  ] as const) {
    const { proof, check } = await begins(spy);
    await signsIn(browser);
    const back = new URL((await browser.send("GET", `/api/auth/app/hand?check=${check}`)).location!);
    expect([...back.searchParams]).toEqual([["error", "late"]]);
    expect((await take(spy, back.searchParams.get("code"), proof)).status).toBe(400);
    expect([await me(spy), (await me(browser)).email]).toEqual([null, theirs]); // and they stay signed in

    // Nor while somebody else's own way through Google for that app is on its way back: only the session made there is handed over.
    const other = new Person(site), away = new URL((await other.send("GET", `/api/app/sign-in/google?check=${check}`)).location!);
    await other.send("GET", `/api/auth/callback/google?${new URLSearchParams({ state: away.searchParams.get("state")!, code: JSON.stringify(googler(at("altcineva"))) })}`);
    expect(new URL((await browser.send("GET", `/api/auth/app/hand?check=${check}`)).location!).search).toBe("?error=late");
    expect((await me(browser)).email).toBe(theirs);
  }
});

test("a new password through an emailed link closes a code that was made before it, too", async () => {
  const who = googler(at("furata")), phone = new Person(site), { proof, check } = await begins(phone);
  const code = (await inBrowser(new Person(site), check, who)).searchParams.get("code"), link = crypto.randomUUID().slice(0, 24);
  expect(code).toBeTruthy();
  // The link of such an email: tests/mail.test.ts reads it from the email itself.
  await its.pool.query(`INSERT INTO verification (id, identifier, value, "expiresAt") SELECT $1, $1, id, now() + interval '1 hour' FROM "user" WHERE email = $2`, [createHash("sha256").update(`reset-password:${link}`).digest("base64url"), who.email]);
  expect((await new Person(site).send("POST", "/api/auth/reset-password", { token: link, newPassword: "alta-parola-buna" })).status).toBe(200);
  expect((await take(phone, code, proof)).status).toBe(400);
  expect(await me(phone)).toBeNull();
});

test("a Google account whose email has an account with a password opens nothing in the app either", async () => {
  const email = at("parola");
  await Person.signedUp("parola", email, site);
  const phone = new Person(site), { proof, check } = await begins(phone), into = await inBrowser(new Person(site), check, googler(email));
  expect([...into.searchParams]).toEqual([["error", "account_not_linked"]]);
  expect((await take(phone, null, proof)).status).toBe(400);
});
