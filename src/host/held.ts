/**
 * What waits in the server's memory for a slow visitor: a request that has not come whole yet, an answer or a socket's words that they have not read.
 * Anybody can send without end, or ask for much and read none of it. So each of these has a limit, for one network and for all together.
 * What is on its way out gives way when there is no place left: the network that holds the most loses its oldest, so that slow readers never keep out the others.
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
  /** Files going out at once; one network may have half of them. Half as many more may be on their way to an early end. Each one that nobody reads fills the send buffer of its connection, which the kernel counts as the server's memory. */
  files: number;
  /** How long a request may take to come whole. */
  inTime: number;
  /** How old an answer or a file must be to give way to the next one of its own network. */
  slow: number;
  /** What the site says to whoever is over a limit: 400, 408, 413 (too large), or 503 (too much at once). */
  refuse: (status: number, request: Request, env: E) => Response;
}
export const LIMITS: Limits = {
  body: 1_000_000, bodies: 60_000_000, answers: 120_000_000, sockets: 60_000_000, files: 2000, inTime: 30_000, slow: 10_000,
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

  /** Who stands in the way of so many bytes for them: they themselves, or whoever holds the most. */
  holder(who: string, bytes: number): string {
    if ((this.of.get(who) ?? 0) + bytes > this.each) return who;
    return [...this.of].reduce((most, one) => (one[1] > most[1] ? one : most), [who, 0])[0];
  }
}

/** Something on its way out. `drop` ends it before its time. */
export interface Out { who: string; bytes: number; drop(): void }

export class Leaving extends Budget {
  private readonly waiting = new Map<string, Map<Out, number>>(); // since when, the oldest first
  constructor(each: number, all: number, private readonly slow: number) {
    super(each, all);
  }

  add(one: Out): boolean {
    while (!this.take(one.who, one.bytes)) {
      const from = this.holder(one.who, one.bytes);
      const [oldest] = this.waiting.get(from) ?? [];
      if (!oldest || (from === one.who && performance.now() - oldest[1] < this.slow)) return false;
      this.done(oldest[0]);
      oldest[0].drop();
    }
    if (!this.waiting.has(one.who)) this.waiting.set(one.who, new Map());
    this.waiting.get(one.who)!.set(one, performance.now());
    return true;
  }

  /** It is read, given up or dropped. */
  done(one: Out) {
    const all = this.waiting.get(one.who);
    if (!all?.delete(one)) return;
    if (!all.size) this.waiting.delete(one.who);
    this.give(one.who, one.bytes);
  }
}

/** What the server knows of a request's connection. */
export interface Lines {
  /** Whether its answer has gone out whole, or nobody is there any more. */
  ended(request: Request): boolean;
  /** Ends it soon unless it is being read. */
  hurry(request: Request): void;
}

export function held<E>(app: Handler<E>, limits: Partial<Limits<E>> = {}, lines?: Lines) {
  const { body, bodies, answers, files, inTime, slow, refuse } = { ...LIMITS, ...limits } as Limits<E>;
  const coming = new Budget(bodies / 3, bodies);
  const [unread, going] = [new Leaving(answers / 2, answers, slow), new Leaving(files / 2, files, slow)];
  const sent = new Map<Request, Out>(); // the files in `going`
  const dropped = new Set<Request>(); // not ended yet: whoever reads a little all the time still holds a connection
  let looked = 0;

  /** Bun sends a file by itself and never says that it has ended, so that is asked here. */
  function look() {
    looked = performance.now();
    if (!lines) return;
    for (const [request, file] of sent) if (lines.ended(request)) sent.delete(request), going.done(file);
    for (const request of dropped) if (lines.ended(request)) dropped.delete(request);
  }

  function drop(request: Request) {
    sent.delete(request);
    if (!lines) return;
    dropped.add(request);
    lines.hurry(request);
  }

  function leaves(budget: Leaving, out: Out): boolean {
    if (Math.max(sent.size, dropped.size) >= files / 2 && performance.now() - looked > LOOK_MS) look();
    return dropped.size < files / 2 && budget.add(out);
  }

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
    if (socketOf(answer)) return answer;
    if (!/json|html/.test(headers.get("content-type") ?? "") || headers.has("content-disposition")) {
      if (!lines || status !== 200) return answer;
      const file: Out = { who, bytes: 1, drop: () => drop(request) };
      if (leaves(going, file)) return sent.set(request, file), answer;
      void answer.body?.cancel().catch(() => {});
      return refuse(503, request, env);
    }
    let bytes: Uint8Array<ArrayBuffer> | null = new Uint8Array(await answer.arrayBuffer());
    if (bytes.length <= SMALL) return new Response(bytes.length ? bytes : null, { status, headers });
    let at = 0, stream: ReadableStreamDefaultController<Uint8Array>;
    const out: Out = { who, bytes: bytes.length, drop: () => ((bytes = null), stream.error(new Error("read too slowly")), drop(request)) };
    if (!leaves(unread, out)) return refuse(503, request, env);
    headers.set("content-length", String(bytes.length));
    return new Response(new ReadableStream<Uint8Array>({
      start: (to) => void (stream = to),
      pull(to) {
        if (!bytes) return;
        to.enqueue(bytes.subarray(at, (at += PART)));
        if (at < bytes.length) return;
        to.close();
        unread.done(out);
      },
      cancel: () => unread.done(out),
    }, { highWaterMark: 0 }), { status, headers });
  };
  return { handler, look, stats: () => ({ held_requests_bytes: coming.total, held_answers_bytes: unread.total, held_files: going.total }) };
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
