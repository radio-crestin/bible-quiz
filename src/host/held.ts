/**
 * What waits in the server's memory for a slow visitor: a request that has not come whole yet, an answer or a socket's words that they have not read.
 * Anybody can send without end, or ask for much and read none of it. So each of these has a limit, for one network and for all together.
 * When there is no place left, the network that holds the most loses its oldest, so that a few slow visitors never keep out the others.
 */
import { socketOf } from "./live";
import type { Handler } from "./serve";

export interface Limits<E = unknown> {
  /** The largest body, in bytes, or how large it may be for this very request. */
  body: number | ((request: Request) => number);
  /** Bytes of all requests that are still coming, or being answered. One network may have a third of them. */
  bodies: number;
  /** Bytes of all answers that wait to be read. One network may have half of them. */
  answers: number;
  /** Files going out at once; one network may have half of them. Each one that nobody reads fills the send buffer of its connection, which the kernel counts as the server's memory. */
  files: number;
  /** Connections, for each of the three above, that were told to end and are still there. One network may have half of them. */
  ending: number;
  /** Bytes of all that sockets have not read. Past it, those furthest behind are closed. */
  sockets: number;
  /** How long a request may take to come whole. */
  inTime: number;
  /** How old an upload, an answer or a file must be to give way to the next one of its own network. */
  slow: number;
  /** What the site says to whoever is over a limit: 400, 408, 413 (too large), or 503 (too much at once). */
  refuse: (status: number, request: Request, env: E) => Response;
}
export const LIMITS: Limits = {
  body: 1_000_000, bodies: 60_000_000, answers: 120_000_000, sockets: 60_000_000, files: 2000, ending: 1000, inTime: 30_000, slow: 10_000,
  refuse: (status) => new Response(status === 413 ? "Too large" : "Try again later", { status, headers: { "retry-after": "60" } }),
};
const SMALL = 4096; // bytes that nobody counts
const PART = 64 * 1024; // of an answer that go out at a time
export const REST = 4_000_000; // bytes past the largest body that are read and thrown away: a proxy that is answered before it has said all gives the visitor an error of its own
const LOOK_MS = 50; // between two looks at what has ended, however many ask: one at 2,000 files takes 3 ms
const AGAIN_MS = 5000; // a connection that is told to end has its full time again once it reads a little, so it is told again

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

/** What the server knows of a request's connection. */
export interface Lines {
  /** Whether its answer has gone out whole, or nobody is there any more. */
  ended(request: Request): boolean;
  /** Ends it soon, unless something goes over it meanwhile. */
  hurry(request: Request): void;
}

/** An upload, an answer or a file: what waits here because of a visitor. `drop` ends it before its time. */
export interface Held { request: Request; who: string; bytes: number; drop?(): void }

/** A budget for what lasts as long as visitors like. */
export class Shared extends Budget {
  private readonly holding = new Map<string, Map<Held, number>>(); // since when, the oldest first
  private readonly ending = new Map<Request, { who: string; told: number }>(); // dropped, but the connection is still there
  private readonly endings: Budget;
  private looked = 0;
  constructor(each: number, all: number, private readonly slow: number, ending: number, private readonly lines?: Lines, private readonly silent = false) {
    super(each, all);
    this.endings = new Budget(ending / 2, ending);
  }

  /** So many bytes more for it. False when they have no place, and nobody else should give way. */
  hold(one: Held, more: number): boolean {
    while (!this.take(one.who, more)) {
      if (performance.now() - this.looked > LOOK_MS && this.look()) continue;
      const from = this.holder(one.who, more);
      const [oldest, since] = this.oldest(from) ?? [];
      if (!oldest || oldest === one || (from === one.who && performance.now() - since! < this.slow) || !this.end(oldest)) return false;
    }
    one.bytes += more;
    const own = this.holding.get(one.who) ?? new Map<Held, number>();
    this.holding.set(one.who, own);
    if (!own.has(one)) own.set(one, performance.now());
    return true;
  }

  /** It came or went whole, was given up or dropped. */
  done(one: Held) {
    const own = this.holding.get(one.who);
    if (!own?.delete(one)) return;
    if (!own.size) this.holding.delete(one.who);
    this.give(one.who, one.bytes);
  }

  /** Of what they have here and may still lose. */
  private oldest(who: string): [Held, number] | undefined {
    for (const held of this.holding.get(who) ?? []) if (held[0].drop) return held;
  }

