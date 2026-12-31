import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { held } from "./held";
import { LiveHost, LiveObject, LiveSocket, WebSocketPair, upgrade } from "./live";
import { type Serving, serve } from "./serve";
import { freshDatabase } from "./testing";

setDefaultTimeout(30_000);
const ctx = { waitUntil() {}, passThroughOnException() {} };
const from = (ip: string, more: RequestInit = {}) => new Request("https://site.test/x", { ...more, headers: { "cf-connecting-ip": ip } });
const big = { words: "ț".repeat(500_000) }; // 1 MB
const until = async (done: () => unknown, ms = 10_000) => { for (const end = Date.now() + ms; !(await done()); await Bun.sleep(20)) if (Date.now() > end) throw new Error(`waited ${ms} ms for ${done}`); };

test("answers that nobody reads are counted; when there is no place left, the network with the most loses its oldest, and one's own next answer waits until they are slow", async () => {
  const { handler, stats } = held(async (request) => (request.headers.has("x-small") ? Response.json({ ok: true }) : Response.json(big, { status: 201, headers: { "x-own": "stays" } })), { answers: 6_500_000, slow: 300 });
  const ask = async (ip: string) => handler(from(ip), {}, ctx);
  const [first, second, third, fourth] = [await ask("2001:db8:1:1::1"), await ask("2001:db8:1:2::1"), await ask("2001:db8:1:3::1"), await ask("2001:db8:1:4::1")]; // one line at home, four of its networks
  expect([first, second, third, fourth].map((a) => a.status)).toEqual([201, 201, 201, 503]);
  const others = [];
  for (let i = 7; i < 11; i++) others.push(await ask(`198.51.100.${i}`));
  expect(others.map((a) => a.status)).toEqual([201, 201, 201, 201]);
  await expect(first.json()).rejects.toThrow("read too slowly");
  expect(second.headers.get("x-own")).toBe("stays");
  for (const one of [second, ...others]) expect(await one.json()).toEqual(big);
  expect((await handler(new Request("https://site.test/x", { headers: { "x-small": "1" } }), {}, ctx)).status).toBe(200); // small ones always go
  await Bun.sleep(350);
  const [fifth, sixth] = [await ask("2001:db8:1:5::1"), await ask("2001:db8:1:6::1")];
  expect([fifth.status, sixth.status, (await ask("2001:db8:1:7::1")).status]).toEqual([201, 201, 201]);
  await expect(third.json()).rejects.toThrow("read too slowly");
  await fifth.body!.cancel();
  expect(stats().held_answers_bytes).toBeWithin(2_000_000, 2_100_000);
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

test("slow uploads from three networks don't keep out a fourth: the oldest of whoever has the most gives way, but never one that has come whole", async () => {
  let answer = () => {};
  const { handler, stats } = held(async (request) => { const n = (await request.text()).length; if (request.url.endsWith("/waits")) await new Promise<void>((ok) => (answer = ok)); return Response.json({ n }); }, { bodies: 900_000 });
  const send = async (ip: string, body: BodyInit, path = "x") => (await handler(new Request(`https://site.test/${path}`, { method: "POST", body, duplex: "half", headers: { "cf-connecting-ip": ip } } as RequestInit), {}, ctx)).status;
  const never = (bytes: number) => new ReadableStream({ start: (to) => to.enqueue(new Uint8Array(bytes)) });
  const whole = send("a", "x".repeat(150_000), "waits");
  await Bun.sleep(20);
  const slow = [send("b", never(140_000)), send("b", never(140_000)), send("c", never(140_000)), send("c", never(140_000)), send("a", never(140_000))];
  await Bun.sleep(50);
  expect(await send("d", "x".repeat(200_000))).toBe(200);
  expect(await Promise.race([Promise.any(slow), Bun.sleep(100)])).toBe(503);
  expect(stats().held_requests_bytes).toBeWithin(500_000, 800_000);
  answer();
  expect(await whole).toBe(200);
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

test("on the network too: what is too large gets the site's own words, once all of it was said: a proxy gives its own error for an answer that comes before", async () => {
  const it = site({ handler: async (request) => Response.json({ n: (await request.text()).length }), limits: { body: 500_000, refuse: (status) => Response.json({ no: status }, { status }) } });
  const wire = connect(it.server.port!, "127.0.0.1").setEncoding("utf8");
  let heard = "", early = "";
  wire.on("data", (words) => (heard += words)).on("error", (error) => (heard += error));
  const say = (n: number) => new Promise<void>((ok) => wire.write("x".repeat(n), () => ok()));
  const head = (length: number) => wire.write(`POST / HTTP/1.1\r\nhost: site.test\r\ncontent-length: ${length}\r\n\r\n`);
  try {
    head(3_000_000);
    for (let i = 0; i < 29; i++) await say(100_000);
    await Bun.sleep(100);
    early = heard;
    expect((await numbers(it))("held_requests_bytes")).toBe(0); // what is thrown away takes nobody's place
    await say(100_000);
    await until(() => heard.includes("}"));
    expect([early, heard.split("\r\n")[0], heard.split("\r\n\r\n")[1]]).toEqual(["", "HTTP/1.1 413 Payload Too Large", '{"no":413}']);
    heard = "";
    head(5000); // over the same connection, as a proxy does
    await say(5000);
    await until(() => heard.includes("}"));
    expect(heard).toEndWith('{"n":5000}');
  } finally {
    wire.destroy();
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

test("one that was dropped still counts until its connection has ended: past a number of these nobody else is dropped", async () => {
  const ended = new Set<Request>(), hurried: Request[] = [];
  const { handler, look } = held(async () => new Response("song", { headers: { "content-type": "audio/mpeg" } }), { files: 4, ending: 2 }, { ended: (r) => ended.has(r), hurry: (r) => void hurried.push(r) });
  const asked = ["a", "a", "b", "b", "c", "d", "e", "f"].map((ip) => from(ip));
  const ask = async (i: number) => (await handler(asked[i]!, {}, ctx)).status;
  const got = [];
  for (let i = 0; i < 7; i++) got.push(await ask(i));
  expect([got, hurried]).toEqual([[200, 200, 200, 200, 200, 200, 503], [asked[0]!, asked[2]!]]);
  ended.add(asked[0]!);
  look();
  expect([await ask(7), hurried.length]).toEqual([200, 3]);
  const later = performance.now() + 6000, clock = spyOn(performance, "now").mockReturnValue(later);
  look();
  clock.mockRestore();
  expect(hurried.slice(3)).toEqual([asked[2]!, asked[1]!]); // told again: with a little reading they had all their time back
});

test.each([["song", (n: (name: string) => number) => n("held_files")], ["list", (n: (name: string) => number) => Math.round(n("held_answers_bytes") / 8e6)]] as const)("a %s that nobody reads has its place only until others need it, and its connection ends then; who reads gets it whole", async (what, counted) => {
  const path = join(tmpdir(), `song-${crypto.randomUUID()}.mp3`);
  await Bun.write(path, new Uint8Array(20_000_000));
  const list = { words: "x".repeat(8_000_000) };
  const answers: Record<string, () => Response> = { song: () => new Response(Bun.file(path)), list: () => Response.json(list), other: () => Response.json({ ok: true }) };
  const it = site({ behindProxy: true, handler: async (request) => answers[new URL(request.url).pathname.slice(1)]!(), limits: { files: 6, answers: 50_000_000 } });
  const at = `http://127.0.0.1:${it.server.port}/`;
  const read = async (ip: string) => { const a = await fetch(`${at}${what}`, { headers: { "cf-connecting-ip": ip } }); return [a.status, (await a.arrayBuffer()).byteLength]; };
  const places = async (n: number) => { await until(async () => counted(await numbers(it)) === n); };
  const crowd = (ip: string) => deaf(it.server.port!, 8, `GET /${what} HTTP/1.1\r\nhost: x\r\ncf-connecting-ip: ${ip}\r\n\r\n`);
  const whole = [200, what === "song" ? 20_000_000 : JSON.stringify(list).length];
  const ends = [crowd("198.51.100.7")];
  try {
    await places(3); // half of all
    expect((await read("198.51.100.7"))[0]).toBe(503);
    expect(await read("198.51.100.8")).toEqual(whole);
    await places(3);
    ends.push(crowd("198.51.100.9"));
    await places(6);
    await until(() => it.server.pendingRequests === 6);
    expect(await read("198.51.100.8")).toEqual(whole);
    await until(() => it.server.pendingRequests === 5, 20_000); // told twice, if it read a little
    expect(await fetch(`${at}other`).then((r) => r.json())).toEqual({ ok: true });
    ends.forEach((end) => end());
    await places(0);
    for (let round = 0; round < 6; round++) { // what was read to its end gives its place back at once
      expect(await Promise.all([1, 2, 3].map(() => read("198.51.100.7")))).toEqual(Array(3).fill(whole));
      await Bun.sleep(80);
    }
    await places(0);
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
  const { db } = await freshDatabase("migrations");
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
