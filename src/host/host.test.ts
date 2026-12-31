import { afterEach, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { chmod, link, mkdtemp, rename, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { count, eq, gt, sql } from "drizzle-orm";
import { bigint, integer, pgTable, text } from "drizzle-orm/pg-core";
import { watchPages } from "../../scripts/local/pages";
import { Database, type Orm, list } from "./db";
import { Crowded, LiveHost, LiveObject, type LiveSocket, type LiveState, type Namespace, WebSocketPair, WebSocketRequestResponsePair, upgrade } from "./live";
import { migrate, missing } from "./migrate";
import { files, limiter, newest, serve } from "./serve";
import { TestDatabase, freshDatabase } from "./testing";

setDefaultTimeout(30_000);
const folder = () => mkdtemp(join(tmpdir(), "host-"));
const until = async (done: () => unknown | Promise<unknown>, ms = 8000) => {
  for (const end = Date.now() + ms; !(await done()); await Bun.sleep(10)) if (Date.now() > end) throw new Error(`waited ${ms} ms for ${done}`);
};

const t = pgTable("t", { id: integer().primaryKey(), big: bigint({ mode: "number" }), name: text() });

describe("the database", () => {
  test("reads and writes what a table says, with numbers as numbers, also in plain SQL", async () => {
    const { db } = await freshDatabase();
    await db.pool.query("CREATE TABLE t (id INT PRIMARY KEY, big BIGINT, name TEXT)");
    await db.write((orm) => orm.insert(t).values({ id: 1, big: 1_800_000_000_000, name: "a" }));
    await db.write((orm) => orm.insert(t).values([{ id: 2, big: 2, name: "b" }, { id: 3, big: null, name: "c" }]));
    expect(await db.read.select().from(t).where(eq(t.id, 1))).toEqual([{ id: 1, big: 1_800_000_000_000, name: "a" }]);
    expect(await db.read.select().from(t).where(eq(t.id, 9))).toEqual([]);
    expect(await db.read.select({ n: count(), s: sql<number>`sum(${t.big})`, now: sql<Date>`now()` }).from(t)).toEqual([{ n: 3, s: 1_800_000_000_002, now: expect.any(Date) }]);
    expect((await db.write((orm) => orm.execute(sql`SELECT count(*) AS n, sum(big) AS s FROM ${t} WHERE ${t.name} = ANY(${list(["a", "b"])}::text[])`))).rows).toEqual([{ n: 2, s: 1_800_000_000_002 }]);
    expect((await db.write((orm) => orm.update(t).set({ name: "z" }).where(gt(t.id, 1)))).rowCount).toBe(2);
    await expect((async () => db.read.select().from(t).where(eq(t.id, undefined as never)))()).rejects.toThrow(TypeError);
    // what somebody types is a value, wherever it stands
    const typed = "'; DROP TABLE t; --";
    await db.write((orm) => orm.update(t).set({ name: typed }).where(eq(t.name, "a")));
    expect(await db.read.select({ said: sql<string>`${typed}::text`, name: t.name }).from(t).where(sql`${t.name} = ${typed}`)).toEqual([{ said: typed, name: typed }]);
  });

  test("a table inside another question is asked by its own name, also where the outer one has a single table", async () => {
    const { db } = await freshDatabase();
    const other = pgTable("other", { id: integer().primaryKey(), of: integer() });
    await db.pool.query("CREATE TABLE t (id INT PRIMARY KEY, big BIGINT, name TEXT); CREATE TABLE other (id INT PRIMARY KEY, of INT); INSERT INTO t VALUES (1), (2); INSERT INTO other VALUES (7, 2)");
    const has = sql<boolean>`EXISTS (SELECT 1 FROM ${other} WHERE ${other.of} = ${t.id})`;
    expect(await db.read.select({ id: t.id, has }).from(t).orderBy(t.id)).toEqual([{ id: 1, has: false }, { id: 2, has: true }]);
    expect((await db.write((orm) => orm.update(t).set({ name: "x" }).returning({ id: t.id, has }))).sort((a, b) => a.id - b.id)).toEqual([{ id: 1, has: false }, { id: 2, has: true }]);
    expect(await db.write((orm) => orm.delete(t).where(eq(t.id, 2)).returning({ has }))).toEqual([{ has: true }]);
  });

  test("what is asked often answers each one with their own, and is refused if it would keep somebody's value for the next", async () => {
    const { db } = await freshDatabase();
    await db.pool.query("CREATE TABLE t (id INT PRIMARY KEY, big BIGINT, name TEXT); INSERT INTO t VALUES (1, 10, 'a'), (2, NULL, 'b')");
    const place = sql.placeholder;
    const one = (id: number) => db.often("one", (read) => read.select().from(t).where(eq(t.id, place("id"))), { id });
    expect(await Promise.all([one(1), one(2), one(1), one(3)])).toEqual([[{ id: 1, big: 10, name: "a" }], [{ id: 2, big: null, name: "b" }], [{ id: 1, big: 10, name: "a" }], []]);
    expect((await db.pool.query("SELECT count(*) AS n FROM pg_prepared_statements WHERE name = 'one'")).rows[0].n).toBeLessThanOrEqual(1);
    for (let i = 0; i < 2; i++) expect(() => db.often("wrong", (read) => read.select().from(t).where(eq(t.id, 1)))).toThrow("wrong: 1 of its values have no place");
    const add = (id: number) => db.write((orm) => db.often("add", (orm) => orm.insert(t).values({ id: place("id"), name: place("name") }), { id, name: `n${id}` }, orm));
    await Promise.all([add(5), add(6)]);
    await expect(db.write(async (orm) => { await db.often("add", (orm) => orm.insert(t).values({ id: place("id"), name: place("name") }), { id: 7, name: "x" }, orm); throw new Error("no"); })).rejects.toThrow("no");
    expect((await one(5))[0]!.name).toBe("n5");
    expect(await one(7)).toEqual([]);
  });

  test("a search is planned anew for each word, and what is asked by one key is not", async () => {
    const { url } = await freshDatabase();
    const db = new Database(url, { max: 1 }); // what PostgreSQL knows by name belongs to one connection
    await db.pool.query("CREATE TABLE t (id INT PRIMARY KEY, big BIGINT, name TEXT); INSERT INTO t SELECT n, n, 'many' FROM generate_series(1, 50) n; INSERT INTO t VALUES (51, 1, 'one')");
    const place = sql.placeholder, count = async (name: string) => (await db.search("called", (read) => read.select({ id: t.id }).from(t).where(eq(t.name, place("name"))), { name })).length;
    for (let i = 0; i < 8; i++) {
      expect([await count("many"), await count("one"), await count("none")]).toEqual([50, 1, 0]);
      await db.often("one", (read) => read.select().from(t).where(eq(t.id, place("id"))), { id: i });
    }
    expect((await db.pool.query("SELECT name FROM pg_prepared_statements")).rows).toEqual([{ name: "one" }]);
    expect(() => db.search("wrong", (read) => read.select().from(t).where(eq(t.name, "one")), {})).toThrow("wrong: 1 of its values have no place");
    await db.close();
  });

  test("a write is whole or not at all, also by a library that has Drizzle and begins one itself", async () => {
    const { db } = await freshDatabase();
    await db.pool.query("CREATE TABLE t (id INT PRIMARY KEY, big BIGINT, name TEXT)");
    for (const begin of [(work: (orm: Orm) => Promise<void>) => db.write(work), (work: (orm: Orm) => Promise<void>) => db.orm.transaction((orm) => work(orm as never))])
      await expect(begin(async (orm) => { for (const id of [1, 2, 1]) await orm.insert(t).values({ id }); })).rejects.toThrow("duplicate");
    expect(await db.read.select().from(t)).toEqual([]);
    await db.orm.transaction(async (orm) => void (await orm.insert(t).values({ id: 1 })));
    expect(await db.read.select({ n: count() }).from(t)).toEqual([{ n: 1 }]);
  });

  test("an error says nothing of what is in the database or was asked, also to a library that uses the pool or Drizzle itself", async () => {
    const { db } = await freshDatabase();
    const person = pgTable("person", { email: text().unique() });
    await db.pool.query("CREATE TABLE person (email TEXT UNIQUE); INSERT INTO person VALUES ('ana@example.com')");
    const again = "INSERT INTO person VALUES ('ana@example.com')", ana = { email: "ana@example.com" };
    for (const ask of [
      () => db.pool.query(again), async () => { const c = await db.pool.connect(); try { await c.query(again); } finally { c.release(); } },
      () => db.write((orm) => orm.insert(person).values(ana)), async () => db.orm.insert(person).values(ana), () => db.write((orm) => orm.execute(sql`INSERT INTO person VALUES (${ana.email})`)),
      async () => db.read.select({ no: sql`nothing_like_this(${ana.email})` }).from(person),
    ]) {
      const error = await ask().then(() => null, (e: Error) => e);
      expect(error?.message).toMatch(/duplicate|nothing_like_this/);
      expect(Bun.inspect(error)).not.toMatch(/Key|ana@example\.com(?!'\)")/); // but for this test's own lines, which Bun shows around the error
      expect(JSON.stringify({ ...error, message: error!.message, cause: error!.cause })).not.toContain("ana@");
    }
    expect(await db.write((orm) => orm.execute(sql`SELECT ${"a\0b"} AS said`)).then((r) => r.rows)).toEqual([{ said: "ab" }]);
  });

  test("writes come one after another, so many at once cannot pass a limit that each of them counts first", async () => {
    const { db } = await freshDatabase();
    await db.pool.query("CREATE TABLE t (id INT PRIMARY KEY, big BIGINT, name TEXT)");
    const added = await Promise.all(Array.from({ length: 40 }, (_, id) => db.write(async (orm) => {
      const [has] = await orm.select({ n: count() }).from(t);
      if (has!.n < 5) await orm.insert(t).values({ id });
      return has!.n < 5;
    })));
    expect(added.filter(Boolean).length).toBe(5);
    expect(await db.read.select({ n: count() }).from(t)).toEqual([{ n: 5 }]);
  });

  test("an error says what went wrong, and nothing of what people wrote: neither what is in the row nor a value that could not be read", async () => {
    const { db } = await freshDatabase(), secret = "ana@example.com";
    await db.pool.query("CREATE TABLE somebody (email TEXT UNIQUE CHECK (email <> 'x'), age INT NOT NULL)");
    await db.pool.query("INSERT INTO somebody VALUES ($1, 1)", [secret]);
    const person = pgTable("somebody", { email: text(), age: integer() });
    for (const [what, ask] of [
      ["duplicate key", () => db.write((orm) => orm.insert(person).values({ email: secret, age: 2 }))],
      ["null value in column \"age\"", () => db.write((orm) => orm.insert(person).values({ email: `b${secret}` }))],
      ["type integer", () => db.write((orm) => orm.update(person).set({ age: sql`email::int` }))],
      ["type date", () => db.pool.query("SELECT email::date FROM somebody")],
      ["type json", () => db.pool.query("SELECT ('{\"' || email)::json FROM somebody")],
      ["array literal", () => db.pool.query("SELECT email::int[] FROM somebody")],
      ["tsquery", () => db.pool.query("SELECT (email || ' & |')::tsquery FROM somebody")],
      ["regular expression", () => db.pool.query("SELECT 'a' ~ ('[' || email) FROM somebody")],
    ] as [string, () => Promise<unknown>][]) {
      const error = await ask().then(() => null, (error: Error) => error), all = [error?.message, error?.stack, ...Object.values(error ?? {})].join(" ");
      expect([error?.message, all.includes("ana@")]).toEqual([expect.stringContaining(what), false]);
    }
  });

  test("those who wait to write keep no connection, so whoever reads still gets one; none of the writes is lost", async () => {
    const { db: other, url } = await freshDatabase();
    const db = new Database(url, { max: 3, connectionTimeoutMillis: 1000 }), only = pgTable("t", { id: integer() });
    await db.pool.query("CREATE TABLE t (id INT)");
    let free = () => {};
    const busy = other.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(7015001)"); // another program writes
      await new Promise<void>((ok) => (free = ok));
    });
    await until(() => other.pool.idleCount === 0 && other.pool.totalCount === 1);
    await Bun.sleep(100);
    const add = (id: number) => db.write((orm) => orm.insert(only).values({ id })), count = () => db.read.select({ n: sql<number>`count(*)` }).from(only);
    const writes = Array.from({ length: 20 }, (_, i) => add(i));
    await Bun.sleep(100);
    expect(await count()).toEqual([{ n: 0 }]);
    free();
    await Promise.all([busy, ...writes]);
    expect((await db.read.select().from(only).orderBy(sql`ctid`)).map((r) => r.id)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    // One that fails stops none of those behind it.
    const [bad, good] = [db.write((orm) => orm.execute(sql`INSERT INTO nowhere VALUES (1)`)), add(99)];
    await expect(bad).rejects.toThrow();
    expect((await good).rowCount).toBe(1);
    await Promise.all([db.close(), other.close()]);
  });

  test("a connection that the database ends is an error for its query, and the next one works", async () => {
    const { db } = await freshDatabase();
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    await expect((async () => db.read.select({ end: sql`pg_terminate_backend(pg_backend_pid())` }).from(sql`(SELECT 1) AS one`))()).rejects.toThrow();
    await until(() => db.prepare("SELECT 1 AS one").first().then((r) => r?.one === 1, () => false));
    quiet.mockRestore();
  });

  describe("migrations", () => {
    const both = async () => {
      const { db } = await freshDatabase(), at = await folder();
      const put = (name: string, sql: string) => Bun.write(join(at, name), sql);
      const seen = async (part: string) => (await db.pool.query(`SELECT n FROM "${part}".t ORDER BY n`)).rows.map((r) => r.n);
      await put("0002_b.sql", "INSERT INTO t VALUES (2);");
      await put("0001_a.sql", "CREATE TABLE t (n INT); INSERT INTO t VALUES (1);");
      return { db, at, put, seen };
    };

    test("each file runs once in each part, in order, also when two run them at once and when a domain comes later", async () => {
      const { db, at, put, seen } = await both();
      const [first, second] = (await Promise.all([migrate(db, at, ["a.example"]), migrate(db, at, ["a.example"])])).sort((x, y) => y[0]!.files.length - x[0]!.files.length);
      expect(first).toEqual([{ part: "a.example", files: ["0001_a.sql", "0002_b.sql"] }, { part: null, files: ["0001_a.sql", "0002_b.sql"] }]);
      expect(second).toEqual([{ part: "a.example", files: [] }, { part: null, files: [] }]);
      // one written earlier that comes in later, as from another branch, runs too
      await put("0001_later.sql", "INSERT INTO t VALUES (3);");
      expect(await missing(db, at, ["a.example", "b.example"])).toEqual(["0001_later.sql", "a.example: 0001_later.sql", ...["0001_a.sql", "0001_later.sql", "0002_b.sql"].map((name) => `b.example: ${name}`)]);
      await migrate(db, at, ["a.example", "b.example"]);
      for (const part of ["public", "a.example", "b.example"]) expect(await seen(part)).toEqual([1, 2, 3]);
      expect(await missing(db, at, ["a.example", "b.example"])).toEqual([]);
    });

    test("one that fails in one part leaves nothing in any, and says which and where, and nothing of what is in the table", async () => {
      const { db, at, put, seen } = await both();
      await migrate(db, at, ["a.example"]);
      await db.pool.query('INSERT INTO public.t VALUES (77), (77)');
      await put("0003_c.sql", "INSERT INTO t VALUES (3); CREATE TABLE more (n INT); CREATE UNIQUE INDEX once ON t (n);");
      const error = await migrate(db, at, ["a.example", "new.example"]).then(() => null, (e: Error) => e);
      expect(error?.message).toContain("The main part, 0003_c.sql: could not create unique index");
      expect(Bun.inspect(error)).not.toContain("(77)");
      expect([await seen("a.example"), await seen("public")]).toEqual([[1, 2], [1, 2, 77, 77]]);
      expect((await db.pool.query("SELECT count(*) AS n FROM pg_tables WHERE tablename = 'more'")).rows).toEqual([{ n: 0 }]);
      expect((await db.pool.query("SELECT count(*) AS n FROM pg_namespace WHERE nspname = 'new.example'")).rows).toEqual([{ n: 0 }]);
      await db.pool.query("DELETE FROM public.t WHERE n = 77");
      await migrate(db, at, ["a.example"]);
      expect([await seen("a.example"), await seen("public")]).toEqual([[1, 2, 3], [1, 2, 3]]);
    });

    test("a file that ran and has another name now is refused, not run twice; the version before finds newer ones and goes on", async () => {
      const { db, at, put, seen } = await both();
      await migrate(db, at);
      await rename(join(at, "0002_b.sql"), join(at, "0003_b.sql"));
      await expect(migrate(db, at)).rejects.toThrow("0002_b.sql ran here");
      expect(await seen("public")).toEqual([1, 2]);
      await unlink(join(at, "0003_b.sql")); // as the version before it, which had only the first
      expect(await migrate(db, at)).toEqual([{ part: null, files: [] }]);
      expect(await missing(db, at)).toEqual([]);
      await put("0002_b.sql", "INSERT INTO t VALUES (2);");
      expect(await migrate(db, at)).toEqual([{ part: null, files: [] }]);
    });

    test("one that has to wait for a table lets everybody else through again and again, and runs once the table is free; if it never is, nothing changed", async () => {
      const { db, at, put, seen } = await both();
      const said = spyOn(console, "log").mockImplementation(() => {});
      await migrate(db, at);
      await put("0003_c.sql", "ALTER TABLE t ADD COLUMN more INT; INSERT INTO t VALUES (3);");
      const busy = await db.pool.connect();
      await busy.query("BEGIN; SELECT * FROM t");
      await expect(migrate(db, at, [], { wait: 50, most: 300 })).rejects.toThrow("0003_c.sql: canceling statement due to lock timeout");
      expect(await missing(db, at)).toEqual(["0003_c.sql"]);
      let done = false, slowest = 0;
      const running = migrate(db, at, [], { wait: 200, most: 30_000 }).then((ran) => (done = true, ran));
      for (const end = Date.now() + 1500; Date.now() < end; await Bun.sleep(5)) { const began = Date.now(); await seen("public"); slowest = Math.max(slowest, Date.now() - began); }
      expect(done).toBe(false);
      expect(slowest).toBeLessThan(1000); // never for as long as the table is taken
      expect(said).toHaveBeenCalled();
      await busy.query("COMMIT");
      busy.release();
      expect(await running).toEqual([{ part: null, files: ["0003_c.sql"] }]);
      expect(await seen("public")).toEqual([1, 2, 3]);
      said.mockRestore();
    });

    test("with the patience it has on the site, whoever reads a table that a migration waits for is held up for less than a second", async () => {
      const { db, at, put, seen } = await both(), said = spyOn(console, "log").mockImplementation(() => {});
      await migrate(db, at);
      await put("0003_c.sql", "ALTER TABLE t ADD COLUMN more INT;");
      const busy = await db.pool.connect();
      await busy.query("BEGIN; SELECT * FROM t");
      let slowest = 0;
      const running = migrate(db, at);
      for (const end = Date.now() + 1500; Date.now() < end; await Bun.sleep(5)) { const began = Date.now(); await seen("public"); slowest = Math.max(slowest, Date.now() - began); }
      await busy.query("COMMIT");
      busy.release();
      expect(await running).toEqual([{ part: null, files: ["0003_c.sql"] }]);
      expect(said).toHaveBeenCalled(); // it did have to wait
      expect(slowest).toBeLessThan(900);
      said.mockRestore();
    });
  });
});

/** Counts what it is told, and says it to everyone. */
class Counter extends LiveObject<{ made: string[] }> {
  private n = 0;
  constructor(ctx: LiveState, env: { made: string[] }) {
    super(ctx, env);
    env.made.push(ctx.id.name);
    this.n = ctx.storage.kv.get<number>("n") ?? 0;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  async add(by = 1) {
    this.ctx.storage.kv.put("n", (this.n += by));
    for (const ws of this.ctx.getWebSockets()) ws.send(String(this.n));
    return this.n;
  }
  async keep(value: unknown) { this.ctx.storage.kv.put("value", value); value && typeof value === "object" && Object.assign(value, { mine: true }); }
  async kept() { return this.ctx.storage.kv.get<any>("value"); }
  async ringIn(ms: number) { await this.ctx.storage.setAlarm(Date.now() + ms); }
  async away() { return this.ctx.away; }
  async clear() { await this.ctx.storage.deleteAll(); this.n = 0; }
  async keys(options?: object) { return [...(await this.ctx.storage.list(options)).keys()]; }
  async later(ms: number, by: number) { await Bun.sleep(ms); return this.add(by); }
  async fails() { throw new Error("on purpose"); }
  override async alarm() { await this.add(100); }
  override fetch(request: Request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ who: request.headers.get("x-who") });
    if (new URL(request.url).pathname === "/no") server.close(4001, "not here");
    else server.send(`hello ${server.deserializeAttachment().who}`);
    return upgrade(client);
  }
  override webSocketMessage(ws: LiveSocket, data: string) {
    if (data === "bye") return ws.close(4002, "as you wish");
    return void this.add(Number(data));
  }
  override webSocketClose() { this.ctx.storage.kv.put("left", (this.ctx.storage.kv.get<number>("left") ?? 0) + 1); }
}

const stops: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });

