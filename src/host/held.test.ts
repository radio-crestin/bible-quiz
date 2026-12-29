import { expect, setDefaultTimeout, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Going, held } from "./held";
import { LiveHost, LiveObject, LiveSocket, WebSocketPair, upgrade } from "./live";
import { type Serving, serve } from "./serve";
import { freshDatabase } from "./testing";

setDefaultTimeout(30_000);
const ctx = { waitUntil() {}, passThroughOnException() {} };
const from = (ip: string, more: RequestInit = {}) => new Request("https://site.test/x", { ...more, headers: { "cf-connecting-ip": ip } });
const big = { words: "ț".repeat(500_000) }; // 1 MB
const until = async (done: () => unknown, ms = 10_000) => { for (const end = Date.now() + ms; !(await done()); await Bun.sleep(20)) if (Date.now() > end) throw new Error(`waited ${ms} ms for ${done}`); };

test("answers that nobody reads are counted, for each network and for all; past that one is told to come later, until some are read or given up", async () => {
  const { handler, stats } = held(async (request) => (request.headers.has("x-small") ? Response.json({ ok: true }) : Response.json(big, { status: 201, headers: { "x-own": "stays" } })), { answers: 6_500_000 });
  const ask = async (ip: string) => handler(from(ip), {}, ctx);
  const [first, second, third, fourth] = [await ask("2001:db8:1:1::1"), await ask("2001:db8:1:2::1"), await ask("2001:db8:1:3::1"), await ask("2001:db8:1:4::1")]; // one line at home, four of its networks
  expect([first, second, third, fourth].map((a) => a.status)).toEqual([201, 201, 201, 503]);
  const others = [];
  for (let i = 7; i < 11; i++) others.push((await ask(`198.51.100.${i}`)).status);
  expect(others).toEqual([201, 201, 201, 503]);
  expect((await handler(new Request("https://site.test/x", { headers: { "x-small": "1" } }), {}, ctx)).status).toBe(200); // small ones always go
  expect(first.headers.get("x-own")).toBe("stays");
  expect(await first.json()).toEqual(big);
  await second.body!.cancel();
  expect([(await ask("2001:db8:1:5::1")).status, (await ask("2001:db8:1:6::1")).status, (await ask("2001:db8:1:7::1")).status]).toEqual([201, 201, 503]);
  expect(stats().held_answers_bytes).toBeWithin(6_000_000, 6_500_000);
});

test("requests that never come whole are counted by what came of them, not by what they say, and only until their time is over", async () => {
  const heard: string[] = [];
  const { handler, stats } = held(async (request) => (heard.push(`${request.method} ${(await request.text()).length}`), Response.json({ ok: true })), { bodies: 900_000, inTime: 300 }); // a third of it for one network
  const send = async (body: BodyInit, length?: string) => (await handler(new Request("https://site.test/x", { method: "POST", body, duplex: "half", headers: { "cf-connecting-ip": "198.51.100.7", ...(length && { "content-length": length }) } } as RequestInit), {}, ctx)).status;
  const never = (bytes: number) => new ReadableStream({ start: (to) => to.enqueue(new Uint8Array(bytes)) });
  const slow = [send(never(140_000), "10000000"), send(never(140_000))];
  await Bun.sleep(50);
  expect(await send("x".repeat(100_000))).toBe(503);
  expect(await send("x".repeat(100))).toBe(200); // a small one always goes
  expect(await Promise.all(slow)).toEqual([408, 408]);
  expect(await send("x".repeat(100_000))).toBe(200);
  expect(heard).toEqual(["POST 100", "POST 100000"]);
  expect(stats().held_requests_bytes).toBe(0);
});

test("each request has the largest size the site gives it, and the site's own words when it is over", async () => {
  const { handler } = held(async (request) => Response.json({ n: (await request.text()).length }), { body: (request) => (request.url.endsWith("/save") ? 500_000 : 10_000), refuse: (status) => Response.json({ no: status }, { status }) });
  const put = async (path: string, n: number) => { const a = await handler(new Request(`https://site.test${path}`, { method: "PUT", body: "x".repeat(n) }), {}, ctx); return [a.status, await a.json()]; };
  expect([await put("/save", 500_000), await put("/save", 500_001), await put("/", 10_000), await put("/", 10_001)]).toEqual([[200, { n: 500_000 }], [413, { no: 413 }], [200, { n: 10_000 }], [413, { no: 413 }]]);
});

