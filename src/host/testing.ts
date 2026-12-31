/** A real PostgreSQL for tests and for this machine: its programs come from npm, its data is in memory where the system has a folder for that. */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Database } from "./db";
import { migrate } from "./migrate";

const freePort = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => ok(port));
  });
});

export interface Server { url: (database: string) => string; stop(): Promise<void> }

/**
 * `bun test` ends without a word to anyone, and so does whatever is stopped halfway. This small program waits for that, however it comes, from before there is anything to clear away:
 * it stops the server, or what still makes its folder, and takes the folder away if it was only for this run. It does so also when it is asked to end together with the rest.
 */
const watch = (data: string, forThisRun: boolean) => {
  // Such a folder's name is nobody else's, so what names it is ours. It is not in this program's own words, or it would find itself.
  const find = forThisRun ? 'pgrep -f -- "$DATA"' : 'head -n 1 "$DATA/postmaster.pid" 2>/dev/null';
  const after = `trap '' TERM INT HUP; cat > /dev/null
    n=0; while [ $n -lt 100 ] && p=$(${find}) && [ -n "$p" ] && kill -QUIT $p 2>/dev/null; do n=$((n + 1)); sleep 0.1; done
    ${forThisRun ? 'rm -rf "$DATA"' : ""}`;
  const watcher = Bun.spawn(["sh", "-c", after], { env: { PATH: process.env.PATH, DATA: data }, stdin: "pipe", stdout: "ignore", stderr: "ignore", detached: true });
  watcher.unref();
  return watcher;
};

/** `folder`: where its data stays; without one, it goes when the server stops. `memory`: where that one is made. Never clear away another run's: a sandbox can't see whether that one still works. */
export async function startPostgres({ folder, port, memory = existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), connections = 200 }: { folder?: string; port?: number; memory?: string; connections?: number } = {}): Promise<Server> {
  const data = folder ?? mkdtempSync(join(memory, "postgres-"));
  const made = existsSync(join(data, "PG_VERSION"));
  if (folder) mkdirSync(folder, { recursive: true });
  const watcher = watch(data, !folder);
  const said: unknown[] = [], hear = (line: unknown) => void (said.push(line) > 5 && said.shift());
  const make = (port: number) => new EmbeddedPostgres({
    databaseDir: data, port, user: "postgres", password: "local", persistent: true, authMethod: "password",
    initdbFlags: ["--encoding=UTF8", "--locale=C"], // as CloudNativePG makes its databases
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "unix_socket_directories=", "-c", `max_connections=${connections}`, ...(folder ? [] : ["-c", "fsync=off", "-c", "full_page_writes=off"])],
    onLog: hear, onError: hear,
  });
  let at = port ?? (await freePort()), server = make(at);
  if (!made) await server.initialise();
  // Somebody else may have taken a free port since it was found: then another one.
  for (let tries = 1; ; tries++) {
    try {
      await server.start();
      break;
    } catch (error) {
      if (port || tries === 3) throw new Error(`PostgreSQL does not start: ${said.join(" ")}`, { cause: error });
      server = make((at = await freePort()));
    }
  }
  const stop = async () => {
    await server.stop();
    if (!folder) rmSync(data, { recursive: true, force: true, maxRetries: 5 });
    watcher.stdin.end(); // last: whatever ends this process before, somebody still clears away
  };
  return { url: (database) => `postgres://postgres:local@127.0.0.1:${at}/${database}`, stop };
}