/** One process: its own objects over the same database. */
async function run(url: string, port = 0, most?: number) {
  const db = new TestDatabase(url);
  const live = new LiveHost(db, most);
  const env: { made: string[]; COUNTERS: Namespace<Counter> } = { made: [], COUNTERS: null as never };
  env.COUNTERS = live.namespace("counter", Counter, () => env);
  await live.start();
  const site = serve({
    handler: (request, { COUNTERS }) => {
      const { pathname, protocol } = new URL(request.url);
      if (pathname === "/proto") return new Response(protocol);
      if (pathname === "/broken") throw new Error("on purpose");
      if (pathname === "/slow") return COUNTERS.getByName("a").later(600, 5).then((n) => new Response(String(n)));
      const headers = new Headers(request.headers);
      headers.set("x-who", "Ana");
      return COUNTERS.getByName(pathname.slice(1)).fetch(new Request(request, { headers }));
    },
    env, live, port, hostname: "127.0.0.1", metricsPort: 0, behindProxy: true, ready: () => db.prepare("SELECT 1").first(),
  });
  let stopped: Promise<unknown> | null = null;
  const stop = () => (stopped ??= site.stop().then(() => db.close()));
  stops.push(stop);
  return { db, live, env, counters: env.COUNTERS, site, stop, at: `127.0.0.1:${site.server.port}`, metrics: () => fetch(`http://127.0.0.1:${site.metrics!.port}/metrics`).then((r) => r.text()) };
}
async function listen(url: string, ip = "local") {
  const heard: string[] = [];
  const ws = new WebSocket(url, { headers: { "cf-connecting-ip": ip } } as never);
  let closed: number | null = null;
  ws.onmessage = ({ data }) => heard.push(data);
  ws.onclose = ({ code }) => (closed = code);
  await new Promise((ok) => (ws.onopen = ws.onerror = ok));
  return { ws, heard, get closed() { return closed; } };
}

