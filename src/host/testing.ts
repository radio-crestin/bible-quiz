/** A real PostgreSQL for tests and for this machine: its programs come from npm, its data is in memory where the system has a folder for that. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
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

/** What is left in memory of servers that were stopped together with everything around them, as at the end of a run that was cut short. One that is still being made has no options yet. */
export function sweep(folder: string) {
  for (const name of readdirSync(folder)) {
    const data = join(folder, name);
    if (!name.startsWith("postgres-") || !existsSync(join(data, "postmaster.opts"))) continue;
    try {
      process.kill(Number(readFileSync(join(data, "postmaster.pid"), "utf8").split("\n")[0]), 0);
      continue; // at work
    } catch (error) {
      if (!["ENOENT", "ESRCH"].includes((error as { code: string }).code)) continue; // somebody else's
    }
    rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** `folder`: where its data stays; without one, it goes when the server stops. */
export async function startPostgres({ folder, port }: { folder?: string; port?: number } = {}): Promise<Server> {
  const memory = existsSync("/dev/shm") ? "/dev/shm" : tmpdir();
  if (!folder) sweep(memory);
  const data = folder ?? mkdtempSync(join(memory, "postgres-"));
  const made = existsSync(join(data, "PG_VERSION"));
  if (folder) mkdirSync(folder, { recursive: true });
  const said: unknown[] = [], hear = (line: unknown) => void (said.push(line) > 5 && said.shift());
  const make = (port: number) => new EmbeddedPostgres({
    databaseDir: data, port, user: "postgres", password: "local", persistent: true, authMethod: "password",
    initdbFlags: ["--encoding=UTF8", "--locale=C"], // as CloudNativePG makes its databases
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "unix_socket_directories=", "-c", "max_connections=200", ...(folder ? [] : ["-c", "fsync=off", "-c", "full_page_writes=off"])],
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
  const clean = () => folder || rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  // `bun test` ends without a word to anyone. This small program waits for that, however it comes, and then stops the server.
  const pid = readFileSync(join(data, "postmaster.pid"), "utf8").split("\n")[0]!;
  const after = `cat > /dev/null; kill -QUIT "$1"; ${folder ? "" : 'while kill -0 "$1"; do sleep 0.1; done; rm -rf "$2"'}`;
  const watcher = Bun.spawn(["sh", "-c", after, "sh", pid, data], { stdin: "pipe", stdout: "ignore", stderr: "ignore", detached: true });
  watcher.unref();
  const stop = async () => {
    watcher.kill();
    await server.stop();
    clean();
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
