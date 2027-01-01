import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { Link, Unheard } from "./link";
import { Crowded, LiveHost, LiveObject, type LiveSocket, type LiveState, type Namespace, WebSocketPair, WebSocketRequestResponsePair, upgrade } from "./live";
import { atOnce, files, limiter, serve } from "./serve";
import { SHARES, deal, shareOf } from "./shares";
import { TestDatabase, freshDatabase, startRedis } from "./testing";

setDefaultTimeout(15_000);
const until = async (done: () => unknown | Promise<unknown>, ms = 10_000) => {
  for (const end = Date.now() + ms; !(await done()); await Bun.sleep(10)) if (Date.now() > end) throw new Error(`waited ${ms} ms for ${done}`);
};
const errors = spyOn(console, "error"), log = spyOn(console, "log"); // copies that stop and come back say so
const stops: (() => unknown)[] = [];
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); errors.mockClear(); });
afterAll(() => { errors.mockRestore(); log.mockRestore(); });

/** Counts what it is told, says it to everyone, and writes down each thing it was told: so one that was lost, or came twice, shows. */
class Counter extends LiveObject<{ made: string[] }> {
  private told: number[];
  constructor(ctx: LiveState, env: { made: string[] }) {
    super(ctx, env);
    env.made.push(ctx.id.name);
    this.told = ctx.storage.kv.get<number[]>("told") ?? [];
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  async add(n: number) {
    this.told.push(n);
    this.ctx.storage.kv.putLater("told", () => this.told);
    for (const ws of this.ctx.getWebSockets()) ws.send(`${this.told.length}`);
    return this.told.length;
  }
  async all() { return this.told; }
  async away() { return this.ctx.away; }
  async slow(ms: number, n: number) { await Bun.sleep(ms); return this.add(n); }
  async given(a?: string, b = "usual", c?: { x?: number }) { return [a ?? "none", b, c]; }
  async nothing() {}
  async full() { throw new Crowded(); }
  async wrong() { throw new Error("on purpose"); }
  async ringIn(ms: number) { await this.ctx.storage.setAlarm(Date.now() + ms); }
  override async alarm() { await this.add(-1); }
  override fetch(request: Request) {
    if (new URL(request.url).pathname === "/no") return new Response(null, { status: 503 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(`hello ${request.headers.get("cf-connecting-ip")}`);
    return upgrade(client);
  }
  override webSocketMessage(ws: LiveSocket, data: string) {
    if (data === "bye") return ws.close(4002, "as you wish");
    return void this.add(Number(data));
  }
  override webSocketClose() { this.ctx.storage.kv.put("left", (this.ctx.storage.kv.get<number>("left") ?? 0) + 1); }
  async left() { return this.ctx.storage.kv.get<number>("left") ?? 0; }
}

let names = 0;
/** A database and a Redis for copies of one site. */
async function place() {
  const { url } = await freshDatabase("migrations"), own = process.env.TEST_REDIS_URL ? null : startRedis(), name = `test-${process.pid}-${++names}`;
  if (own) stops.push(own.stop);
  return { url, redis: own!, at: process.env.TEST_REDIS_URL ?? own!.url, name };
}
type Place = Awaited<ReturnType<typeof place>>;
async function copy({ url, at, name }: Place) {
  const db = new TestDatabase(url, { max: 4 }), link = new Link(at, name), live = new LiveHost(db, undefined, link);
  await link.start();
  const env: { made: string[]; COUNTERS: Namespace<Counter> } = { made: [], COUNTERS: null as never };
  env.COUNTERS = live.namespace("counter", Counter, () => env);
  await live.start();
  const site = serve({
    handler: (request, { COUNTERS }) => COUNTERS.getByName(new URL(request.url).pathname.slice(1)).fetch(request).catch(() => new Response(null, { status: 503 })),
    env, live, port: 0, hostname: "127.0.0.1", behindProxy: true, linger: 50,
  });
  let stopped: Promise<unknown> | null = null;
  const stop = () => (stopped ??= site.stop().then(() => db.close()));
  stops.push(stop);
  return { db, link, live, env, counters: env.COUNTERS, stop, at: `127.0.0.1:${site.server.port}`, has: () => live.stats() as unknown as Record<string, number> };
}
type Copy = Awaited<ReturnType<typeof copy>>;
async function copies(n: number, where?: Place) {
  const at = where ?? (await place()), all: Copy[] = [];
  for (let i = 0; i < n; i++) all.push(await copy(at)), all[i]!.live.steadyFor = 0;
  await dealt(all);
  for (const { live } of all) live.steadyFor = 1e9; // from now on nothing moves by itself
  return all;
}
function startRedisFor() { const redis = startRedis(); stops.push(redis.stop); return redis; }
/** Every share is somewhere, and each copy has about as many. */
const dealt = (all: Copy[]) => until(() => all.reduce((n, c) => n + c.has().live_shares!, 0) === SHARES && all.every((c) => c.has().live_shares! >= Math.floor(SHARES / all.length) && c.has().live_copies === all.length));
/** The name of an object that is at this copy. */
const at = (c: Copy, from = 0) => { for (let i = from; ; i++) if (c.live.has("counter", `n${i}`)) return `n${i}`; };
async function listen(c: Copy, name: string, ip = "10.0.0.1") {
  const heard: string[] = [], ws = new WebSocket(`ws://${c.at}/${name}`, { headers: { "cf-connecting-ip": ip } } as never);
  let closed: number | null = null;
  ws.onmessage = ({ data }) => heard.push(data);
  ws.onclose = ({ code }) => (closed = code);
  await new Promise((ok) => (ws.onopen = ws.onerror = ok));
  return { ws, heard, get closed() { return closed; } };
}

describe("shares", () => {
  test("whoever has the fewest gets the next one: each goes to one copy, the counts end as even as they can, and all who see the same come to the same", () => {
    for (let round = 0; round < 200; round++) {
      const counts = new Map(Array.from({ length: 1 + (round % 5) }, (_, i) => [`c${i}`, Math.floor(Math.random() * 40)]));
      const free = Array.from({ length: Math.floor(Math.random() * SHARES) }, (_, i) => i), given = deal(free, counts);
      expect([...given.values()].flat().sort((a, b) => a - b)).toEqual(free);
      expect(deal(free, new Map([...counts].reverse()))).toEqual(given);
      const after = [...counts].map(([c, n]) => n + given.get(c)!.length), took = [...counts].filter(([c]) => given.get(c)!.length).map(([c, n]) => n + given.get(c)!.length);
      if (took.length) expect(Math.max(...took) - Math.min(...after)).toBeLessThanOrEqual(1); // nobody got one while another had fewer
    }
    expect(deal([1, 2], new Map())).toEqual(new Map());
  });

  test("an object's share stays the same in every version: two of them run beside each other while a new one goes online", () => {
    expect(["room\n482913", "vault\nclock", "online\nall"].map(shareOf)).toEqual([7, 24, 6]);
    const all = new Set(Array.from({ length: 5000 }, (_, i) => shareOf(`room\n${100_000 + i * 7}`)));
    expect(all.size).toBe(SHARES);
  });
});

describe("several copies", () => {
  test("each object is at one of them, and whoever asks any copy finds it: nothing is lost and nothing is told twice", async () => {
    const all = await copies(3), told = Array.from({ length: 600 }, (_, i) => i);
    await Promise.all(told.map((n) => all[n % 3]!.counters.getByName(`n${n % 20}`).add(n)));
    for (let i = 0; i < 20; i++) {
      const seen = await Promise.all(all.map((c) => c.counters.getByName(`n${i}`).all()));
      expect(seen[0]!.toSorted((a, b) => a - b)).toEqual(told.filter((n) => n % 20 === i));
      expect(seen[1]).toEqual(seen[0]!);
      expect(seen[2]).toEqual(seen[0]!);
    }
    expect(all.flatMap((c) => c.env.made).sort()).toEqual(Array.from({ length: 20 }, (_, i) => `n${i}`).sort()); // made once each
    expect(all.every((c) => c.env.made.length)).toBe(true);
  });

  test("what an object is given and gives back is the same from another copy: what was left out, nothing at all, and errors by their kind", async () => {
    const [a, b] = await copies(2), there = a!.counters.getByName(at(b!)), here = b!.counters.getByName(at(b!));
    for (const counter of [there, here]) {
      expect(await counter.given()).toStrictEqual(["none", "usual", undefined]);
      expect(await counter.given(undefined, undefined, { x: undefined })).toStrictEqual(["none", "usual", { x: undefined }]); // the field is there: put over another one, it takes that one's away
      expect(await counter.given("\0", "\0\0b", { x: 1 })).toStrictEqual(["\0", "\0\0b", { x: 1 }]); // nobody can write our way to say so
      await expect(counter.given(new Map() as never)).rejects.toThrow("Not for another copy");
      expect(await counter.given("ș\n\"", "b", { x: 1 })).toEqual(["ș\n\"", "b", { x: 1 }]);
      expect(await counter.nothing()).toBeUndefined();
      await expect(counter.full()).rejects.toBeInstanceOf(Crowded);
      await expect(counter.wrong()).rejects.toThrow("on purpose");
    }
  });

  test("browsers at any copy are in the same place: all hear the same, in order; pings, closing and being closed work from afar too", async () => {
    const all = await copies(3), name = at(all[0]!);
    const ears = await Promise.all(all.map((c, i) => listen(c, name, `10.0.0.${i}`)));
    await until(() => ears.every((e) => e.heard.length));
    expect(ears.map((e) => e.heard[0])).toEqual(["hello 10.0.0.0", "hello 10.0.0.1", "hello 10.0.0.2"]);
    for (let n = 0; n < 90; n++) ears[n % 3]!.ws.send(String(n));
    await until(() => ears.every((e) => e.heard.length === 91));
    for (const { heard } of ears) expect(heard.slice(1)).toEqual(Array.from({ length: 90 }, (_, i) => String(i + 1)));
    const told = await all[1]!.counters.getByName(name).all();
    for (let i = 0; i < 3; i++) expect(told.filter((n) => n % 3 === i)).toEqual(Array.from({ length: 30 }, (_, k) => 3 * k + i)); // what each said, in its order
    ears[2]!.ws.send("ping");
    await until(() => ears[2]!.heard.at(-1) === "pong");
    ears[1]!.ws.send("bye");
    await until(() => ears[1]!.closed);
    expect(ears[1]!.closed).toBe(4002);
    ears[2]!.ws.close();
    await until(async () => (await all[0]!.counters.getByName(name).left()) === 2);
    expect(all.map((c) => c.has()).map((s) => [s.live_sockets_at_other_copies, s.live_sockets_of_other_copies])).toEqual([[0, 0], [0, 0], [0, 0]]);
    const refused = await listen(all[1]!, "no");
    await until(() => refused.closed);
    expect([1002, 1006]).toContain(refused.closed!); // not let in
  });

  test("one stops while everybody goes on: its objects are at the others at once with all they had, their time is given back, alarms ring once, and browsers are told to come again", async () => {
    const all = await copies(3), [a, b, c] = all as [Copy, Copy, Copy], name = at(a), rings = at(a, 1000), told: number[] = [];
    await b.counters.getByName(rings).ringIn(1500);
    const ears = [await listen(a, at(b)), await listen(b, name), await listen(b, at(c))];
    let going = true, slowest = 0, n = 0;
    const asking = Array.from({ length: 6 }, async (_, i) => {
      for (; going; await Bun.sleep(1)) {
        const next = n++, from = Date.now();
        await [b, c][i % 2]!.counters.getByName(`n${next % 40}`).add(next);
        told.push(next);
        slowest = Math.max(slowest, Date.now() - from);
      }
    });
    try {
      await Bun.sleep(300);
      const slow = b.counters.getByName(name).slow(400, 1e6); // under way when its copy is told to stop
      await Bun.sleep(50);
      await a.stop();
      await slow;
      await Bun.sleep(300);
    } finally {
      going = false;
    }
    await Promise.all(asking);
    await dealt([b, c]);
    const seen = (await Promise.all(Array.from({ length: 40 }, (_, i) => c.counters.getByName(`n${i}`).all()))).flat();
    expect(seen.filter((x) => x >= 0).sort((x, y) => x - y)).toEqual([...told, 1e6].sort((x, y) => x - y));
    expect(slowest).toBeLessThan(3000);
    expect(ears.map((e) => e.closed)).toEqual([1012, 1012, null]);
    const away = await b.counters.getByName(name).away();
    expect(away).toBeGreaterThan(0);
    expect(away).toBeLessThan(3000);
    expect(await c.counters.getByName(at(c)).away()).toBeLessThan(3000);
    await until(async () => (await b.counters.getByName(rings).all()).length);
    await Bun.sleep(200);
    expect(await b.counters.getByName(rings).all()).toEqual([-1]);
  });

  for (const silent of [false, true]) test(`one that is killed says no goodbye${silent ? ", and with its whole server gone it still seems to listen" : ""}: the others have its objects a moment later, as they were last saved, and its browsers' places are free`, async () => {
    const where = await place(), [b, c] = (await copies(2, where)) as [Copy, Copy];
    const killed = Bun.spawn(["bun", "-e", `
      import { Database } from "${import.meta.dir}/db"; import { Link } from "${import.meta.dir}/link"; import { LiveHost, LiveObject, LiveSocket, WebSocketPair, upgrade, socketOf } from "${import.meta.dir}/live"; import { shareOf } from "${import.meta.dir}/shares";
      const link = new Link(${JSON.stringify(where.at)}, ${JSON.stringify(where.name)}), live = new LiveHost(new Database(${JSON.stringify(where.url)}, { max: 4 }), undefined, link);
      class Counter extends LiveObject { told = this.ctx.storage.kv.get("told") ?? []; async add(n) { this.told.push(n); this.ctx.storage.kv.put("told", this.told); return this.told.length; } async all() { return this.told; }
        fetch() { const { 0: client, 1: server } = new WebSocketPair(); this.ctx.acceptWebSocket(server); return upgrade(client); } }
      const counters = live.namespace("counter", Counter, () => null); await link.start(); await live.start();
      while (live.stats().live_shares < 30) await Bun.sleep(20);
      let i = 0; while (!live.has("counter", "n" + i)) i++;
      await counters.getByName("n" + i).add(7); await live.save();
      const there = await counters.getByName(${JSON.stringify(at(b))}).fetch(new Request("http://x/", { headers: { "cf-connecting-ip": "10.0.0.9" } })); socketOf(there).opened({ send() {}, close() {} });
      console.log(i); setInterval(() => {}, 1000);`], { stdout: "pipe", stderr: "inherit" });
    stops.push(() => killed.kill("SIGKILL"));
    for (const { live } of [b, c]) live.steadyFor = 0;
    const reader = killed.stdout.getReader(), name = `n${new TextDecoder().decode((await reader.read()).value).trim()}`;
    for (const { live } of [b, c]) live.steadyFor = 1e9;
    expect(b.has().live_sockets_of_other_copies! + c.has().live_sockets_of_other_copies!).toBe(1);
    const ear = await listen(b, name);
    expect(await c.counters.getByName(name).all()).toEqual([7]);
    if (silent) for (const { live, link } of [b, c]) (live.graceFor = 700), (link.lives = async () => true);
    const from = Date.now();
    killed.kill("SIGKILL");
    await killed.exited;
    expect(await c.counters.getByName(name).add(8)).toBe(2);
    expect(Date.now() - from).toBeLessThan(4000);
    await until(() => ear.closed, 4000);
    expect(ear.closed).toBe(1012);
    await until(() => b.has().live_sockets_of_other_copies! + c.has().live_sockets_of_other_copies! === 0);
    await dealt([b, c]);
  });

  test("one that loses its connection to the database keeps its objects and goes on: nobody takes them meanwhile, and all of it is saved", async () => {
    const [a, b] = (await copies(2)) as [Copy, Copy], name = at(a);
    await b.counters.getByName(name).add(1);
    const ear = await listen(b, name);
    await b.db.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [`quiz copy ${a.link.me}`]);
    expect(await b.counters.getByName(name).add(2)).toBe(2);
    await until(async () => (await b.db.prepare("SELECT value FROM live WHERE name = ? AND key = 'told'").bind(name).first<{ value: string }>())?.value === "[1,2]");
    expect([ear.closed, a.env.made.filter((n) => n === name).length, b.env.made.includes(name)]).toEqual([null, 1, false]);
    await dealt([a, b]);
  });

  test("one that is away from the database for long loses its objects to another copy, and never writes over what that one keeps", async () => {
    const [a, b] = (await copies(2)) as [Copy, Copy], name = at(a);
    b.live.graceFor = 300;
    await a.counters.getByName(name).add(1);
    await a.live.save();
    const ear = await listen(a, name), { pool } = a.db, connect = pool.connect.bind(pool);
    pool.connect = (() => Promise.reject(new Error("no way there"))) as never;
    await b.db.pool.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [`quiz copy ${a.link.me}`]);
    await a.counters.getByName(name).add(2); // it goes on in its memory, and cannot save this
    await until(() => ear.closed);
    expect(ear.closed).toBe(1012);
    expect(await b.counters.getByName(name).add(3)).toBe(2);
    expect(await a.counters.getByName(name).all()).toEqual([1, 3]); // it asks the other one now
    pool.connect = connect;
    await until(async () => (await b.db.prepare("SELECT count(*) AS n FROM pg_stat_activity WHERE application_name LIKE 'quiz copy %'").first<{ n: number }>())!.n === 2);
    await a.live.save();
    await b.live.save();
    expect((await b.db.prepare("SELECT value FROM live WHERE name = ? AND key = 'told'").bind(name).first<{ value: string }>())?.value).toBe("[1,3]");
  });

  test("Redis stops: each copy goes on with what it has, nothing is lost, and whoever is at the wrong copy is told at once to try again; when it is back all is as before", async () => {
    const where = await place(), [a, b] = (await copies(2, where)) as [Copy, Copy], name = at(a);
    if (!where.redis) return; // a real one is not ours to stop
    const [here, there] = [await listen(a, name), await listen(b, name)];
    await b.counters.getByName(name).add(1);
    where.redis.stop();
    await until(() => there.closed);
    expect([here.closed, there.closed]).toEqual([null, 1012]);
    const from = Date.now();
    expect(await a.counters.getByName(name).add(2)).toBe(2);
    await expect(b.counters.getByName(name).add(3)).rejects.toThrow("another copy");
    expect(Date.now() - from).toBeLessThan(500);
    await until(() => here.heard.at(-1) === "2");
    expect([a, b].map((c) => c.has().live_link_up)).toEqual([0, 0]);
    where.redis.start();
    await until(() => [a, b].every((c) => c.has().live_link_up));
    await until(() => b.counters.getByName(name).all().then(() => true, () => false)); // what is asked in the very moment they come back may still end
    expect(await b.counters.getByName(name).add(4)).toBe(3);
    const again = await listen(b, name);
    await a.counters.getByName(name).add(5);
    await until(() => again.heard.at(-1) === "4" && here.heard.at(-1) === "4");
    expect(await b.counters.getByName(name).all()).toEqual([1, 2, 4, 5]);
  });

  test("a copy that stops answers all it heard, and whatever it did not hear may be asked of the next one: nobody is left with a question that Redis passed on to nobody", async () => {
    const { url } = startRedisFor(), asks = new Link(url), ends = { answered: 0, unheard: 0, other: 0 };
    await asks.start();
    for (let round = 0; round < 20; round++) {
      const stops = new Link(url), done = new Set<number>();
      stops.on.call = (from, _, n: number) => (done.add(n), stops.answer(from, n, 0));
      await stops.start();
      await asks.heardAll(); // its greeting, which ends whatever was asked before it
      const all: Promise<unknown>[] = [];
      let on = true;
      const asking = (async () => { for (; on; await new Promise((ok) => setImmediate(ok))) all.push(asks.ask(stops.me, "call", "", []).then(() => ends.answered++, (error) => (error instanceof Unheard ? ends.unheard++ : ends.other++))); })();
      await Bun.sleep(5);
      await stops.close();
      await Bun.sleep(5);
      on = false;
      await asking;
      await asks.heardAll();
      asks.gone(stops.me); // as src/host/live.ts does when it sees that a copy is gone
      await Promise.all(all);
    }
    await asks.close();
    expect(ends.other).toBe(0);
    expect(Math.min(ends.answered, ends.unheard)).toBeGreaterThan(0);
  });

  test("a Redis that keeps its connections and says nothing counts as gone after some seconds, and nobody waits for it: neither a visitor nor a limit", async () => {
    const where = await place(), [a, b] = (await copies(2, where)) as [Copy, Copy];
    if (!where.redis) return;
    const few = limiter({ limit: 2, period: 60 }, { name: "few", link: a.link }), there = await listen(b, at(a));
    const often = [a, b].map(({ link }) => limiter({ limit: 2, period: 1 }, { name: "often", link }));
    where.redis.freeze(true);
    const from = Date.now();
    expect(await few.limit({ key: "x" })).toEqual({ success: true });
    await often[0]!.limit({ key: "x" }); // it is counted once Redis goes on, when whoever asked has long gone
    expect(Date.now() - from).toBeLessThan(1000);
    await until(() => there.closed);
    expect(there.closed).toBe(1012);
    where.redis.freeze(false);
    await until(() => [a, b].every((c) => c.has().live_link_up));
    expect(await b.counters.getByName(at(a)).add(1)).toBe(1);
    for (let i = 0; i < 3; i++) await often[1]!.limit({ key: "x" });
    await Bun.sleep(1100);
    expect(await often[1]!.limit({ key: "x" })).toEqual({ success: true }); // and forgotten as any other
  });

  test("a limit is one for all copies, for each key and each limit by itself; while Redis is away each copy counts alone", async () => {
    const where = await place(), links = [new Link(where.at, where.name), new Link(where.at, where.name), new Link(where.at, where.name)];
    for (const link of links) await link.start(), stops.push(() => link.close());
    const [few, other] = ["few", "other"].map((name) => links.map((link) => limiter({ limit: 10, period: 1 }, { name, link })));
    const ask = async (key: string, by = few!) => (await Promise.all(Array.from({ length: 45 }, (_, i) => by[i % 3]!.limit({ key })))).filter((said) => said.success).length;
    expect(await Promise.all([ask("a"), ask("b"), ask("a", other)])).toEqual([10, 10, 10]);
    await Bun.sleep(1100);
    expect(await ask("a")).toBe(10);
    if (!where.redis) return;
    where.redis.stop();
    await until(() => links.every((link) => !link.up));
    expect(await ask("a")).toBe(30);
  });

  test("so many at the same moment are one number for all copies too: all places or none, free again when it is over or when whoever had them died; while Redis is away each copy counts alone", async () => {
    const where = await place(), links = [new Link(where.at, where.name), new Link(where.at, where.name), new Link(where.at, where.name)];
    for (const link of links) await link.start(), stops.push(() => link.close());
    const gates = links.map((link) => atOnce(1, { name: "work", link })), ask = async (n: number, of: (i: number) => [string, number][]) => (await Promise.all(Array.from({ length: n }, (_, i) => gates[i % 3]!(of(i))))).filter((over) => over !== null);
    const one = await ask(12, () => [["ana", 1], ["house", 8]]), many = await ask(30, (i) => [[`p${i}`, 1], ["house", 8]]);
    expect([one.length, many.length, (await ask(3, () => [["dan", 1], ["other", 8]])).length]).toEqual([1, 7, 1]);
    for (const over of [...one, ...many]) over();
    await Bun.sleep(50);
    // Those who were refused hold no place of their own either.
    const again = await ask(8, (i) => [[`p${29 - i}`, 1], ["house", 8]]);
    expect([again.length, (await ask(6, () => [["ana", 1], ["house", 8]])).length]).toEqual([8, 0]);
    await Bun.sleep(1100); // these copies died
    const after = links.map((link) => atOnce(1, { name: "work", link }));
    expect((await Promise.all(Array.from({ length: 30 }, (_, i) => after[i % 3]!([[`p${i}`, 1], ["house", 8]])))).filter((over) => over).length).toBe(8);
    if (!where.redis) return;
    where.redis.stop();
    await until(() => links.every((link) => !link.up));
    expect((await ask(12, () => [["eva", 1]])).length).toBe(3);
  });

  test("a copy that comes later gets some of what is quiet, never an object where somebody is connected", async () => {
    const where = await place(), a = await copy(where), first = Array.from({ length: 3000 }, (_, i) => `n${i}`).filter((name) => shareOf(`counter\n${name}`) < 6).slice(0, 12); // in those that would go first
    const ears = await Promise.all(first.map((name) => listen(a, name)));
    await a.counters.getByName("n5").add(5);
    expect(a.has().live_shares).toBe(SHARES);
    const b = await copy(where);
    await Bun.sleep(300);
    expect(b.has().live_shares).toBe(0); // not at once: while a new version comes they would move twice
    a.live.steadyFor = 0;
    await dealt([a, b]);
    expect(ears.map((e) => e.closed)).toEqual(first.map(() => null));
    expect(first.every((name) => a.live.has("counter", name))).toBe(true);
    expect(await b.counters.getByName("n5").all()).toEqual([5]);
  });

  test("a version that has all objects alone, as every one before this, and copies that share them never run together: whoever comes second waits", async () => {
    const where = await place(), alone = async () => {
      const db = new TestDatabase(where.url), live = new LiveHost(db), counters = live.namespace("counter", Counter, () => ({ made: [] }));
      let on = false;
      const start = live.start().then(() => (on = true));
      return { counters, start, get on() { return on; }, stop: () => live.stop().then(() => db.close()) };
    };
    const before = await alone();
    await before.start;
    await before.counters.getByName("x").add(1);
    const coming = copy(where);
    let there = false;
    void coming.then(() => (there = true));
    await Bun.sleep(700);
    expect(there).toBe(false);
    await before.stop();
    const next = await coming;
    expect(await next.counters.getByName("x").add(2)).toBe(2);
    expect(await next.counters.getByName("x").away()).toBeGreaterThan(0);
    const back = await alone();
    await Bun.sleep(700);
    expect(back.on).toBe(false);
    await next.stop();
    await back.start;
    expect(await back.counters.getByName("x").all()).toEqual([1, 2]);
    await back.stop();
  });

  test("while a new version comes, a page of either one finds its files at both, as they are and with the same headers; what neither has is not there", async () => {
    const where = await place(), site = async (name: string) => {
      const folder = await mkdtemp(join(tmpdir(), "version-")), link = new Link(where.at, where.name);
      await Bun.write(join(folder, "_headers"), "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
      await Bun.write(join(folder, "index.html"), `<script src="/assets/${name}.js"></script>`);
      await Bun.write(join(folder, `assets/${name}.js`), `say("${name}, ș")`);
      await Bun.write(join(folder, `assets/${name}.woff2`), new Uint8Array([0, 255, 13, 10, 128]));
      await link.start(), stops.push(() => link.close());
      const own = await files(folder, link);
      return { link, get: async (at: string) => { const answer = await own.fetch(new URL(at, "http://site.test")); return { status: answer.status, type: answer.headers.get("content-type"), kept: answer.headers.get("cache-control"), body: [...new Uint8Array(await answer.arrayBuffer())] }; } };
    };
    const [old, next] = [await site("old"), await site("new")];
    await until(async () => (await old.get("/assets/new.woff2")).status === 200 && (await next.get("/assets/old.woff2")).status === 200);
    for (const file of ["old.js", "new.js", "old.woff2", "new.woff2"]) {
      const [a, b] = [await old.get(`/assets/${file}`), await next.get(`/assets/${file}`)];
      expect(a).toEqual(b);
      expect(a).toMatchObject({ status: 200, kept: "public, max-age=31536000, immutable" });
    }
    expect((await old.get("/assets/none.js")).status).toBe(404);
    expect(new TextDecoder().decode(new Uint8Array((await old.get("/")).body))).toContain("old.js"); // each keeps its own pages
    if (!where.redis) return;
    where.redis.stop();
    await until(() => !old.link.up);
    expect((await old.get("/assets/new.js")).status).toBe(404);
    where.redis.start();
    await until(async () => (await old.get("/assets/new.js")).status === 200); // each lends its own again
  });

  test("what every copy answers for itself is asked of all, and one that fails is left out", async () => {
    const all = await copies(3);
    all.forEach(({ live }, i) => live.onAll("who", (more: string) => { if (i === 2 && more === "!") throw new Error("on purpose"); return `${i}${more}`; }));
    expect((await all[1]!.live.askAll<string>("who", "x")).sort()).toEqual(["0x", "1x", "2x"]);
    expect((await all[1]!.live.askAll<string>("who", "!")).sort()).toEqual(["0!", "1!"]);
  });
});