/** The tests' own way into the tables, in plain SQL with `?` for each value: `prepare(sql).bind(…).first() | all() | run()`. The site itself has no such way. */
export class TestDatabase extends Database {
  prepare(sql: string, values: readonly unknown[] = []) {
    let n = 0;
    const all = async <T = Record<string, unknown>>() => {
      const { rows, rowCount } = await this.pool.query({ text: sql.replace(/'[^']*'|\?(\d*)/g, (whole, at?: string) => (at === undefined ? whole : `$${at || ++n}`)), values: [...values] });
      return { results: rows as T[], changes: rowCount ?? 0 };
    };
    return { bind: (...values: unknown[]) => this.prepare(sql, values), all, run: all, first: async <T = Record<string, unknown>>() => (await all<T>()).results[0] ?? null };
  }
}

let server: Promise<Server> | null = null;
const templates = new Map<string, Promise<string>>();
let made = 0;

async function admin(work: (db: Database) => Promise<unknown>) {
  const db = new Database((await server!).url("postgres"));
  try { await work(db); } finally { await db.close(); }
}

/** A new database for one test, with the tables of `folder`, copied from one that has them already. */
export async function freshDatabase(folder?: string): Promise<{ db: TestDatabase; url: string }> {
  const running = await (server ??= startPostgres());
  const name = `test_${process.pid}_${++made}`;
  if (folder && !templates.has(folder)) templates.set(folder, (async () => {
    const template = `${name}_template`;
    await admin((db) => db.pool.query(`CREATE DATABASE ${template}`));
    const db = new Database(running.url(template));
    await migrate(db, folder).finally(() => db.close());
    return template;
  })());
  const from = folder ? await templates.get(folder)! : "template1";
  await admin((db) => db.pool.query(`CREATE DATABASE ${name} TEMPLATE ${from}`));
  const url = running.url(name);
  return { db: new TestDatabase(url), url };
}

/**
 * As much of a Redis as the copies of the site need, for tests and for this machine: real connections, and Bun's own client on the other side. `TEST_REDIS_URL` names a real one to test with instead.
 * `stop` ends every connection at once and forgets everything, as a Redis without a disk does; `start` brings it back at the same address. `freeze`: it keeps its connections and says nothing; after it, it does all that it was asked meanwhile, also by those who have gone.
 */
export function startRedis(port = 0) {
  type Client = { write(data: string | Uint8Array): unknown; end(): unknown; data: { left: Buffer; hears: Set<string> } };
  const clients = new Set<Client>(), values = new Map<string, { value: string; until: number }>();
  const gone = new Set<Client>(); // while it was frozen
  let frozen = false;
  const text = (value: string | null) => (value === null ? "_\r\n" : `$${Buffer.byteLength(value)}\r\n${value}\r\n`), number = (n: number) => `:${n}\r\n`;
  const known = (key: string) => { const it = values.get(key); return it && it.until > Date.now() ? it : undefined; };
  const does: Record<string, (client: Client, ...given: string[]) => string> = {
    HELLO: () => `%1\r\n${text("proto")}${number(3)}`,
    PING: () => "+PONG\r\n",
    SUBSCRIBE: (client, channel) => (client.data.hears.add(channel!), `>3\r\n${text("subscribe")}${text(channel!)}${number(client.data.hears.size)}`),
    UNSUBSCRIBE: (client, channel) => (client.data.hears.delete(channel!), `>3\r\n${text("unsubscribe")}${text(channel!)}${number(client.data.hears.size)}`),
    PUBLISH: (_, channel, said) => {
      const all = [...clients].filter((c) => c.data.hears.has(channel!));
      for (const c of all) c.write(`>3\r\n${text("message")}${text(channel!)}${text(said!)}`);
      return number(all.length);
    },
    PUBSUB: (_, __, channel) => `*2\r\n${text(channel!)}${number([...clients].filter((c) => c.data.hears.has(channel!)).length)}`,
    INCR: (_, key) => { const n = Number(known(key!)?.value ?? 0) + 1; values.set(key!, { value: String(n), until: known(key!)?.until ?? Infinity }); return number(n); },
    EXPIRE: (_, key, seconds, only) => { const it = known(key!), sets = Boolean(it) && !(only === "NX" && it!.until < Infinity); if (sets) it!.until = Date.now() + Number(seconds) * 1000; return number(Number(sets)); },
    SET: (_, key, value, __, seconds, only) => (only === "NX" && known(key!) ? text(null) : (values.set(key!, { value: value!, until: seconds ? Date.now() + Number(seconds) * 1000 : Infinity }), "+OK\r\n")),
    DEL: (_, key) => number(Number(values.delete(key!))),
    GET: (_, key) => text(known(key!)?.value ?? null),
  };
  /** The commands that have come whole: each is a list of texts, with the length of each before it. */
  const read = (client: Client) => {
    for (;;) {
      const all = client.data.left, line = (from: number) => { const end = all.indexOf("\r\n", from); return end < 0 ? null : { n: Number(all.toString("latin1", from + 1, end)), after: end + 2 }; };
      const head = all.length ? line(0) : null, given: string[] = [];
      let at = head?.after ?? 0;
      for (let i = 0; head && i < head.n; i++) {
        const next = line(at);
        if (!next || all.length < next.after + next.n + 2) return;
        given.push(all.toString("utf8", next.after, next.after + next.n));
        at = next.after + next.n + 2;
      }
      if (!head) return;
      client.data.left = all.subarray(at);
      const [name = "", ...rest] = given, one = does[name.toUpperCase()];
      client.write(one ? one(client, ...rest) : `-ERR no ${name} here\r\n`);
    }
  };
  const listen = (at: number) => Bun.listen<Client["data"]>({
    hostname: "127.0.0.1", port: at,
    socket: {
      open(client) { client.data = { left: Buffer.alloc(0), hears: new Set() }; clients.add(client as Client); },
      data(client, data) { client.data.left = Buffer.concat([client.data.left, data]); if (!frozen) read(client as Client); },
      close(client) { if (!frozen) clients.delete(client as Client); else gone.add(client as Client); },
    },
  });
  let server = listen(port);
  const at = server.port;
  return {
    url: `redis://127.0.0.1:${at}`,
    stop() { server.stop(true); for (const client of clients) client.end(); clients.clear(); values.clear(); },
    start() { server = listen(at); },
    freeze(on: boolean) { frozen = on; if (on) return; for (const client of clients) read(client); for (const client of gone) clients.delete(client); gone.clear(); },
  };
}