test("an answer that is not counted stays as it is: nothing at all, little, a file in pieces", async () => {
  const answers = [new Response(null, { status: 204 }), Response.json({ a: 1 }, { status: 404 }), new Response(new Blob(["pieces"]).stream(), { headers: { "content-type": "application/json", "content-disposition": "attachment" } })];
  const { handler } = held(async () => answers.shift()!);
  const got = [];
  while (answers.length) { const a = await handler(from("198.51.100.7"), {}, ctx); got.push([a.status, a.headers.get("content-type")?.split(";")[0], await a.text()]); }
  expect(got).toEqual([[204, undefined, ""], [404, "application/json", '{"a":1}'], [200, "application/json", "pieces"]]);
});

const site = (more: Partial<Serving<{}>>) => serve({ handler: () => new Response("plain"), env: {}, port: 0, hostname: "127.0.0.1", metricsPort: 0, ...more });
const numbers = async ({ metrics }: ReturnType<typeof site>) => { const all = await fetch(`http://127.0.0.1:${metrics!.port}/metrics`).then((r) => r.text()); return (name: string) => Number(all.match(new RegExp(`^${name} (\\d+)`, "m"))![1]); };
/** Connections that say what they are given, and never read what comes. */
function deaf(port: number, count: number, words: string) {
  const all: Socket[] = Array.from({ length: count }, () => { const s = connect(port, "127.0.0.1", () => s.write(words)); s.on("error", () => {}); s.once("data", () => s.pause()); return s; });
  return () => all.forEach((s) => s.destroy());
}

test("on the network too: who reads gets it whole, and one that goes away is counted no more", async () => {
  const huge = { words: "ț".repeat(8_000_000) };
  const it = site({ handler: async (request) => (request.url.endsWith("/plain") ? new Response("plain") : Response.json(huge)), limits: { answers: 40_000_000 } });
  const at = `http://127.0.0.1:${it.server.port}/`;
  try {
    const plain = await fetch(`${at}plain`);
    expect([plain.headers.get("content-type"), await plain.text()]).toEqual(["text/plain;charset=utf-8", "plain"]); // Bun forgets it once its body is looked at
    const away = new AbortController();
    expect((await fetch(at, { signal: away.signal })).status).toBe(200);
    expect((await fetch(at)).status).toBe(503);
    away.abort();
    let answer = await fetch(at);
    await until(async () => answer.status === 200 || ((answer = await fetch(at)), false));
    expect(answer.headers.get("transfer-encoding") && answer.headers.get("content-length")).toBeFalsy(); // never both
    expect(await answer.json()).toEqual(huge);
  } finally {
    await it.stop();
  }
});

test("a hundred uploads that never end take no more than all uploads may, and the others go on", async () => {
  const it = site({ handler: async (request) => new Response(String((await request.text()).length)), limits: { body: () => 10_000_000, bodies: 6_000_000 } });
  const rss = () => process.memoryUsage().rss;
  const before = rss();
  const end = deaf(it.server.port!, 100, `POST / HTTP/1.1\r\nhost: x\r\ncontent-length: 10000000\r\n\r\n${"x".repeat(1_000_000)}`);
  try {
    await until(async () => (await numbers(it))("held_requests_bytes") > 500_000);
    await Bun.sleep(500);
    expect((await numbers(it))("held_requests_bytes")).toBeLessThanOrEqual(2_000_000); // one network's third
    expect(rss() - before).toBeLessThan(400_000_000); // the hundred here as well: this process sends them
    expect(await fetch(`http://127.0.0.1:${it.server.port}/`, { method: "POST", body: "hello" }).then((r) => r.text())).toBe("5");
  } finally {
    end();
    await it.stop();
  }
});

test("a place for a file is free again as soon as one has ended, but full places are not looked through for each request", async () => {
  const ended = new Set<Request>(), asked = Array.from({ length: 5 }, () => from("198.51.100.7"));
  let looks = 0;
  const going = new Going(4, (request) => (looks++, ended.has(request)));
  const take = (i: number, who: string) => going.take(asked[i]!, who);
  expect([take(0, "a"), take(1, "a"), take(2, "a"), take(3, "b"), take(4, "b"), going.total, looks]).toEqual([true, true, false, true, true, 4, 2]);
  await Bun.sleep(15);
  expect([take(2, "a"), take(2, "c"), looks]).toEqual([false, false, 6]);
  ended.add(asked[1]!);
  await Bun.sleep(15);
  expect([take(2, "a"), going.total]).toEqual([true, 4]);
});