describe("live objects", () => {
  test("each name is one object, made once, and its methods answer when it is there", async () => {
    const { url } = await freshDatabase("migrations");
    const { counters, env } = await run(url);
    expect(await counters.getByName("a").away()).toBe(0);
    expect((await Promise.all(Array.from({ length: 20 }, () => counters.getByName("a").add()))).sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await counters.get(counters.idFromName("b")).add(5)).toBe(5);
    expect(env.made).toEqual(["a", "b"]);
    await expect(counters.getByName("a").fails()).rejects.toThrow("on purpose");
    const given = { x: 1 };
    await counters.getByName("a").keep(given);
    expect(given).toEqual({ x: 1 }); // what the object does with it stays there
    expect(await counters.getByName("a").kept()).toEqual({ x: 1 });
  });

  test("what an object keeps is there after a restart, and what it deleted is not", async () => {
    const { url } = await freshDatabase("migrations");
    const first = await run(url);
    await first.counters.getByName("a").add(7);
    await first.counters.getByName("a").keep({ z: [1, "ș\u0000", null], a: { deep: true } });
    await first.counters.getByName("gone").add(1);
    await first.live.save();
    await first.counters.getByName("gone").clear();
    await first.stop();
    const second = await run(url);
    expect(await second.counters.getByName("a").add(0)).toBe(7);
    expect(JSON.stringify(await second.counters.getByName("a").kept())).toBe('{"z":[1,"ș\\u0000",null],"a":{"deep":true}}');
    expect(await second.counters.getByName("gone").keys()).toEqual([]);
    expect(await second.counters.getByName("a").keys({ prefix: "va" })).toEqual(["value"]);
  });

  test("what is large is made only when it is saved or read, as it is then; one that cannot be made keeps nothing else from being saved", async () => {
    const { url } = await freshDatabase("migrations");
    const first = await run(url);
    const a = first.counters.getByName("a");
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    let made = 0;
    const now = { n: 0 };
    const cell = (first.live as any).cell("counter", { name: "a" });
    await first.counters.getByName("a").add(1);
    for (let i = 0; i < 100; i++) (now.n = i), cell.storage.kv.putLater("value", () => (made++, now));
    expect(made).toBe(0);
    await a.keys({ prefix: "n" });
    expect(made).toBe(0); // another key was asked for
    now.n = 100;
    await first.live.save();
    expect(made).toBe(1);
    cell.storage.kv.putLater("value", () => ({ n: 101 }));
    expect(await a.kept()).toEqual({ n: 101 });
    cell.storage.kv.putLater("gone", () => 1);
    expect(cell.storage.kv.delete("gone")).toBe(true);
    cell.storage.kv.putLater("over", () => 1);
    cell.storage.kv.put("over", 2);
    cell.storage.kv.putLater("broken", () => { throw new Error("on purpose"); });
    await first.counters.getByName("b").add(5);
    await first.stop();
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
    const second = await run(url);
    expect(await second.counters.getByName("a").kept()).toEqual({ n: 101 });
    expect((await second.counters.getByName("a").keys()).sort()).toEqual(["n", "over", "value"]);
    expect((second.live as any).cell("counter", { name: "a" }).storage.kv.get("over")).toBe(2);
    expect(await second.counters.getByName("b").add(0)).toBe(5);
  });

  test("an object that keeps nothing leaves the memory soon, however many are asked for; one that keeps something stays longer, and one with a socket for good", async () => {
    const { live, counters, at } = await run((await freshDatabase("migrations")).url);
    await counters.getByName("game").add(7);
    await listen(`ws://${at}/watched`);
    const before = Date.now(); // a busy machine may take seconds to ask for them all
    await Promise.all(Array.from({ length: 500 }, (_, n) => counters.getByName(`none ${n}`).kept()));
    expect(live.stats().live_objects).toBe(502);
    await live.save();
    live.sweep(before + 9000);
    expect(live.stats().live_objects).toBe(502);
    live.sweep(Date.now() + 11_000);
    expect(live.stats().live_objects).toBe(2);
    expect(live.stats().live_letters).toBe("7".length); // "game" keeps this alone
    live.sweep(Date.now() + 100_000);
    expect(live.stats()).toMatchObject({ live_objects: 1, live_letters: 0 }); // it is in the database
    expect(await counters.getByName("game").add(0)).toBe(7);
    expect(await counters.getByName("none 1").kept()).toBeUndefined();
  });

  test("when the memory is full, those that nobody uses leave it; once all are in use no other comes, and the ones there go on", async () => {
    const { url } = await freshDatabase("migrations");
    const { live, counters, at } = await run(url, 0, 1000);
    const names = Array.from({ length: 8 }, (_, n) => `game-${n}`);
    for (const name of names) await counters.getByName(name).keep("x".repeat(298)), await live.save();
    expect(live.letters).toBeLessThanOrEqual(1300); // one that is made here is weighed by the site: src/worker/room.ts
    for (const name of names) expect(await counters.getByName(name).kept()).toHaveLength(298); // each is read back
    expect(live.letters).toBeLessThanOrEqual(1300);
    const players = await Promise.all(names.slice(0, 3).map((name, i) => listen(`ws://${at}/${name}`, `198.51.100.${i}`)));
    await expect(counters.getByName("game-4").kept()).rejects.toThrow(Crowded);
    players[0]!.ws.send("5");
    await until(() => players[0]!.heard.includes("5"));
    await counters.getByName("game-0").clear();
    expect(await counters.getByName("game-5").kept()).toHaveLength(298);
    for (const { ws } of players) ws.close();
    // All at the same moment, when there is still room for each: only as many as fit are read.
    await until(() => live.stats().live_sockets === 0);
    await live.save();
    live.sweep(Date.now() + 100_000);
    expect(live.letters).toBe(0);
    const answers = await Promise.allSettled(names.slice(1).map((name) => counters.getByName(name).later(300, 0)));
    expect(answers.filter((a) => a.status === "fulfilled").length).toBe(3);
    expect(answers.flatMap((a) => (a.status === "rejected" ? [a.reason.constructor] : []))).toEqual(Array(4).fill(Crowded));
  });

  test("when somebody keeps so many open that others find no place, some of theirs close, first where nobody else is, and nothing in them is lost", async () => {
    const { url } = await freshDatabase("migrations");
    const { live, counters, at } = await run(url, 0, 1000);
    for (let n = 0; n < 5; n++) await counters.getByName(`game-${n}`).keep(`${n}`.repeat(298)), await live.save();
    const [other, hall, guest, greedy] = [await listen(`ws://${at}/game-0`, "198.51.100.1"), await listen(`ws://${at}/game-1`, "2001:db8:1:1::1"), await listen(`ws://${at}/game-1`, "198.51.100.2"), await listen(`ws://${at}/game-2`, "2001:db8:1:2::1")];
    for (let n = 3; n < 6; n++) await listen(`ws://${at}/game-2`, `2001:db8:1:${n}::1`); // many, but all of one network
    const come = () => counters.getByName("game-3").kept().catch((error) => error);
    expect(await come()).toBeInstanceOf(Crowded);
    await until(async () => (await come()) === "3".repeat(298));
    expect([other, hall, guest, greedy].map((one) => one.closed)).toEqual([null, null, null, 1013]);
    hall.ws.send("4");
    await until(() => guest.heard.includes("4"));
    other.ws.close();
    await until(async () => (await counters.getByName("game-2").kept().catch(() => null)) === "2".repeat(298));
  });

  test("what would come back as something else is refused", async () => {
    const { url } = await freshDatabase("migrations");
    const { counters } = await run(url);
    for (const odd of [new Map(), new Set(), new Date(), { at: Infinity }, { at: NaN }, [undefined], undefined, new Uint8Array(1)]) await expect(counters.getByName("a").keep(odd)).rejects.toThrow("Not kept");
    await counters.getByName("a").keep({ is: 1, not: undefined });
    expect(await counters.getByName("a").kept()).toEqual({ is: 1 });
  });

  test("an alarm rings, also in the next process, and one that was put off or taken away does not", async () => {
    const { url } = await freshDatabase("migrations");
    const first = await run(url);
    const a = first.counters.getByName("a");
    await a.ringIn(50);
    await until(async () => (await a.add(0)) === 100);
    await a.ringIn(100);
    await a.ringIn(3_600_000);
    await first.counters.getByName("b").ringIn(200);
    await first.counters.getByName("c").ringIn(100);
    await first.counters.getByName("c").clear();
    await first.stop();
    await Bun.sleep(300);
    const second = await run(url);
    await until(async () => (await second.counters.getByName("b").add(0)) === 100);
    expect(await second.counters.getByName("a").add(0)).toBe(100);
    expect(await second.counters.getByName("c").add(0)).toBe(0);
    await until(async () => (await second.db.prepare("SELECT name FROM live_alarm").all<{ name: string }>()).results.map((r) => r.name).join() === "a");
  });

  test("a second process waits for the first to stop, so an object is never in two", async () => {
    const { url } = await freshDatabase("migrations");
    const quiet = spyOn(console, "log").mockImplementation(() => {});
    const first = await run(url);
    let there = false;
    const second = run(url).then((r) => ((there = true), r));
    await first.counters.getByName("a").add(3);
    await Bun.sleep(700);
    expect(there).toBe(false);
    await first.stop();
    expect(await (await second).counters.getByName("a").add(0)).toBe(3);
    quiet.mockRestore();
  });

  test("the next process begins only once the last answer of the one before is given and saved, however slowly", async () => {
    const { url } = await freshDatabase("migrations");
    const quiet = spyOn(console, "log").mockImplementation(() => {});
    const first = await run(url);
    const real = first.db.transaction.bind(first.db);
    first.db.transaction = async (...given) => (await Bun.sleep(300), real(...given));
    const answer = fetch(`http://${first.at}/slow`).then((r) => r.text());
    await until(() => first.live.stats().live_objects === 1);
    const second = run(url).then(async ({ counters, db }) => ({ n: await counters.getByName("a").add(1), db })); // someone comes at once
    await first.stop();
    expect(await answer).toBe("5");
    const { n, db } = await second;
    expect(n).toBe(6);
    await expect(first.live.save()).resolves.toBeUndefined(); // it has nothing left to write
    await until(async () => (await db.prepare("SELECT value FROM live WHERE key = 'n'").first())?.value === "6");
    quiet.mockRestore();
  });

  test("a process that lost the lock writes nothing while another one holds it, and goes on when it has it again", async () => {
    const { url } = await freshDatabase("migrations");
    const { counters, live, db } = await run(url);
    const quiet = [spyOn(console, "error").mockImplementation(() => {}), spyOn(console, "log").mockImplementation(() => {})];
    await counters.getByName("a").add(1);
    await live.save();
    const kept = async () => (await db.prepare("SELECT value FROM live WHERE key = 'n'").first())?.value;
    const other = new Database(url, { max: 1 });
    const { rows: [holder] } = await other.pool.query("SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND objid = 7015003");
    const taken = other.pool.query("SELECT pg_advisory_lock(7015003)"); // next in line
    await until(async () => (await db.prepare("SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted").first())?.n === 1);
    await db.pool.query("SELECT pg_terminate_backend($1)", [holder!.pid]);
    await taken;
    expect(await counters.getByName("a").add(1)).toBe(2);
    await expect(live.save()).rejects.toThrow();
    await Bun.sleep(600);
    expect(await kept()).toBe("1");
    await other.close();
    await until(async () => (await kept()) === "2");
    for (const spy of quiet) spy.mockRestore();
  });

  test("the lock of a machine that died is let go within half a minute, not after the system's two hours, nor its quarter of an hour where an answer was on its way", async () => {
    const { live } = await run((await freshDatabase("migrations")).url);
    const asked = await (live as unknown as { guard: { query(sql: string): Promise<{ rows: unknown[] }> } }).guard.query("SELECT current_setting('tcp_keepalives_idle')::int + current_setting('tcp_keepalives_interval')::int * current_setting('tcp_keepalives_count')::int AS s, current_setting('tcp_user_timeout')::int / 1000 AS answer");
    expect(asked.rows).toEqual([{ s: 25, answer: 25 }]);
  });

  test("while the database is away an object goes on, and is saved when it is back", async () => {
    const { url } = await freshDatabase("migrations");
    const { counters, live, db } = await run(url);
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    await counters.getByName("a").add(1);
    await live.save();
    const real = db.transaction;
    db.transaction = () => Promise.reject(new Error("away"));
    expect(await counters.getByName("a").add(1)).toBe(2);
    await expect(live.save()).rejects.toThrow("away");
    db.transaction = real;
    await until(async () => (await db.prepare("SELECT value FROM live WHERE key = 'n'").first())?.value === "2");
    quiet.mockRestore();
  });

  test("very many large ones are saved in portions; when one portion fails it is tried again, and nobody else waits for it", async () => {
    const { url } = await freshDatabase("migrations");
    const { counters, live, db } = await run(url);
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    await counters.getByName("other").add(7);
    await live.save();
    live.sweep(Date.now() + 100_000);
    const real = db.transaction.bind(db);
    let calls = 0;
    db.transaction = async (...given) => { if (++calls === 2) throw (await Bun.sleep(300), new Error("away")); return real(...given); };
    const names = Array.from({ length: 10 }, (_, n) => `large ${n}`);
    for (const name of names) await counters.getByName(name).keep("x".repeat(1_000_000)), await counters.getByName(name).ringIn(3_600_000);
    const saved = live.save();
    await until(() => calls === 2);
    const from = performance.now();
    expect(await counters.getByName("other").add(0)).toBe(7); // read from the database meanwhile
    expect(performance.now() - from).toBeLessThan(250);
    expect(live.stats().live_unsaved_objects).toBeGreaterThan(4);
    await expect(saved).rejects.toThrow("away");
    await live.save();
    expect(calls).toBeWithin(4, 6);
    expect(await db.prepare("SELECT count(*) AS n, min(length(value)) AS least FROM live WHERE key = 'value'").first<object>()).toEqual({ n: 10, least: 1_000_002 });
    expect(await db.prepare("SELECT count(*) AS n FROM live_alarm").first<object>()).toEqual({ n: 10 });
    expect(live.stats().live_unsaved_objects).toBe(0);
    quiet.mockRestore();
  });

  test("an object can be given its state from outside before it is used", async () => {
    const { url } = await freshDatabase("migrations");
    const { counters, live } = await run(url);
    await live.seed("counter", "moved", { n: 41 }, Date.now() + 3_600_000);
    expect(await counters.getByName("moved").add()).toBe(42);
    await expect(live.seed("counter", "moved", { n: 1 })).rejects.toThrow("in use");
  });

  test("nothing reaches an object before what it does first is done", async () => {
    const { db } = await freshDatabase("migrations");
    class Slow extends LiveObject<null> {
      private word = "";
      constructor(ctx: LiveState, env: null) {
        super(ctx, env);
        void ctx.blockConcurrencyWhile(async () => { await Bun.sleep(50); this.word = (await ctx.storage.get<string>("word")) ?? "new"; });
      }
      async say() { return this.word; }
      async write(word: string) { await this.ctx.storage.put({ word }); return this.ctx.storage.get(["word", "none"]); }
    }
    const live = new LiveHost(db);
    const slow = live.namespace("slow", Slow, () => null);
    await live.start();
    stops.push(() => live.stop());
    expect(await Promise.all([slow.getByName("x").say(), slow.getByName("x").say()])).toEqual(["new", "new"]);
    expect(await slow.getByName("x").write("kept")).toEqual(new Map([["word", "kept"]]));
  });
});

