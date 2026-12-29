import { expect, setDefaultTimeout, test } from "bun:test";
import { serve } from "../src/host/serve";
import { held } from "../src/worker/held";
import { newRoom } from "../src/worker/online";

setDefaultTimeout(20_000);
const ctx = { waitUntil() {}, passThroughOnException() {} };
const from = (ip: string, more: RequestInit = {}) => new Request("https://quiz.test/-/x", { ...more, headers: { "cf-connecting-ip": ip } });
const big = { words: "ț".repeat(500_000) }; // 1 MB

test("answers that nobody reads are counted, for each network and for all; past that one is told to come later, until some are read or given up", async () => {
  const app = held(async (request) => (request.headers.has("x-small") ? Response.json({ ok: true }) : Response.json(big, { status: 201, headers: { "x-own": "stays" } })), { each: 3_500_000, all: 5_500_000 });
  const ask = async (ip: string) => app(from(ip), {}, ctx);
  const [first, second, third, fourth] = [await ask("2001:db8:1:1::1"), await ask("2001:db8:1:2::1"), await ask("2001:db8:1:3::1"), await ask("2001:db8:1:4::1")]; // one line at home, four of its networks
  expect([first, second, third, fourth].map((a) => a.status)).toEqual([201, 201, 201, 429]);
  expect([(await ask("198.51.100.7")).status, (await ask("198.51.100.8")).status, (await ask("198.51.100.9")).status]).toEqual([201, 201, 429]);
  expect((await app(new Request("https://quiz.test/-/x", { headers: { "x-small": "1" } }), {}, ctx)).status).toBe(200); // small ones always go
  expect(first.headers.get("x-own")).toBe("stays");
  expect(await first.json()).toEqual(big);
  await second.body!.cancel();
  expect([(await ask("2001:db8:1:5::1")).status, (await ask("2001:db8:1:6::1")).status, (await ask("2001:db8:1:7::1")).status]).toEqual([201, 201, 429]);
});

test("requests that never come whole are counted the same way", async () => {
  let go = () => {};
  const until = new Promise<void>((ok) => (go = ok));
  const app = held(async () => (await until, Response.json({ ok: true })), { each: 1_000_000, all: 1_000_000 });
  const send = () => app(from("198.51.100.7", { method: "POST", body: new ReadableStream(), duplex: "half" } as RequestInit), {}, ctx);
  const slow = [send(), send()];
  expect((await send()).status).toBe(429);
  go();
  expect((await Promise.all(slow)).map((a) => a.status)).toEqual([200, 200]);
  expect((await send()).status).toBe(200);
});

test("on the network too: who reads gets it whole, and one that goes away is counted no more", async () => {
  const huge = { words: "ț".repeat(8_000_000) };
  const site = serve({ handler: held(async () => Response.json(huge), { each: 20_000_000, all: 20_000_000 }), env: {}, port: 0, hostname: "127.0.0.1" });
  const at = `http://127.0.0.1:${site.server.port}/`;
  try {
    const away = new AbortController();
    const unread = await fetch(at, { signal: away.signal });
    expect(unread.status).toBe(200);
    expect((await fetch(at)).status).toBe(429);
    away.abort();
    let answer = await fetch(at);
    for (const end = Date.now() + 5000; answer.status === 429 && Date.now() < end; await Bun.sleep(50)) answer = await fetch(at);
    expect(answer.headers.get("transfer-encoding") && answer.headers.get("content-length")).toBeFalsy(); // never both
    expect(await answer.json()).toEqual(huge);
    expect((await fetch(at)).status).toBe(200);
  } finally {
    await site.stop();
  }
});

test("no new game begins once the games take all the memory they may", async () => {
  const env = { FULL: () => true } as unknown as Env;
  await expect(newRoom(env, {} as never, "", "", "hall")).rejects.toMatchObject({ fault: "slow", status: 429 });
});