  private end(one: Held): boolean {
    if (this.lines && !this.endings.take(one.who, 1)) return false;
    this.done(one);
    one.drop!();
    if (this.lines) this.ending.set(one.request, { who: one.who, told: performance.now() }), this.lines.hurry(one.request);
    return true;
  }

  /** Bun sends a file by itself and never says that it has ended, nor that a connection has: that is asked here. True when something had. */
  look(): boolean {
    const [now, before] = [(this.looked = performance.now()), this.total];
    if (!this.lines) return false;
    if (this.silent) for (const own of [...this.holding.values()]) for (const one of [...own.keys()]) if (this.lines.ended(one.request)) this.done(one);
    for (const [request, one] of this.ending) {
      if (this.lines.ended(request)) this.ending.delete(request), this.endings.give(one.who, 1);
      else if (now - one.told > AGAIN_MS) (one.told = now), this.lines.hurry(request);
    }
    return this.total < before;
  }
}

export function held<E>(app: Handler<E>, limits: Partial<Limits<E>> = {}, lines?: Lines) {
  const { body, bodies, answers, files, ending, inTime, slow, refuse } = { ...LIMITS, ...limits } as Limits<E>;
  const coming = new Shared(bodies / 3, bodies, slow, ending, lines);
  const unread = new Shared(answers / 2, answers, slow, ending, lines);
  const going = new Shared(files / 2, files, slow, ending, lines, true);

  /** The request with all of its body here, or why not. What it says of its length counts for nothing. */
  async function whole(request: Request, env: E, upload: Held): Promise<Request | Response> {
    const reader = request.body?.getReader();
    if (!reader) return request;
    const most = typeof body === "number" ? body : body(request);
    const parts: Uint8Array[] = [];
    let size = 0, over = 0;
    const leave = (status: number) => (over ||= status, void reader.cancel().catch(() => {}));
    upload.drop = () => leave(503);
    const timer = setTimeout(leave, inTime, 408);
    try {
      while (!over) {
        const { done, value } = await reader.read();
        if (over) break;
        if (done) return size > most ? refuse(413, request, env) : new Request(request, { body: Buffer.concat(parts) });
        size += value.length;
        if (size > most + REST) leave(413);
        else if (size > most) (parts.length = 0), coming.done(upload);
        else if (!coming.hold(upload, value.length)) leave(503);
        else parts.push(value);
      }
      return refuse(over, request, env);
    } catch {
      return refuse(over || 400, request, env); // they went away
    } finally {
      clearTimeout(timer);
      delete upload.drop; // the site has it now
    }
  }

  const handler: Handler<E> = async (request, env, ctx) => {
    const who = netOf(request.headers.get("cf-connecting-ip") ?? "local");
    const said = request.headers.get("content-length");
    const upload: Held = { request, who, bytes: 0 };
    let answer: Response;
    try {
      const small = said === null ? /^(GET|HEAD)$/.test(request.method) : Number(said) <= SMALL;
      const asked = small ? request : await whole(request, env, upload);
      answer = asked instanceof Response ? asked : await app(asked, env, ctx);
    } finally {
      coming.done(upload);
    }

    // A file goes out from the disk, and what is made piece by piece (Content-Disposition) as it is read. Its kind is looked at before its body: Bun forgets it otherwise.
    const { status, headers } = answer;
    if (socketOf(answer)) return answer;
    if (!/json|html/.test(headers.get("content-type") ?? "") || headers.has("content-disposition")) {
      if (!lines || status !== 200) return answer;
      if (going.hold({ request, who, bytes: 0, drop() {} }, 1)) return answer;
      void answer.body?.cancel().catch(() => {});
      return refuse(503, request, env);
    }
    let bytes: Uint8Array<ArrayBuffer> | null = new Uint8Array(await answer.arrayBuffer());
    if (bytes.length <= SMALL) return new Response(bytes.length ? bytes : null, { status, headers });
    let at = 0, stream: ReadableStreamDefaultController<Uint8Array>;
    const out: Held = { request, who, bytes: 0, drop: () => ((bytes = null), stream.error(new Error("read too slowly"))) };
    if (!unread.hold(out, bytes.length)) return refuse(503, request, env);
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
  const look = () => [coming, unread, going].forEach((all) => all.look());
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