describe("the server", () => {
  test("a socket says and hears, in order; pings cost the object nothing; each side can close with its own code", async () => {
    const { url } = await freshDatabase("migrations");
    const { at, counters, live } = await run(url);
    const [a, b] = [await listen(`ws://${at}/room`), await listen(`ws://${at}/room`)];
    await until(() => a.heard[0] === "hello Ana");
    for (let i = 0; i < 50; i++) a.ws.send("1");
    a.ws.send("ping");
    await until(() => a.heard.includes("pong") && b.heard.length === 51);
    expect(b.heard.slice(1)).toEqual(Array.from({ length: 50 }, (_, i) => String(i + 1)));
    expect(live.stats().live_sockets).toBe(2);
    a.ws.send("bye");
    await until(() => a.closed !== null);
    expect(a.closed).toBe(4002);
    b.ws.close();
    await until(async () => (await counters.getByName("room").keys({ prefix: "left" })).length === 1 && live.stats().live_sockets === 0);
    const no = await listen(`ws://${at}/no`);
    await until(() => no.closed !== null);
    expect(no.closed).toBe(4001);
  });

  test("a crowd that floods one object makes no other one wait", async () => {
    const { db } = await freshDatabase("migrations");
    class Slow extends LiveObject<null> {
      override fetch(_: Request) { const { 0: client, 1: server } = new WebSocketPair(); this.ctx.acceptWebSocket(server); return upgrade(client); }
      override webSocketMessage(ws: LiveSocket, data: string) {
        if (data === "heavy") for (const end = performance.now() + 2; performance.now() < end; );
        ws.send(data);
      }
    }
    const live = new LiveHost(db);
    const slow = live.namespace("slow", Slow, () => null);
    await live.start();
    const site = serve({ handler: (r) => slow.getByName(new URL(r.url).pathname).fetch(r), env: null, live, port: 0, hostname: "127.0.0.1" });
    stops.push(site.stop);
    const at = `ws://127.0.0.1:${site.server.port}`;
    const crowd = await Promise.all(Array.from({ length: 10 }, () => listen(`${at}/flooded`)));
    const one = await listen(`${at}/calm`);
    for (const { ws } of crowd) for (let i = 0; i < 60; i++) ws.send("heavy");
    const waits: number[] = [];
    for (let i = 1; i <= 10; i++) {
      const from = performance.now();
      one.ws.send("light");
      await until(() => one.heard.length === i);
      waits.push(performance.now() - from);
    }
    expect(Math.max(...waits)).toBeLessThan(400);
    expect(crowd.some((s) => s.heard.length < 60)).toBe(true); // they are still waiting for theirs
    await until(() => crowd.every((s) => s.heard.length === 60));
    for (let i = 0; i < 200; i++) crowd[0]!.ws.send("heavy"); // more at once than anyone may
    await until(() => crowd[0]!.closed !== null);
    expect([crowd[0]!.closed, crowd[1]!.closed]).toEqual([1013, null]);
  });

  test("when it stops, browsers are told to come again, and the next process goes on where it was", async () => {
    const { url } = await freshDatabase("migrations");
    const first = await run(url);
    const a = await listen(`ws://${first.at}/room`);
    a.ws.send("5");
    await until(() => a.heard.includes("5"));
    await first.stop();
    await until(() => a.closed !== null);
    expect(a.closed).toBe(1012);
    await Bun.sleep(300);
    const second = await run(url);
    expect(await second.counters.getByName("room").away()).toBeWithin(300, 3000);
    const again = await listen(`ws://${second.at}/room`);
    again.ws.send("1");
    await until(() => again.heard.includes("6"));
  });

  test("takes https from the proxy, says when it is well, hides its errors, and gives its numbers on another port", async () => {
    const { url } = await freshDatabase("migrations");
    const { at, metrics, db } = await run(url);
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    for (const said of ["https", "wss"]) expect(await (await fetch(`http://${at}/proto`, { headers: { "x-forwarded-proto": said } })).text()).toBe("https:");
    expect(await (await fetch(`http://${at}/proto`)).text()).toBe("http:");
    const broken = await fetch(`http://${at}/broken`);
    expect([broken.status, await broken.text()]).toEqual([500, "Something went wrong"]);
    expect((await fetch(`http://${at}/room`)).status).toBe(426);
    expect((await fetch(`http://${at}/healthz`)).status).toBe(200);
    expect((await fetch(`http://${at}/readyz`)).status).toBe(200);
    expect(await metrics()).toMatch(/live_sockets 0[\s\S]*http_requests_total\{code="5xx"\} 1/);
    const real = db.prepare;
    db.prepare = () => { throw new Error("away"); };
    expect((await fetch(`http://${at}/readyz`)).status).toBe(503);
    db.prepare = real;
    quiet.mockRestore();
  });

  test("answers only for its own addresses, and without a proxy takes nobody's word on where they are", async () => {
    const site = (more: object) => serve({ handler: (r) => new Response(r.headers.get("cf-connecting-ip")), env: null, port: 0, hostname: "127.0.0.1", ...more });
    const ask = (port: number | undefined, headers: Record<string, string>, path = "/") => fetch(`http://127.0.0.1:${port}${path}`, { headers });
    const direct = site({}), proxied = site({ behindProxy: true, hosts: ["quiz.example.org"] });
    stops.push(direct.stop, proxied.stop);
    expect(await (await ask(direct.server.port, { "cf-connecting-ip": "6.6.6.6" })).text()).toBe("127.0.0.1");
    expect(await (await ask(proxied.server.port, { "cf-connecting-ip": "6.6.6.6", host: "quiz.example.org" })).text()).toBe("6.6.6.6");
    expect((await ask(proxied.server.port, { host: "evil.example.org" })).status).toBe(421);
    expect((await ask(proxied.server.port, { host: "10.0.0.1:8080" }, "/healthz")).status).toBe(200); // Kubernetes asks by address
  });

  test("files come with the headers of _headers, and once known only their tag is checked", async () => {
    const at = await folder();
    await Bun.write(join(at, "_headers"), "/*\n  X-All: yes\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n");
    await Bun.write(join(at, "index.html"), "<p>home");
    await Bun.write(join(at, "offline.html"), "<p>away");
    await Bun.write(join(at, "assets/a b.js"), "1");
    const { fetch } = await files(at);
    const home = await fetch("https://x/");
    expect([home.status, await home.text(), home.headers.get("x-all"), home.headers.get("content-type")]).toEqual([200, "<p>home", "yes", "text/html;charset=utf-8"]);
    expect((await fetch("https://x/assets/a%20b.js")).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await (await fetch("https://x/offline")).text()).toBe("<p>away");
    for (const none of ["/_headers", "/none.js", "/../package.json", "/%2e%2e/package.json", "/assets", "/%"]) expect([none, (await fetch(`https://x${none}`)).status]).toEqual([none, 404]);
    expect((await fetch(new Request("https://x/", { headers: { "if-none-match": `W/${home.headers.get("etag")}` } }))).status).toBe(304);
    expect((await fetch(new Request("https://x/", { method: "POST" }))).status).toBe(405);
  });

  test("a file comes in the part that was asked for, small or large, and whole when that part is of an older version", async () => {
    const at = await folder(), song = new Uint8Array(200_000).map((_, i) => i % 251);
    await Bun.write(join(at, "song.mp3"), song);
    await Bun.write(join(at, "icon.svg"), song.subarray(0, 1000));
    const it = serve({ handler: (await files(at)).fetch, env: null, port: 0, hostname: "127.0.0.1" });
    stops.push(it.stop);
    const ask = async (path: string, headers: Record<string, string> = {}, method = "GET") => { const a = await fetch(`http://127.0.0.1:${it.server.port}/${path}`, { headers, method }); return { a, bytes: Buffer.from(await a.arrayBuffer()) }; };
    for (const [path, size] of [["song.mp3", 200_000], ["icon.svg", 1000]] as const) {
      const all = Buffer.from(song.subarray(0, size)), { a: whole, bytes } = await ask(path), tag = whole.headers.get("etag")!;
      expect([whole.status, whole.headers.get("content-length"), whole.headers.get("accept-ranges"), bytes.equals(all)]).toEqual([200, String(size), "bytes", true]);
      for (const [range, from, to] of [["0-1", 0, 1], [`${size / 2}-`, size / 2, size - 1], ["-50", size - 50, size - 1], [`${size - 5}-${size + 99}`, size - 5, size - 1]] as const) {
        const { a, bytes } = await ask(path, { range: `bytes=${range}`, "if-range": tag });
        expect([range, a.status, a.headers.get("content-range"), a.headers.get("content-type"), bytes.equals(all.subarray(from, to + 1))]).toEqual([range, 206, `bytes ${from}-${to}/${size}`, whole.headers.get("content-type"), true]);
      }
      for (const headers of [{ range: "bytes=5-9", "if-range": '"older"' }, { range: "bytes=0-1,5-9" }, { range: "bytes=-" }, { range: "bytes=9-5" }] as Record<string, string>[]) { const { a, bytes } = await ask(path, headers); expect([headers, a.status, bytes.equals(all)]).toEqual([headers, 200, true]); }
      for (const range of [`${size}-`, "-0"]) { const { a, bytes } = await ask(path, { range: `bytes=${range}` }); expect([range, a.status, a.headers.get("content-range"), bytes.length]).toEqual([range, 416, `bytes */${size}`, 0]); }
      expect([(await ask(path, {}, "HEAD")).a.status, (await ask(path, { "if-none-match": tag })).a.status]).toEqual([200, 304]);
    }
  });

  test("while the pages are built again, whoever opens one gets it whole; a package that another copy of the project touches is no change", async () => {
    const root = await folder(), page = join(root, "main.js"), part = join(root, "node_modules/part/index.js"), write = (n: number) => Bun.write(page, `import { part } from "part"; document.title = part + "version ${n}";`);
    await Bun.write(join(root, "index.html"), '<script type="module" src="/main.js"></script>');
    await Bun.write(join(root, "node_modules/part/package.json"), '{ "name": "part", "type": "module", "main": "index.js" }');
    await Bun.write(part, 'export const part = "a part, ";');
    await write(1);
    const pages = await watchPages(join(root, "pages"), { root, configFile: false, logLevel: "silent" });
    stops.push(() => pages.watcher.close());
    const changed = new Set<string>();
    pages.watcher.on("change", (file) => void changed.add(file));
    const { fetch } = await newest(pages.now);
    /** Opens the page as a browser does, then the script it names; says which version came. */
    const open = async () => {
      const home = await fetch("https://x/"), script = await fetch(new URL((await home.text()).match(/src="([^"]+)"/)?.[1] ?? "/none", "https://x"));
      return [home.status, script.status, (await script.text()).match(/version \d+/)?.[0]].join();
    };
    expect(await open()).toBe("200,200,version 1");

    await chmod(part, 0o644);
    await link(part, join(root, "another-copy.js"));
    const seen = new Set<string>();
    for (const n of [2, 3, 4]) {
      await write(n);
      await until(async () => (seen.add(await open()), seen.has(`200,200,version ${n}`)));
    }
    expect([[...seen], [...changed]]).toEqual([[1, 2, 3, 4].map((n) => `200,200,version ${n}`), [page]]);
  });

  test("a page opened just before the folder became another one still gets its files, and everyone after gets the new ones", async () => {
    const root = await folder(), now = join(root, "now");
    const lead = async (n: number) => {
      await Bun.write(join(root, `${n}/index.html`), `page ${n}`);
      await Bun.write(join(root, `${n}/only-${n}.js`), `script ${n}`);
      await symlink(String(n), `${now}.next`);
      await rename(`${now}.next`, now);
    };
    await lead(1);
    const { fetch } = await newest(now);
    const got = async (path: string) => { const answer = await fetch(`https://x${path}`); return answer.status === 200 ? answer.text() : answer.status; };
    expect(await Promise.all(["/", "/only-1.js", "/only-2.js"].map(got))).toEqual(["page 1", "script 1", 404]);
    await lead(2);
    // Many at once, just as it changes: nobody is sent back to the page before.
    expect(new Set(await Promise.all(Array.from({ length: 50 }, () => got("/"))))).toEqual(new Set(["page 2"]));
    expect(await Promise.all(["/only-1.js", "/only-2.js", "/none.js"].map(got))).toEqual(["script 1", "script 2", 404]);
    await lead(3);
    expect(await Promise.all(["/", "/only-2.js", "/only-1.js"].map(got))).toEqual(["page 3", "script 2", 404]);
  });

  test("a limit is for each key, and starts again after its time", async () => {
    const few = limiter({ limit: 2, period: 0.05 });
    const ask = async (key: string) => (await few.limit({ key })).success;
    expect([await ask("a"), await ask("a"), await ask("a"), await ask("b")]).toEqual([true, true, false, true]);
    await Bun.sleep(60);
    expect(await ask("a")).toBe(true);
  });
});

test("a room written for Cloudflare runs as it is", async () => {
  const at = await folder();
  await Bun.write(join(at, "room.js"), `import { DurableObject } from "cloudflare:workers";
    export class Room extends DurableObject { async fetch() { const pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1]); pair[1].send("in"); return new Response(null, { status: 101, webSocket: pair[0] }); } }`);
  await Bun.write(join(at, "run.js"), `import { Room } from "./room.js"; import { LiveObject, socketOf, LiveSocket } from "${import.meta.dir}/live.ts";
    const accepted = []; const answer = await new Room({ acceptWebSocket: (ws) => accepted.push(ws) }, {}).fetch();
    const plain = new Response("x", { status: 201 });
    console.log(JSON.stringify([answer.status, socketOf(answer) === accepted[0], accepted[0] instanceof LiveSocket, plain instanceof Response, plain.status, Response.json([1]).status, Room.prototype instanceof LiveObject]));`);
  const ran = Bun.spawnSync(["bun", "--preload", `${import.meta.dir}/workers.ts`, "run.js"], { cwd: at });
  expect([ran.stderr.toString(), ran.stdout.toString().trim()]).toEqual(["", "[101,true,true,true,201,200,true]"]);
});
