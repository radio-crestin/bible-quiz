import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { type IncomingHttpHeaders, createServer } from "node:http2";
import type { AddressInfo } from "node:net";
import type { Database } from "../src/host/db";
import { freshDatabase } from "../src/host/testing";
import { APP } from "../src/shared/app";
import { appleOf } from "../src/worker/apple";
import { Push, isPhone } from "../src/worker/push";
import { Person, Seat } from "./support";

/** Words to the phones of the app's players. Apple and Google are played here: the real ones are never asked. The site is one of its own, as it needs their keys. */
setDefaultTimeout(20_000);

const pem = (key: { export(how: object): string | Buffer }, type: string) => String(key.export({ type, format: "pem" }));
const ours = generateKeyPairSync("ec", { namedCurve: "P-256" }), robot = generateKeyPairSync("rsa", { modulusLength: 2048 });
const read = (words: string) => JSON.parse(Buffer.from(words, "base64url").toString());
/** What a pass says, if it was signed with this key. */
function passOf(pass: string, key: { export(how: object): string | Buffer }, dsa?: "ieee-p1363") {
  const [head = "", says = "", its = ""] = pass.split(".");
  expect(verify("sha256", Buffer.from(`${head}.${says}`), { key: createPublicKey(pem(key, "spki")), ...(dsa && { dsaEncoding: dsa }) }, Buffer.from(its, "base64url"))).toBe(true);
  return { ...read(head), ...read(says) };
}