test("files that nobody reads are limited, for each network and for all, so that their send buffers can't fill the memory; all else goes on, and files too once those are gone", async () => {
  const path = join(tmpdir(), `song-${crypto.randomUUID()}.mp3`);
  await Bun.write(path, new Uint8Array(20_000_000).map((_, i) => i % 251));
  const it = site({ behindProxy: true, handler: async (request) => (request.url.endsWith("/song") ? new Response(Bun.file(path)) : Response.json({ ok: true })), limits: { files: 20 } });
  const at = `http://127.0.0.1:${it.server.port}/`;
  const song = async (ip: string) => { const a = await fetch(`${at}song`, { headers: { "cf-connecting-ip": ip } }); const all = await a.bytes(); return [a.status, all.length, all[19_999_999]]; };
  const going = async () => (await numbers(it))("held_files");
  const crowd = (ip: string) => deaf(it.server.port!, 30, `GET /song HTTP/1.1\r\nhost: x\r\ncf-connecting-ip: ${ip}\r\n\r\n`);
  const whole = [200, 20_000_000, 19_999_999 % 251];
  const ends = [crowd("198.51.100.7")];
  try {
    await until(async () => (await going()) === 10);
    expect((await song("198.51.100.7"))[0]).toBe(503);
    expect(await song("198.51.100.8")).toEqual(whole);
    await until(async () => (await going()) === 10);
    ends.push(crowd("198.51.100.9"));
    await until(async () => (await going()) === 20);
    expect((await song("198.51.100.8"))[0]).toBe(503);
    expect(await fetch(at).then((r) => r.json())).toEqual({ ok: true });
    ends.forEach((end) => end());
    await until(async () => (await going()) === 0);
    for (let round = 0; round < 3; round++) {
      expect(await Promise.all(Array.from({ length: 8 }, () => song("198.51.100.7")))).toEqual(Array(8).fill(whole));
      await until(async () => (await going()) === 0); // one that was read to its end is counted no more
    }
  } finally {
    ends.forEach((end) => end());
    await it.stop();
    await unlink(path);
  }
});

class Hall extends LiveObject {
  override fetch(_: Request) { const { 0: client, 1: server } = new WebSocketPair(); this.ctx.acceptWebSocket(server); server.send("hello"); return upgrade(client); }
  async tell(size: number) { for (const ws of this.ctx.getWebSockets()) if (ws.readyState === LiveSocket.OPEN) ws.send("x".repeat(size)); } // one that fell behind is closed while the others are told
}
test("phones that stop reading are closed, the furthest behind first, once all of them together have too much unread; the others hear everything", async () => {
  const { db } = await freshDatabase();
  const live = new LiveHost(db);
  const halls = live.namespace("hall", Hall, () => ({}));
  await live.start();
  const it = site({ live, handler: (request) => halls.getByName("one").fetch(request), limits: { sockets: 6_000_000 } });
  const heard: number[] = [];
  const good = new WebSocket(`ws://127.0.0.1:${it.server.port}/`);
  good.onmessage = ({ data }) => heard.push(data.length);
  const end = deaf(it.server.port!, 30, `GET / HTTP/1.1\r\nhost: x\r\nconnection: Upgrade\r\nupgrade: websocket\r\nsec-websocket-version: 13\r\nsec-websocket-key: ${btoa("the sample nonce")}\r\n\r\n`);
  try {
    await until(() => live.stats().live_sockets === 31 && heard.length === 1);
    let most = 0;
    for (let i = 1; i <= 40; i++) {
      await halls.getByName("one").tell(400_000);
      most = Math.max(most, (await numbers(it))("held_sockets_bytes"));
      await until(() => heard.length === i + 1);
    }
    expect(most).toBeWithin(1, 6_000_001);
    expect(live.stats().live_sockets).toBeLessThan(20);
    expect([good.readyState, heard.length, heard.at(-1)]).toEqual([WebSocket.OPEN, 41, 400_000]);
  } finally {
    good.close();
    end();
    await it.stop();
    await db.close();
  }
});
