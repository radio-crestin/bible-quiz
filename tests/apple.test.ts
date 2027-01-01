import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash, generateKeyPairSync } from "node:crypto";
import type { Database } from "../src/host/db";
import { freshDatabase } from "../src/host/testing";
import { appleOf } from "../src/worker/apple";
import { Person } from "./support";

setDefaultTimeout(20_000);

const OWNER_EMAIL = "stapan@example.com";
const key = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
let running: Bun.Subprocess<"ignore", "pipe", "inherit">;
let site = "";
let its: Database;
/** What Apple was told to end, in turn, and what it says to that. */
const ended: string[] = [];
let says = 200, heard = Promise.withResolvers<void>();
const apple = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (request) => { ended.push(await request.text()); heard.resolve(); return new Response(null, { status: says }); } });
beforeAll(async () => {
  const { db, url } = await freshDatabase("migrations");
  its = db;
  const env = {
    ...process.env, DATABASE_URL: url, PORT: "0", HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: "tests", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", OWNER_EMAIL, GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret",
    APPLE_CLIENT_ID: "test.web", APPLE_KEY_ID: "TESTKEY123", APPLE_TEAM: "TESTTEAM12", APPLE_PRIVATE_KEY: key.replaceAll("\n", "\\n"), APPLE_HEARS: apple.url.href,
  };
  running = Bun.spawn(["bun", "--preload", "./tests/google-fake.ts", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  let said = "";
  for await (const chunk of running.stdout.pipeThrough(new TextDecoderStream())) if ((site = (said += chunk).match(/is at (\S+)$/m)?.[1] ?? "")) break;
  expect(site).not.toBe("");
}, 60_000);
afterAll(async () => {
  running.kill();
  await running.exited;
  await Promise.all([its.close(), apple.stop(true)]);
});

const at = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;
const someone = (email: string, more = {}) => ({ sub: createHash("sha256").update(email).digest("hex"), email, email_verified: "true", ...more });
const me = async (person: Person) => (await person.send("GET", "/api/me")).body;

/** Asks for the way to Apple, or to Google; what they carry back says which question it answers. */
async function begin(person: Person, provider: "apple" | "google", path = "sign-in/social") {
  const { status, body } = await person.send("POST", `/api/auth/${path}`, { provider, callbackURL: "/panel", errorCallbackURL: `/login?by=${provider}` });
  expect(status).toBe(200);
  return new URL(body.url);
}
/** Apple's page sends its form here, without this site's cookies; the browser then goes where that leads, with them. */
async function formFrom(back: Person, said: Record<string, string>): Promise<string> {
  const form = await fetch(`${site}/api/auth/callback/apple`, { method: "POST", redirect: "manual", headers: { origin: "https://appleid.apple.com", "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": back.address }, body: new URLSearchParams(said) });
  expect(form.status).toBe(303);
  expect(form.headers.getSetCookie()).toEqual([]); // the form alone signs nobody in
  const again = new URL(form.headers.get("location")!, site);
  expect([again.origin, again.pathname]).toEqual([site, "/api/auth/callback/apple"]);
  return (await back.send("GET", again.pathname + again.search, undefined, { "sec-fetch-mode": "navigate" })).location!;
}
async function throughApple(person: Person, who: object, path?: string, back = person): Promise<string> {
  const asked = (await begin(person, "apple", path)).searchParams;
  return formFrom(back, { state: asked.get("state")!, code: JSON.stringify(who), user: JSON.stringify({ name: { firstName: "Ana", lastName: "de la Apple" } }) });
}
async function throughGoogle(person: Person, email: string): Promise<string> {
  const state = (await begin(person, "google")).searchParams.get("state")!;
  return (await person.send("GET", `/api/auth/callback/google?${new URLSearchParams({ state, code: JSON.stringify(someone(email, { email_verified: true })) })}`, undefined, { "sec-fetch-mode": "navigate" })).location!;
}

test("the button is there only where all of its keys are, and a key that can't be read stops nobody else", async () => {
  expect((await new Person(site).send("GET", "/api/site")).body).toMatchObject({ google: true, apple: true });
  const whole = { APPLE_CLIENT_ID: "test.web", APPLE_KEY_ID: "TESTKEY123", APPLE_PRIVATE_KEY: key };
  expect(appleOf(whole, "TESTTEAM12")).toBeDefined();
  for (const name of Object.keys(whole)) expect(appleOf({ ...whole, [name]: "" }, "TESTTEAM12")).toBeUndefined();
  expect(appleOf(whole, "")).toBeUndefined();
  expect(appleOf({ ...whole, APPLE_PRIVATE_KEY: "nu e o cheie" }, "TESTTEAM12")).toBeUndefined();
});

test("Apple is asked for the email alone, and to bring the person back here", async () => {
  const asked = await begin(new Person(site), "apple");
  expect(asked.origin + asked.pathname).toBe("https://appleid.apple.com/auth/authorize");
  expect(Object.fromEntries(asked.searchParams)).toMatchObject({ client_id: "test.web", scope: "email", response_mode: "form_post", redirect_uri: `${site}/api/auth/callback/apple` });
});

test("somebody new signs in with Apple, and finds the same account on another device", async () => {
  const who = someone(at("nou")), ana = new Person(site), elsewhere = new Person(site);
  expect(await throughApple(ana, who)).toEndWith("/panel");
  const mine = await me(ana);
  expect(mine).toMatchObject({ name: "", email: who.email, password: false, owner: false }); // no name taken from Apple
  await throughApple(elsewhere, who);
  expect((await me(elsewhere)).id).toBe(mine.id);
  // Of Apple's keys only the one that ends the link is kept, and nobody who reads the database can use it.
  const { rows: [row] } = await its.pool.query('SELECT "accessToken", "refreshToken", "idToken" FROM account WHERE "userId" = $1', [mine.id]);
  expect(row).toEqual({ accessToken: null, refreshToken: expect.any(String), idToken: null });
  expect(row.refreshToken).not.toContain("lasting");
  expect(row.refreshToken).not.toContain(who.sub);
});

test("the app for phones is signed in through Apple in the phone's browser, which then is not", async () => {
  const email = at("telefon-apple"), phone = new Person(site), browser = new Person(site), { proof, check } = (await phone.send("POST", "/api/auth/app/begin", {})).body;
  const away = new URL((await browser.send("GET", `/api/app/sign-in/apple?check=${check}`)).location!);
  expect(away.origin).toBe("https://appleid.apple.com");
  const back = await formFrom(browser, { state: away.searchParams.get("state")!, code: JSON.stringify(someone(email, { email_verified: true })) });
  const code = new URL((await browser.send("GET", back.replace(site, ""))).location!).searchParams.get("code");
  expect((await phone.send("POST", "/api/auth/app/take", { code, proof })).status).toBe(200);
  expect([(await me(phone)).email, await me(browser)]).toEqual([email, null]);
});

test("whoever hides their email from the site has an account with the address that Apple gives them", async () => {
  const hidden = someone(`${crypto.randomUUID()}@privaterelay.appleid.com`, { is_private_email: "true" }), person = new Person(site);
  expect(await throughApple(person, hidden)).toEndWith("/panel");
  expect(await me(person)).toMatchObject({ email: hidden.email });
});

test("the same proven email with Google and with Apple is the same account", async () => {
  const email = at("amandoua"), first = new Person(site), later = new Person(site);
  expect(await throughGoogle(first, email)).toEndWith("/panel");
  expect(await throughApple(later, someone(email))).toEndWith("/panel");
  expect((await me(later)).id).toBe((await me(first)).id);
});

test("an Apple account joins the account with its email only after that account's password", async () => {
  const email = at("vechi"), old = await Person.signedUp("vechi", email, site), who = someone(email), person = new Person(site);
  const back = await throughApple(person, who);
  expect(Object.fromEntries(new URL(back, site).searchParams)).toEqual({ by: "apple", error: "account_not_linked" });
  expect(await me(person)).toBeNull();
  expect((await person.send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" })).status).toBe(200);
  expect(await throughApple(person, someone(at("altul")), "link-social")).toContain("error="); // only the one with the same email
  expect(await throughApple(person, who, "link-social")).toEndWith("/panel");
  const later = new Person(site);
  expect(await throughApple(later, who)).toEndWith("/panel");
  expect((await me(later)).id).toBe((await me(old)).id);
});

test("Apple proves whose the site is, but not to whoever took the owner's address with a password first", async () => {
  const thief = await Person.signedUp("hotul", OWNER_EMAIL, site);
  expect(await throughApple(new Person(site), someone(OWNER_EMAIL))).toContain("error=account_not_linked");
  expect(await me(thief)).toMatchObject({ email: OWNER_EMAIL, owner: false });
  expect((await thief.send("POST", "/api/auth/delete-user", { password: "o-parola-buna" })).status).toBe(200);
  const owner = new Person(site);
  expect(await throughApple(owner, someone(OWNER_EMAIL))).toEndWith("/panel");
  expect(await me(owner)).toMatchObject({ owner: true, password: false });
});

test("an email that Apple has not checked opens nothing", async () => {
  const taken = at("luat");
  await Person.signedUp("ion", taken, site);
  for (const email of [taken, at("neverificat")]) for (const email_verified of ["false", false, undefined]) {
    const person = new Person(site);
    expect(await throughApple(person, someone(email, { email_verified }))).toContain("error=");
    expect(await me(person)).toBeNull();
  }
});

test("someone else's way back from Apple signs nobody in, nor does Apple's word brought by a page", async () => {
  const thief = new Person(site), victim = new Person(site);
  expect(await throughApple(thief, someone(at("hot")), undefined, victim)).toContain("error=");
  expect(await me(victim)).toBeNull();
  const { status, body } = await victim.send("POST", "/api/auth/sign-in/social", { provider: "apple", idToken: { token: "a.b.c" } });
  expect([status, body.code]).toEqual([404, "ID_TOKEN_NOT_SUPPORTED"]);
  expect(await formFrom(victim, { error: "user_cancelled_authorize", state: (await begin(victim, "apple")).searchParams.get("state")! })).toEndWith("/login?by=apple&error=user_cancelled_authorize");
});

test("whoever deletes their account leaves Apple's list too, and Apple can't keep them from it", async () => {
  for (const status of [200, 503]) {
    const who = someone(at("pleaca")), person = new Person(site);
    await throughApple(person, who);
    const { id } = await me(person);
    [says, heard] = [status, Promise.withResolvers<void>()];
    ended.length = 0;
    expect((await person.send("POST", `/api/auth/delete-user?of=${id}`, {})).status).toBe(200);
    expect(await me(person)).toBeNull();
    await heard.promise;
    expect(ended).toEqual([`lasting-${who.sub}`]);
    expect((await its.pool.query('SELECT 1 FROM "user" WHERE id = $1', [id])).rows).toEqual([]);
  }
});

test("whoever signs in with Google alone is nobody that Apple hears of", async () => {
  const person = new Person(site);
  await throughGoogle(person, at("doar-google"));
  ended.length = 0;
  says = 200;
  expect((await person.send("POST", "/api/auth/delete-user", {})).status).toBe(200);
  const next = new Person(site), who = someone(at("dupa"));
  await throughApple(next, who);
  heard = Promise.withResolvers<void>();
  await next.send("POST", "/api/auth/delete-user", {});
  await heard.promise;
  expect(ended).toEqual([`lasting-${who.sub}`]);
});
