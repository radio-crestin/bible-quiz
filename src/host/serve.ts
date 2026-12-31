/** Runs a Worker's handler, (request, env, ctx) => Response, on Bun behind a proxy: sockets, files, health, numbers for Prometheus, and a stop that loses nothing. */
import { readdir, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { Behind, LIMITS, type Limits, REST, held, netOf } from "./held";
import type { Link } from "./link";
import { type LiveHost, type LiveSocket, socketOf } from "./live";

export interface Context { waitUntil(work: Promise<unknown>): void; passThroughOnException(): void }
export type Handler<E> = (request: Request, env: E, ctx: Context) => Response | Promise<Response>;

export interface Serving<E> {
  handler: Handler<E>;
  env: E;
  live?: LiveHost;
  port: number;
  hostname?: string;
  /** Where Prometheus asks, on a port of its own that the Ingress never names. */
  metricsPort?: number;
  /** True only where nothing but the proxy can reach this port: its word is taken on https and on CF-Connecting-IP. Without it, that header is the address of whoever is connected. */
  behindProxy?: boolean;
  /** The site's own addresses. A request for any other is refused: links in emails are made from the address that was asked for. */
  hosts?: string[];
  /** Whether the site can answer now, for /readyz. */
  ready?: () => Promise<unknown>;
  /** More numbers for /metrics. */
  numbers?: () => Record<string, number>;
  maxMessage?: number;
  /** With other copies of the site: how long this one goes on once it is told to stop, until nobody is sent here any more. Whoever was here then finds another copy at once. */
  linger?: number;
  /** What may wait in memory for slow visitors: see held.ts. */
  limits?: Partial<Limits<E>>;
}

const LAG_MS = 500;
const STOP_MS = 15_000; // for what is under way; Kubernetes gives 30 seconds in all

/** What the server itself answers, to anyone and at any address: Kubernetes asks. All else goes to the handler. Each is in docs/who-sees-what.md. */
export const CHECKS = {
  "/healthz": async () => new Response("ok"),
  "/readyz": async (well: () => Promise<boolean>) => ((await well()) ? new Response("ok") : new Response("not ready", { status: 503 })),
};

export function serve<E>({ handler, env, live, port, hostname = "0.0.0.0", metricsPort, behindProxy = false, hosts, ready, numbers, maxMessage = 1024 * 1024, linger = 3000, limits = {} }: Serving<E>) {
  const kept = held<E>((request, env, ctx) => handler(asSeen(request), env, ctx), limits, {
    ended: (request) => !server.requestIP(request),
    hurry: (request) => server.timeout(request, 1),
  });
  const behind = new Behind<Bun.ServerWebSocket<LiveSocket>>(limits.sockets ?? LIMITS.sockets);
  const waiting = new Set<Promise<unknown>>(); // answers under way, and what goes on after an answer
  const answers = new Map<string, number>();
  let stopping = false, slowest = 0, lag = 0;
  const count = (status: number) => answers.set(`${Math.floor(status / 100)}xx`, (answers.get(`${Math.floor(status / 100)}xx`) ?? 0) + 1);
  function underWay<T>(work: Promise<T>): Promise<T> {
    const done = work.finally(() => waiting.delete(done));
    waiting.add(done);
    return done;
  }
  const ctx: Context = {
    waitUntil: (work) => void underWay(work.catch((error) => console.error(error))),
    passThroughOnException() {},
  };

  const server = Bun.serve<LiveSocket>({
    port,
    hostname,
    idleTimeout: 60,
    maxRequestBodySize: typeof limits.body === "number" ? limits.body + REST : 100 * 1024 * 1024, // Bun's own, past which it answers without a word; held.ts has the site's
    async fetch(request, bun) {
      const { pathname, host } = new URL(request.url);
      if (Object.hasOwn(CHECKS, pathname)) return CHECKS[pathname as keyof typeof CHECKS](async () => !stopping && (await (async () => ready?.())().then(() => true, (error) => (console.error("not ready:", error.message), false))));
      if (hosts && !hosts.includes(host)) return new Response("Not here", { status: 421 });
      const began = performance.now();
      const answer = await underWay(answerTo(request, bun.requestIP(request)?.address));
      slowest = Math.max(slowest, performance.now() - began);
      count(answer.status);
      const socket = socketOf(answer);
      if (!socket) return answer;
      socket.from = netOf(request.headers.get("cf-connecting-ip") ?? "local");
      if (bun.upgrade(request, { data: socket, headers: answer.headers })) return undefined as unknown as Response;
      socket.closed(1006);
      return new Response("A WebSocket was expected", { status: 426 });
    },
    websocket: {
      maxPayloadLength: maxMessage,
      // A phone that stopped reading: its connection ends, instead of what it misses filling the memory.
      backpressureLimit: 2 * 1024 * 1024,
      closeOnBackpressureLimit: true,
      idleTimeout: 120,
      open: (ws) => ws.data.opened({ send: (data) => (ws.send(data), behind.look(ws)), close: (code, reason) => ws.close(code, reason) }),
      drain: (ws) => behind.look(ws),
      message: (ws, data) => ws.data.heard(typeof data === "string" ? data : new Uint8Array(data).buffer),
      close: (ws, code, reason) => (behind.gone(ws), ws.data.closed(code, reason)),
    },
  });

  /** With the address that the browser asked for: the proxy takes its https away. */
  function asSeen(request: Request) {
    const secure = behindProxy && /^(https|wss)$/.test(request.headers.get("x-forwarded-proto") ?? "") && request.url.startsWith("http:"); // wss: what Traefik says of a game's socket, where it says it itself
    return secure ? new Request(`https:${request.url.slice("http:".length)}`, request) : request;
  }
  async function answerTo(request: Request, address = ""): Promise<Response> {
    try {
      if (!behindProxy) request.headers.set("cf-connecting-ip", address);
      return await kept.handler(request, env, ctx);
    } catch (error) {
      console.error(error);
      return new Response("Something went wrong", { status: 500 });
    }
  }

  let expected = performance.now() + LAG_MS;
  const pulse = setInterval(() => {
    const now = performance.now();
    lag = Math.max(lag, now - expected);
    expected = now + LAG_MS;
    kept.look();
  }, LAG_MS);
  const metrics = metricsPort === undefined ? null : Bun.serve({
    port: metricsPort,
    hostname,
    routes: {
      "/metrics": () => {
        const { rss, heapUsed } = process.memoryUsage();
        const all: Record<string, number> = { process_resident_memory_bytes: rss, process_heap_bytes: heapUsed, process_uptime_seconds: process.uptime(), event_loop_lag_max_seconds: lag / 1000, http_request_duration_max_seconds: slowest / 1000, ...live?.stats(), ...kept.stats(), held_sockets_bytes: behind.total, ...numbers?.() };
        lag = slowest = 0; // the worst since the last time it was asked
        const lines = Object.entries(all).map(([name, value]) => `# TYPE ${name} gauge\n${name} ${value}`);
        lines.push("# TYPE http_requests_total counter", ...[...answers].map(([code, n]) => `http_requests_total{code="${code}"} ${n}`));
        return new Response(`${lines.join("\n")}\n`, { headers: { "content-type": "text/plain; version=0.0.4" } });
      },
    },
    fetch: () => new Response("Not found", { status: 404 }),
  });

  /** Takes no more requests, ends those under way, and leaves everything in the database for the next process. */
  async function stop() {
    if (stopping) return;
    stopping = true;
    if (live?.link) await live.retire(), await Bun.sleep(linger);
    clearInterval(pulse);
    const ended = server.stop();
    const until = Date.now() + STOP_MS;
    const inTime = (work: Promise<unknown>) => Promise.race([work, Bun.sleep(until - Date.now())]);
    live?.leave();
    while (waiting.size && Date.now() < until) await inTime(Promise.allSettled([...waiting]));
    await live?.stop();
    await Promise.race([ended, Bun.sleep(1000)]); // the last answers are on their way out
    await Promise.all([server.stop(true), metrics?.stop(true)]);
  }
  return { server, metrics, stop };
}

const KEPT_S = 7 * 24 * 3600;
/**
 * The built files, with the rules of their _headers file, as Cloudflare serves them. All are known at the start: a new version is a new process.
 * `link`: to other copies of the site. While a new version comes, a page that one version gave may ask the other one for its files: those under /assets/, whose names change with what is in them, are lent to all.
 */
export async function files(folder: string, link?: Link) {
  const known = new Map<string, { path: string; tag: string; headers: Record<string, string> }>();
  const rules = rulesOf(await Bun.file(join(folder, "_headers")).text().catch(() => ""));
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const at = `/${relative(folder, path).split(sep).join("/")}`;
    if (!entry.isFile() || at === "/_headers") continue;
    const tag = `"${Bun.hash(await Bun.file(path).arrayBuffer()).toString(36)}"`;
    const file = { path, tag, headers: { "accept-ranges": "bytes", "cache-control": "public, max-age=0, must-revalidate", ...Object.assign({}, ...rules.filter((r) => r.like.test(at)).map((r) => r.headers)) } };
    known.set(at, file);
    if (at.endsWith("/index.html")) known.set(at.slice(0, -"index.html".length), file);
    else if (at.endsWith(".html")) known.set(at.slice(0, -".html".length), file);
  }
  const lent = /^\/assets\//;
  const lend = async () => {
    for (const [at, { path, tag, headers }] of known) if (lent.test(at)) {
      const file = Bun.file(path);
      await link!.put(`file:${at}`, JSON.stringify({ headers: { etag: tag, "content-type": file.type, ...headers }, body: Buffer.from(await file.arrayBuffer()).toString("base64") }), KEPT_S);
    }
  };
  if (link) (link.back = () => void lend().catch((error) => console.error("the pages' files are not lent:", error)))();
  return {
    async fetch(asked: Request | URL | string): Promise<Response> {
      const request = asked instanceof Request ? asked : new Request(asked);
      const at = decoded(new URL(request.url).pathname), file = known.get(at);
      if (!file && link && lent.test(at) && request.method === "GET") {
        const other = await link.get(`file:${at}`);
        if (other) return (({ headers, body }) => new Response(Buffer.from(body, "base64"), { headers }))(JSON.parse(other) as { headers: Record<string, string>; body: string });
      }
      if (!file) return new Response(null, { status: 404 });
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
      const body = Bun.file(file.path); // Bun sends it from the disk, also the part that a browser asks for: Safari plays a film or a song only so
      const headers = { etag: file.tag, "content-type": body.type, ...file.headers };
      if (request.headers.get("if-none-match")?.split(/\s*,\s*/).some((tag) => tag.replace(/^W\//, "") === file.tag)) return new Response(null, { status: 304, headers });
      return new Response(request.method === "HEAD" ? null : body, { headers });
    },
  };
}
/** The files of a folder that is another one from time to time: `link` leads to the newest. Whoever began with the one before still gets its files. */
export async function newest(link: string) {
  type Files = Awaited<ReturnType<typeof files>>;
  let at = await realpath(link), now: Promise<Files> = files(at), before: Promise<Files> | null = null;
  await now;
  return {
    async fetch(asked: Request | URL | string): Promise<Response> {
      const here = await realpath(link);
      if (here !== at) [at, before, now] = [here, now, files(here)];
      const old = before, answer = await (await now).fetch(asked);
      return answer.status === 404 && old ? (await old).fetch(asked) : answer;
    },
  };
}
const decoded = (path: string) => {
  try { return decodeURIComponent(path); } catch { return path; }
};
/** "/assets/*", and under it the headers of what is there. */
function rulesOf(text: string) {
  const rules: { like: RegExp; headers: Record<string, string> }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) rules.push({ like: new RegExp(`^${line.trim().split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`), headers: {} });
    else {
      const [name, ...value] = line.trim().split(":");
      rules.at(-1)!.headers[name!.toLowerCase()] = value.join(":").trim();
    }
  }
  return rules;
}

/**
 * At most `limit` times in each `period` seconds for one key. The keys are forgotten when their time is over, and are kept nowhere else.
 * `together`: with the other copies of the site, under this name. While Redis is away each counts for itself.
 */
export function limiter({ limit, period }: { limit: number; period: number }, together?: { name: string; link: Link }) {
  let counts = new Map<string, number>(), until = 0;
  return {
    async limit({ key }: { key: string }): Promise<{ success: boolean }> {
      const all = together?.link.up ? await together.link.count(`${together.name} ${key}`, period) : null;
      if (all !== null) return { success: all <= limit };
      const now = Date.now();
      if (now >= until) [counts, until] = [new Map(), now + period * 1000];
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { success: n <= limit };
    },
  };
}

/**
 * Only so many at the same moment for each key, all of them or none. It gives what to do once it is over; null when there is no place.
 * `longest`: seconds that it can last at most: the places of a copy that died are free after these. `together`: as above.
 */
export function atOnce(longest: number, together?: { name: string; link: Link }) {
  const here = new Map<string, number>();
  return async (of: readonly (readonly [key: string, most: number])[]): Promise<(() => void) | null> => {
    if (of.some(([key, most]) => (here.get(key) ?? 0) >= most)) return null;
    const add = (n: number) => of.forEach(([key]) => { const now = (here.get(key) ?? 0) + n; now ? here.set(key, now) : here.delete(key); });
    const places: string[] = [], over = () => { add(-1); for (const place of places) together!.link.free(place); };
    add(1);
    if (together?.link.up) for (const [key, most] of of) {
      const place = await together.link.take(`${together.name} ${key}`, most, longest);
      if (place === false) return over(), null;
      if (place) places.push(place);
    }
    return over;
  };
}