const byApple: { headers: IncomingHttpHeaders; says: any }[] = [], byGoogle: { pass: string | null; says: any }[] = [], passes: string[] = [];
const apple = createServer((asked, answer) => {
  let words = "";
  asked.setEncoding("utf8").on("data", (more) => (words += more)).on("end", () => {
    byApple.push({ headers: asked.headers, says: JSON.parse(words) });
    const gone = asked.url!.endsWith("dead");
    answer.writeHead(gone ? 410 : 200).end(gone ? JSON.stringify({ reason: "Unregistered" }) : "");
  });
});
const google = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(asked) {
    if (new URL(asked.url).pathname === "/token") return passes.push(new URLSearchParams(await asked.text()).get("assertion")!), Response.json({ access_token: `pass-${passes.length}` });
    const says = await asked.json();
    byGoogle.push({ pass: asked.headers.get("authorization"), says });
    return says.message.token.startsWith("gone") ? Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 }) : Response.json({ name: "ok" });
  },
});
const GOOGLE = `http://127.0.0.1:${google.port}`, FIREBASE_KEY = JSON.stringify({ project_id: "quiz", client_email: "quiz@example.com", private_key: pem(robot.privateKey, "pkcs8"), token_uri: `${GOOGLE}/token` });
const APPLES = { APPLE_CLIENT_ID: "test.web", APPLE_KEY_ID: "TESTKEY123", APPLE_PRIVATE_KEY: pem(ours.privateKey, "pkcs8") };
let at: { apple: string; google: string }, site = "", its: Database, running: Bun.Subprocess<"ignore", "pipe", "inherit">;
beforeAll(async () => {
  await new Promise<void>((ok) => apple.listen(0, "127.0.0.1", ok));
  at = { apple: `http://127.0.0.1:${(apple.address() as AddressInfo).port}`, google: GOOGLE };
  const { db, url } = await freshDatabase("migrations");
  its = db;
  const env = { ...process.env, ...APPLES, APPLE_TEAM: "TESTTEAM12", FIREBASE_KEY, APNS_URL: at.apple, FCM_URL: at.google, DATABASE_URL: url, PORT: "0", HOST: "127.0.0.1", BEHIND_PROXY: "1", PAGES: "tests", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef" };
  running = Bun.spawn(["bun", "src/server.ts"], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  let said = "";
  for await (const chunk of running.stdout.pipeThrough(new TextDecoderStream())) if ((site = (said += chunk).match(/is at (\S+)$/m)?.[1] ?? "")) break;
  expect(site).not.toBe("");
}, 60_000);
afterAll(async () => {
  running.kill();
  await running.exited;
  await its.close();
  apple.close();
  await google.stop(true);
});

const word = () => ({ title: "Jocul începe!", body: "Noe", link: "/123456", of: "game-123456", until: Date.now() + 60_000 });
const IPHONE = { system: "ios", token: "ab".repeat(32) } as const, ANDROID = { system: "android", token: `phone:${"x".repeat(100)}` } as const;
const push = () => new Push(appleOf(APPLES, "TESTTEAM12"), FIREBASE_KEY, at);

test("an iPhone hears by Apple: for our app, with a pass that our key signed, and only for as long as it is of use", async () => {
  const one = push(), began = byApple.length;
  expect([await one.tell(IPHONE, word()), await one.tell({ system: "ios", token: "dead" }, word())]).toEqual(["told", "gone"]);
  const [{ headers, says }, next] = byApple.slice(began) as [(typeof byApple)[0], (typeof byApple)[0]];
  expect(headers).toMatchObject({ ":method": "POST", ":path": `/3/device/${IPHONE.token}`, "apns-topic": APP, "apns-push-type": "alert", "apns-collapse-id": "game-123456" });
  expect(Math.abs(Number(headers["apns-expiration"]) - Date.now() / 1000 - 60)).toBeLessThan(5);
  expect(passOf(headers.authorization!.slice("bearer ".length), ours.publicKey, "ieee-p1363")).toMatchObject({ alg: "ES256", kid: "TESTKEY123", iss: "TESTTEAM12" });
  expect(next.headers.authorization).toBe(headers.authorization); // one pass for all, as Apple asks
  expect(says).toEqual({ aps: { alert: { title: "Jocul începe!", body: "Noe" }, sound: "default" }, link: "/123456" });
});

test("an Android phone hears by Google, in the same way", async () => {
  const one = push(), began = byGoogle.length;
  expect([await one.tell(ANDROID, word()), await one.tell({ system: "android", token: "gone-one" }, word())]).toEqual(["told", "gone"]);
  const [first, next] = byGoogle.slice(began);
  expect([first!.pass, next!.pass]).toEqual(Array(2).fill(`Bearer pass-${passes.length}`));
  expect(passOf(passes.at(-1)!, robot.publicKey)).toMatchObject({ alg: "RS256", iss: "quiz@example.com", scope: "https://www.googleapis.com/auth/firebase.messaging", aud: `${GOOGLE}/token` });
  expect(first!.says.message).toMatchObject({ token: ANDROID.token, notification: { title: "Jocul începe!", body: "Noe" }, data: { link: "/123456" }, android: { priority: "HIGH", collapse_key: "game-123456" } });
});

test("a site without the keys, or with one that can't be read, offers it to nobody, and goes on", async () => {
  expect(push().phones).toEqual(["ios", "android"]);
  const none = new Push(undefined, "no key at all", at);
  expect([none.phones, await none.tell(IPHONE, word()), await none.tell(ANDROID, word())]).toEqual([[], "failed", "failed"]);
  expect(await new Push(appleOf(APPLES, "TESTTEAM12"), undefined, { apple: "http://127.0.0.1:1", google: GOOGLE }).tell(IPHONE, word())).toBe("failed"); // nobody answers
});

test("only what a phone's system gives an app is taken for a phone", () => {
  for (const phone of [IPHONE, ANDROID]) expect(isPhone(phone)).toBe(true);
  for (const phone of [null, {}, { system: "ios" }, { system: "ios", token: "../../3/device/x" }, { system: "ios", token: `${IPHONE.token}/..` }, { system: "android", token: "short" }, { system: "web", token: IPHONE.token }, { system: "android", token: ["x"] }]) expect([phone, isPhone(phone)]).toEqual([phone, false]);
});

test("whoever asked for it in the lobby is told once, as the game starts, in their own language; whoever did not, or took it back, hears nothing, and nobody is shown a phone", async () => {
  expect(((await (await fetch(`${site}/api/site`)).json()) as { calls: string[] }).calls).toEqual(["ios", "android"]);
  const maker = await Person.signedUp("gazda", undefined, site), both = (text: string) => ({ ro: text, en: text });
  const slides = [{ type: "question", text: both("Cine a făcut arca?"), showText: true, seconds: 20, points: 1000, reference: both("Genesis 6"), options: [{ text: both("Noe"), correct: true }, { text: both("Lot"), correct: false }] }];
  const made = await maker.send("POST", "/api/quizzes", { format: "bible-quiz/1", title: both("Arca"), slides }), { code, token } = (await maker.send("POST", "/api/games", { quizId: made.body.id })).body;
  const host = await Seat.open(code, { role: "host", token }, site);
  const [ana, dan, eva] = await Promise.all(["Ana", "Dan", "Eva"].map((name) => Seat.player(code, { name }, site))) as [Seat, Seat, Seat];
  const began = [byApple.length, byGoogle.length] as const;
  ana.say({ t: "lang", lang: "en" });
  ana.say({ t: "call", phone: IPHONE });
  dan.say({ t: "call", phone: ANDROID });
  await Promise.all([ana, dan].map((seat) => seat.until((s) => s.view?.me?.called === true)));
  dan.say({ t: "call", phone: null });
  await dan.until((s) => !s.view?.me?.called);
  eva.say({ t: "call", phone: { system: "ios", token: "no phone" } });
  host.next();
  await ana.until((s) => s.view?.phase !== "lobby");
  for (const end = Date.now() + 5000; byApple.length === began[0] && Date.now() < end; ) await Bun.sleep(20);
  host.next();
  await Bun.sleep(300);
  const told = byApple.slice(began[0]);
  expect([told.length, byGoogle.length - began[1]]).toEqual([1, 0]);
  expect([told[0]!.headers[":path"], told[0]!.says.aps.alert, told[0]!.says.link]).toEqual([`/3/device/${IPHONE.token}`, { title: "Your game is starting!", body: "Arca" }, `/en/${code}`]);
  for (const seat of [host, ana, dan, eva]) for (const heard of seat.heard) for (const { token } of [IPHONE, ANDROID]) expect(heard).not.toContain(token);
});
