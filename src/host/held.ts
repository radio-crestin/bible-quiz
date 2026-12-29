/**
 * What waits in the server's memory for a slow visitor: a request that has not come whole yet, an answer or a socket's words that they have not read.
 * Anybody can send without end, or ask for much and read none of it. So each of these has a limit, for one network and for all together.
 */
import { socketOf } from "./live";
import type { Handler } from "./serve";

export interface Limits<E = unknown> {
  /** The largest body, in bytes, or how large it may be for this very request. */
  body: number | ((request: Request) => number);
  /** Bytes of all requests that are still coming. One network may have a third of them. */
  bodies: number;
  /** Bytes of all answers that wait to be read. One network may have half of them. */
  answers: number;
  /** Bytes of all that sockets have not read. Past it, those furthest behind are closed. */
  sockets: number;
  /** Files going out at once; one network may have half of them. Each one that nobody reads fills the send buffer of its connection, which the kernel counts as the server's memory. */
  files: number;
  /** How long a request may take to come whole. */
  inTime: number;
  /** What the site says to whoever is over a limit: 400, 408, 413 (too large), or 503 (too much at once). */
  refuse: (status: number, request: Request, env: E) => Response;
}
export const LIMITS: Limits = {
  body: 1_000_000, bodies: 60_000_000, answers: 120_000_000, sockets: 60_000_000, files: 2000, inTime: 30_000,
  refuse: (status) => new Response(status === 413 ? "Too large" : "Try again later", { status, headers: { "retry-after": "60" } }),
};
const SMALL = 4096; // bytes that nobody counts
const PART = 64 * 1024; // of an answer that go out at a time
const LOOK_MS = 10; // between two looks at which files have ended, however many are asked for

/** An IPv6 address changes by itself within its network, so the network counts as one. */
export function netOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  return [...ip.toLowerCase().split("::")[0]!.split(":"), "0", "0"].slice(0, 3).join(":");
}

/** So many bytes at a time, for each network and for all together. */
export class Budget {
  total = 0;
  private readonly of = new Map<string, number>();
  constructor(private readonly each: number, private readonly all: number) {}

  take(who: string, bytes: number): boolean {
    const now = (this.of.get(who) ?? 0) + bytes;
    if (this.total + bytes > this.all || now > this.each) return false;
    this.total += bytes;
    this.of.set(who, now);
    return true;
  }

  give(who: string, bytes: number) {
    const now = (this.of.get(who) ?? 0) - bytes;
    this.total -= bytes;
    if (now > 0) this.of.set(who, now);
    else this.of.delete(who);
  }
}

export function held<E>(app: Handler<E>, limits: Partial<Limits<E>> = {}) {
  const { body, bodies, answers, inTime, refuse } = { ...LIMITS, ...limits } as Limits<E>;
  const [coming, unread] = [new Budget(bodies / 3, bodies), new Budget(answers / 2, answers)];

  /** The request with all of its body here, or why not. What it says of its length counts for nothing. */
  async function whole(request: Request, env: E, who: string, took: (bytes: number) => void): Promise<Request | Response> {
    const reader = request.body?.getReader();
    if (!reader) return request;
    const most = typeof body === "number" ? body : body(request);
    const parts: Uint8Array[] = [];
    let size = 0, late = false;
    const leave = () => void reader.cancel().catch(() => {});
    const timer = setTimeout(() => ((late = true), leave()), inTime);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (late) return refuse(408, request, env);
        if (done) return new Request(request, { body: Buffer.concat(parts) });
        size += value.length;
        if (size > most) return leave(), refuse(413, request, env);
        if (!coming.take(who, value.length)) return leave(), refuse(503, request, env);
        took(value.length);
        parts.push(value);
      }
    } catch {
      return refuse(400, request, env); // they went away
    } finally {
      clearTimeout(timer);
    }
  }

  const handler: Handler<E> = async (request, env, ctx) => {
    const who = netOf(request.headers.get("cf-connecting-ip") ?? "local");
    const said = request.headers.get("content-length");
    let taken = 0;
    let answer: Response;
    try {
      const small = said === null ? /^(GET|HEAD)$/.test(request.method) : Number(said) <= SMALL;
      const asked = small ? request : await whole(request, env, who, (bytes) => (taken += bytes));
      answer = asked instanceof Response ? asked : await app(asked, env, ctx);
    } finally {
      coming.give(who, taken);
    }

    // A file goes out from the disk, and what is made piece by piece (Content-Disposition) as it is read. Its kind is looked at before its body: Bun forgets it otherwise.
    const { status, headers } = answer;
    if (isFile(answer) || socketOf(answer)) return answer;
    const bytes = new Uint8Array(await answer.arrayBuffer());
    if (bytes.length <= SMALL) return new Response(bytes.length ? bytes : null, { status, headers });
    if (!unread.take(who, bytes.length)) return refuse(503, request, env);
    let at = 0, waiting = true;
    const gone = () => { if (waiting) unread.give(who, bytes.length); waiting = false; };
    headers.set("content-length", String(bytes.length));
    return new Response(new ReadableStream<Uint8Array>({
      pull(to) {
        to.enqueue(bytes.subarray(at, (at += PART)));
        if (at < bytes.length) return;
        to.close();
        gone();
      },
      cancel: gone,
    }, { highWaterMark: 0 }), { status, headers });
  };
  return { handler, stats: () => ({ held_requests_bytes: coming.total, held_answers_bytes: unread.total }) };
}

export const isFile = ({ headers }: Response) => !/json|html/.test(headers.get("content-type") ?? "") || headers.has("content-disposition");

/** Files on their way out. Bun sends them by itself and never says that one has ended, but from then on it has no address for its request: `ended` asks for that. */
export class Going {
  private readonly all = new Map<Request, string>();
  private readonly places: Budget;
  private looked = 0;
  constructor(most: number, private readonly ended: (request: Request) => boolean) {
    this.places = new Budget(most / 2, most);
  }

  get total() {
    return this.places.total;
  }

  take(request: Request, who: string): boolean {
    if (!this.places.take(who, 1)) {
      if (performance.now() - this.looked < LOOK_MS) return false;
      this.look();
      if (!this.places.take(who, 1)) return false;
    }
    this.all.set(request, who);
    return true;
  }

  look() {
    this.looked = performance.now();
    for (const [request, who] of this.all) if (this.ended(request)) {
      this.all.delete(request);
      this.places.give(who, 1);
    }
  }
}

interface Wire { getBufferedAmount(): number; terminate(): void }
/** What all sockets together have not read yet. Past `most`, those furthest behind are closed: they are phones that stopped reading, and come back by themselves. */
export class Behind<W extends Wire> {
  total = 0;
  private readonly of = new Map<W, number>();
  constructor(private readonly most: number) {}

  /** After something was sent to it, or it read some. */
  look(wire: W) {
    this.set(wire, wire.getBufferedAmount());
    if (this.total <= this.most) return;
    for (const [last] of [...this.of].sort(([, a], [, b]) => b - a)) {
      this.gone(last);
      last.terminate();
      if (this.total <= this.most * 0.8) return;
    }
  }

  gone(wire: W) {
    this.set(wire, 0);
  }

  private set(wire: W, now: number) {
    this.total += now - (this.of.get(wire) ?? 0);
    if (now) this.of.set(wire, now);
    else this.of.delete(wire);
  }
}
