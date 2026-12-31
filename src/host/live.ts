/**
 * Cloudflare's Durable Objects over PostgreSQL: one object for each name, with its own storage, alarm and sockets.
 * What an object stores is in memory, and in the database at most SAVE_MS later. After a restart it is read back, and alarms go on.
 * So an object may be in only one process at a time. Alone, a process has them all: a second one waits until the first has stopped.
 * With a Link to other copies of the site they are dealt out in shares (shares.ts), and what somebody wants of an object that another copy has goes there and back.
 * Either way PostgreSQL's locks say who has what, and saves go over the very connection that holds them: a process that lost its lock cannot write over what the next one keeps.
 */
import { and, eq, sql } from "drizzle-orm";
import type { Client, PoolClient } from "pg";
import { live, liveAlarm } from "../db/schema";
import { type Database, list } from "./db";
import { netOf } from "./held";
import { Away, type Link, Unheard } from "./link";
import { type Look, ONLY_ONE, SHARES, comeIn, deal, lock, look, shareOf, takeNoMore, unlock } from "./shares";

export const SAVE_MS = 250;
const IDLE_MS = 90_000; // an object nobody used for this long leaves the memory, not the database; longer than `away` lasts, or it would be given back twice
const EMPTY_MS = 10_000; // and one that keeps nothing goes sooner: anybody can ask for names that nothing has, and very many of them
const SHARE = 1 / 8; // of the memory for objects: what one network may keep once there is no place for the others
const PORTION = 4_000_000; // letters that are saved at a time: very many games at once would make a statement that never ends
const RETRIES = 6; // of an alarm that failed, after 2, 4, 8… seconds
const LONGEST_TIMER = 2 ** 31 - 1;
const TURN_MS = 10; // then the process looks at its timers and requests again
const PULSE_MS = 50;
const LONGEST_LINE = 5000; // of what browsers said to one object and it has not heard yet
const LONGEST_OWN = 60; // of it by one browser: whoever only makes noise is the one to go, before the line is full for the others
const LAST_MS = 5000; // when it stops, for alarms under way
const LOOK_MS = 1000; // between two looks at who has what
const PATIENCE_MS = 6000; // for an object whose copy stopped, until another one has it
const GRACE_MS = 5000; // for a copy that runs and lost its connection to the database: it comes back to its own objects, as when the database moves
const STEADY_MS = 60_000; // since a copy last came or went: only then do some of the quiet objects move, so that each has as many. A new version, which replaces one after another, is over by then
const HELD = "has"; // the key under which a share's last copy is written down
/** A machine that died says no goodbye: the database asks after 10 quiet seconds, and lets go of its lock 15 later. As it is set usually, that takes two hours. */
const ALIVE = "SET tcp_keepalives_idle = 10; SET tcp_keepalives_interval = 5; SET tcp_keepalives_count = 3";

// ---------------------------------------------------------------- sockets

/** The end of a socket that is on the network: what the server gives once the browser is connected. */
export interface Pipe { send(data: string | Uint8Array): unknown; close(code?: number, reason?: string): void }
export class WebSocketRequestResponsePair { constructor(readonly request: string, readonly response: string) {} }

/** An object's end of a socket. What is sent before the browser is connected waits for it. */
export class LiveSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState: number = LiveSocket.OPEN;
  tags: string[] = [];
  /** The network of the browser, "" when nobody said. */
  from = "";
  /** How many of its messages still wait in line. */
  unheard = 0;
  /** Who hears what the browser says: set when an object accepts the socket. */
  owner: { heard(ws: LiveSocket, data: string | ArrayBuffer): void; closed(ws: LiveSocket, code: number, reason: string, clean: boolean): void } | null = null;
  private pipe: Pipe | null = null;
  private waiting: ((pipe: Pipe) => void)[] = [];
  private attachment = "null";

  send(data: string | ArrayBuffer | Uint8Array) {
    if (this.readyState !== LiveSocket.OPEN) throw new TypeError("send() after close()");
    this.through((pipe) => pipe.send(data instanceof ArrayBuffer ? new Uint8Array(data) : data));
  }

  close(code?: number, reason?: string) {
    if (this.readyState >= LiveSocket.CLOSING) return;
    this.readyState = LiveSocket.CLOSING;
    this.through((pipe) => pipe.close(code, reason));
  }

  serializeAttachment(value: unknown) {
    this.attachment = toJson(value);
  }

  deserializeAttachment(): any {
    return JSON.parse(this.attachment);
  }

  /** The browser is connected. */
  opened(pipe: Pipe) {
    this.pipe = pipe;
    for (const act of this.waiting.splice(0)) act(pipe);
  }

  heard(data: string | ArrayBuffer) {
    if (this.readyState === LiveSocket.OPEN) this.owner?.heard(this, data);
  }

  closed(code: number, reason = "") {
    if (this.readyState === LiveSocket.CLOSED) return;
    this.readyState = LiveSocket.CLOSED;
    this.waiting = [];
    this.owner?.closed(this, code, reason, code !== 1006);
  }

  private through(act: (pipe: Pipe) => void) {
    if (this.pipe) act(this.pipe);
    else this.waiting.push(act);
  }
}

/** `0` goes back to the browser in the answer, `1` stays with the object. Here both are the same one. */
export class WebSocketPair { readonly 0: LiveSocket; readonly 1: LiveSocket; constructor() { this[0] = this[1] = new LiveSocket(); } }

const sockets = new WeakMap<Response, LiveSocket>();
/** The answer that turns a request into a socket. */
export function upgrade(client: LiveSocket, headers?: HeadersInit): Response {
  const answer = new Response(null, { status: 101, headers });
  sockets.set(answer, client);
  return answer;
}
export const socketOf = (answer: Response) => sockets.get(answer);

// ---------------------------------------------------------------- storage

/** Only what JSON gives back as it was: anything else would change without a word at the next restart. An object's undefined fields are left out. */
export function toJson(value: unknown): string {
  const json = JSON.stringify(value, function (this: any, key, short) {
    const real = this[key];
    const odd = real instanceof Date || real instanceof Map || real instanceof Set || ArrayBuffer.isView(real) || real instanceof ArrayBuffer || typeof real === "bigint" || typeof real === "function"
      || (typeof real === "number" && !Number.isFinite(real)) || (real === undefined && (Array.isArray(this) || key === ""));
    if (odd) throw new TypeError(`Not kept: "${key}" is ${real === undefined ? "undefined" : (real?.constructor?.name ?? typeof real)} ${typeof real === "number" ? real : ""}, and only JSON is`);
    return short;
  });
  return json;
}

/**
 * What goes to an object of another copy, or comes from it: as toJson, but a field that is there and undefined stays so, as within one process. Of a quiz without pictures that takes the place of one with them, just that has to arrive.
 * It is written as a text that begins with a zero; one of somebody's own that begins so gets one more, so nobody can write it for us.
 */
export function pack(value: unknown): string {
  return JSON.stringify({ value }, function (this: any, key, short) {
    const real = this[key];
    if (real === undefined) return "\0";
    if (typeof real === "string") return real.startsWith("\0") ? `\0${real}` : real;
    if (real === null || typeof real === "boolean" || (typeof real === "number" && Number.isFinite(real)) || Array.isArray(real) || Object.getPrototypeOf(real) === Object.prototype) return short;
    throw new TypeError(`Not for another copy: "${key}" is ${real?.constructor?.name ?? typeof real}`);
  });
}
export function unpack(text: string): any {
  const all = JSON.parse(text) as { value: unknown };
  const put = (of: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(of)) {
      if (typeof value === "string" && value.startsWith("\0")) of[key] = value.length === 1 ? undefined : value.slice(1);
      else if (typeof value === "object" && value !== null) put(value as Record<string, unknown>);
    }
  };
  if (text.includes('"\\u0000')) put(all);
  return all.value;
}

export interface ListOptions { prefix?: string; start?: string; startAfter?: string; end?: string; reverse?: boolean; limit?: number }

/** `kv` answers at once; the other calls are the same with promises. */
export class LiveStorage {
  constructor(private readonly cell: Cell) {}

  readonly kv = {
    get: <T = unknown>(key: string): T | undefined => {
      this.cell.make(key);
      const json = this.cell.values.get(key);
      return json === undefined ? undefined : (JSON.parse(json) as T);
    },
    put: <T = unknown>(key: string, value: T): void => {
      this.cell.later.delete(key);
      this.cell.set(key, toJson(value));
      this.cell.changed(key);
    },
    /** For what changes far more often than it is saved, and is large: it is asked for only when it is written or read, and is then as it is at that moment. */
    putLater: (key: string, value: () => unknown): void => {
      this.cell.later.set(key, value);
      this.cell.changed(key);
    },
    delete: (key: string): boolean => {
      this.cell.make(key);
      const was = this.cell.values.get(key);
      if (was === undefined) return false;
      this.cell.weigh(-was.length);
      this.cell.values.delete(key);
      this.cell.changed(key);
      return true;
    },
    list: <T = unknown>({ prefix = "", start, startAfter, end, reverse, limit }: ListOptions = {}): [string, T][] => {
      for (const key of [...this.cell.later.keys()]) if (key.startsWith(prefix)) this.cell.make(key);
      const keys = [...this.cell.values.keys()].filter((k) => k.startsWith(prefix) && (start === undefined || k >= start) && (startAfter === undefined || k > startAfter) && (end === undefined || k < end)).sort();
      return (reverse ? keys.reverse() : keys).slice(0, limit).map((k) => [k, JSON.parse(this.cell.values.get(k)!) as T]);
    },
  };

  async get<T = unknown>(key: string): Promise<T | undefined>;
  async get<T = unknown>(keys: string[]): Promise<Map<string, T>>;
  async get(key: string | string[]) {
    if (typeof key === "string") return this.kv.get(key);
    this.cell.makeAll();
    return new Map(key.filter((k) => this.cell.values.has(k)).map((k) => [k, this.kv.get(k)]));
  }

  async put<T>(key: string, value: T): Promise<void>;
  async put(entries: Record<string, unknown>): Promise<void>;
  async put(key: string | Record<string, unknown>, value?: unknown) {
    for (const [k, v] of typeof key === "string" ? [[key, value] as const] : Object.entries(key)) this.kv.put(k, v);
  }

  async delete(key: string): Promise<boolean>;
  async delete(keys: string[]): Promise<number>;
  async delete(key: string | string[]) {
    return typeof key === "string" ? this.kv.delete(key) : key.filter((k) => this.kv.delete(k)).length;
  }

  async list<T = unknown>(options?: ListOptions): Promise<Map<string, T>> {
    return new Map(this.kv.list<T>(options));
  }

  /** The alarm too. */
  async deleteAll() {
    this.cell.makeAll();
    for (const key of [...this.cell.values.keys()]) this.kv.delete(key);
    this.cell.setAlarm(null);
  }

  async getAlarm() {
    return this.cell.alarm;
  }

  async setAlarm(at: number | Date) {
    if (!Number.isFinite(Number(at))) throw new TypeError(`Not a time: ${at}`);
    this.cell.setAlarm(Math.round(Number(at)));
  }

  async deleteAlarm() {
    this.cell.setAlarm(null);
  }

  /** Waits until all of it is in the database. */
  sync() {
    return this.cell.host.save();
  }
}

// ---------------------------------------------------------------- objects

export interface LiveState extends Pick<Cell, "storage" | "id" | "waitUntil" | "blockConcurrencyWhile" | "acceptWebSocket" | "getWebSockets" | "getTags" | "setWebSocketAutoResponse" | "away" | "crowded" | "late"> {}

/** What a room extends, in place of Cloudflare's DurableObject. */
export class LiveObject<E = unknown> {
  constructor(protected readonly ctx: LiveState, protected readonly env: E) {}
  fetch?(request: Request): Response | Promise<Response>;
  alarm?(): void | Promise<void>;
  webSocketMessage?(ws: LiveSocket, message: string | ArrayBuffer): void | Promise<void>;
  webSocketClose?(ws: LiveSocket, code: number, reason: string, wasClean: boolean): void | Promise<void>;
  webSocketError?(ws: LiveSocket, error: unknown): void | Promise<void>;
}
type Made = LiveObject<any>;
type Call<F> = F extends (...given: infer A) => infer R ? (...given: A) => Promise<Awaited<R>> : never;
/** An object as others see it: each of its methods, which answer once the object is there. */
export type Stub<T> = { [K in keyof T as T[K] extends ((...given: any[]) => unknown) | undefined ? K : never]-?: Call<NonNullable<T[K]>> };
export interface LiveId { readonly name: string; toString(): string }
export interface Namespace<T> { idFromName(name: string): LiveId; get(id: LiveId): Stub<T>; getByName(name: string): Stub<T> }

/** The objects that are in use take all the memory they may: no other one is made or read back until some are gone. */
export class Crowded extends Error {
  constructor() { super("too many live objects"); }
}

/** One object and all that is its own. */
class Cell {
  readonly values = new Map<string, string>();
  readonly unsaved = new Set<string>();
  /** What `putLater` was given and nobody has asked for yet. */
  readonly later = new Map<string, () => unknown>();
  readonly storage = new LiveStorage(this);
  readonly sockets = new Set<LiveSocket>();
  alarm: number | null = null;
  busy = 0;
  used = Date.now();
  /** Of all that it keeps, in memory too. */
  letters = 0;
  /** False once the memory has let go of it. */
  here = true;
  /** Another copy has it now: what this one still remembers of it is kept nowhere any more. */
  moved = false;
  /** What browsers said, in order, until the object's turn comes; and how much of the process's time it took lately. */
  readonly line: ((object: Made) => unknown)[] = [];
  spent = 0;
  private object: Made | null = null;
  private loading: Promise<void> | null = null;
  private gate: Promise<unknown> | null = null;
  private broken: unknown = null;
  private reply: WebSocketRequestResponsePair | null = null;

  constructor(readonly host: LiveHost, readonly kind: string, readonly id: LiveId) {}

  weigh(by: number) {
    this.letters += by;
    if (this.here) this.host.letters += by;
  }

  /** An event for the object. It acts at once if it can, so that what a browser says is heard in order. `anyway`: also when the memory is full. */
  async enter<R>(act: (object: Made) => R | Promise<R>, anyway = false): Promise<R> {
    this.busy++;
    try {
      if (!this.object) await (this.loading ??= this.load(anyway));
      while (this.gate) await this.gate;
      if (this.broken) throw this.broken;
      return await act(this.object!);
    } finally {
      this.busy--;
      this.used = Date.now();
    }
  }

  private async load(anyway: boolean) {
    try {
      if (!anyway && this.host.crowded()) throw new Crowded();
      const rows = await this.host.stored(this.kind, this.id.name);
      // Very many may have asked at the same moment, when there was still room for each of them.
      if (!anyway && this.host.crowded(rows.reduce((n, { value }) => n + value.length, 0))) throw new Crowded();
      for (const { key, value } of rows) this.values.set(key, value), this.weigh(value.length);
      this.object = this.host.make(this.kind, this);
    } catch (error) {
      this.host.forget(this); // the next one to ask tries again
      throw error;
    }
  }

  // ---- what the object itself uses, as `ctx`

  /** For an object that is read back just after a restart: how many milliseconds nobody was there, so that it can give them back. Else 0. */
  get away() {
    return this.host.awayOf(this);
  }

  /** How many milliseconds later than asked the whole process does things now: what need not be told at once may then wait. */
  get late() {
    return this.host.late;
  }

  /** Whether the memory has no place for so many letters more: to ask before the object keeps much that a visitor gives it. */
  crowded(more: number) {
    return this.host.crowded(more);
  }

  waitUntil(work: Promise<unknown>) {
    this.busy++;
    this.host.waitFor(work.catch((error) => console.error(error)).finally(() => this.busy--));
  }

  /** Nothing else reaches the object until this is done. If it fails, the object is made anew at the next event. */
  blockConcurrencyWhile<T>(work: () => Promise<T>): Promise<T> {
    const before = this.gate;
    const done = (async () => (await before, work()))();
    const gate: Promise<unknown> = done.catch((error) => {
      this.broken = error;
      for (const ws of this.sockets) ws.close(1011, "error");
      this.host.forget(this);
    }).then(() => void (this.gate === gate && (this.gate = null)));
    this.gate = gate;
    return done;
  }

  acceptWebSocket(ws: LiveSocket, tags: string[] = []) {
    ws.tags = tags;
    ws.owner = {
      heard: (_, data) => {
        if (this.host.stopped || this.moved) return;
        if (this.reply && data === this.reply.request) return ws.send(this.reply.response);
        if (ws.unheard >= LONGEST_OWN || this.line.length >= LONGEST_LINE) return ws.close(1013, "too much at once");
        ws.unheard++;
        this.host.inTurn(this, (object) => (ws.unheard--, ws.readyState === LiveSocket.OPEN ? object.webSocketMessage?.(ws, data) : undefined));
      },
      closed: (_, code, reason, clean) => {
        this.sockets.delete(ws);
        if (!this.host.stopped && !this.moved) this.host.inTurn(this, (object) => object.webSocketClose?.(ws, code, reason, clean));
      },
    };
    this.sockets.add(ws);
  }

  getWebSockets(tag?: string) {
    return [...this.sockets].filter((ws) => tag === undefined || ws.tags.includes(tag));
  }

  getTags(ws: LiveSocket) {
    return ws.tags;
  }

  /** Answered here, so it costs the object nothing. */
  setWebSocketAutoResponse(pair?: WebSocketRequestResponsePair) {
    this.reply = pair ?? null;
  }
  get answersItself() {
    return this.reply;
  }

  // ---- what its storage uses

  set(key: string, json: string) {
    this.weigh(json.length - (this.values.get(key)?.length ?? 0));
    this.values.set(key, json);
  }

  make(key: string) {
    const value = this.later.get(key);
    if (!value) return;
    this.later.delete(key);
    this.set(key, toJson(value()));
  }

  makeAll() {
    for (const key of [...this.later.keys()]) this.make(key);
  }

  /** Before a save, where one object's mistake must not keep all the others from being saved: it stays there as it was. */
  makeToSave() {
    for (const key of [...this.later.keys()]) {
      try {
        this.make(key);
      } catch (error) {
        console.error(`${this.kind} ${this.id.name}, ${key} is not saved:`, error);
      }
    }
  }

  changed(key: string) {
    if (this.moved) return;
    this.unsaved.add(key);
    this.host.unsaved(this);
  }

  setAlarm(at: number | null) {
    if (this.moved) return;
    this.alarm = at;
    this.host.setAlarm(this, at);
  }

  tell(act: (object: Made) => unknown) {
    this.enter(act).catch((error) => console.error(`${this.kind} ${this.id.name}:`, error));
  }
}

const keyOf = (kind: string, name: string) => `${kind}\n${name}`;

/** How another copy answers: with something, that it went wrong, or that the object is not there any more. */
const [SAID, FAILED, GONE] = [1, 2, 3];
const MOVED = Symbol("moved");

export class LiveHost {
  stopped = false;
  /** Of all that the objects in memory keep. Each takes about ten bytes there, with what the objects make of it. */
  letters = 0;
  private readonly makers = new Map<string, (cell: Cell) => Made>();
  private readonly cells = new Map<string, Cell>();
  private readonly alarms = new Map<string, { kind: string; name: string; at: number; tries: number; timer?: ReturnType<typeof setTimeout> }>();
  private readonly waiting = new Set<Promise<unknown>>();
  private dirty = new Set<Cell>();
  private dirtyAlarms = new Map<string, { kind: string; name: string }>();
  /** Those that are on their way to the database now. */
  private writing = new Set<Cell>();
  private saving: Promise<void> | null = null;
  private saver: ReturnType<typeof setTimeout> | null = null;
  private sweeper: ReturnType<typeof setInterval> | null = null;
  private forgiver: ReturnType<typeof setInterval> | null = null;
  private pulse: ReturnType<typeof setInterval> | null = null;
  late = 0;
  private guard: PoolClient | null = null;
  private readonly lines = new Set<Cell>();
  private turning = false;
  private started = 0;
  private left = 0;
  private gap = 0;

  // ---- with other copies of the site
  /** The shares that are here, since when, and how long nobody had them before. */
  private readonly mine = new Map<number, { from: number; gap: number }>();
  private seen: Look = { holders: [], parts: new Map(), there: new Set() };
  /** Of each share: who had it last and when that was seen, since when nobody has, and whether it was let go on purpose. */
  private readonly lately = Array.from({ length: SHARES }, () => ({ who: "", at: 0, free: 0, given: false }));
  /** Copies that are not to be seen any more, and since when. */
  private readonly missing = new Map<string, number>();
  private looking: Promise<void> | null = null;
  private again = false;
  /** Only the tests change these two. */
  steadyFor = STEADY_MS;
  graceFor = GRACE_MS;
  private steady = Date.now();
  private looker: ReturnType<typeof setInterval> | null = null;
  private news = Promise.withResolvers<void>();
  private turn: Promise<unknown> = Promise.resolve();
  private retired = false;
  private given: Promise<void> | null = null;
  /** The browsers that are connected here, and whose object another copy has. */
  private readonly fronts = new Map<number, { ws: LiveSocket; at: string }>();
  /** The other way round: here is their object, and at another copy the browser. */
  private readonly afar = new Map<string, LiveSocket>();
  private made = 0;
  private readonly answers = new Map<string, (...asked: any[]) => unknown>();
  /** Errors that mean the same at whichever copy they happened, by their class's name. */
  readonly errors: Record<string, (said: any) => Error> = { Crowded: () => new Crowded(), Away: () => new Away() };

  /** `most`: letters that all objects in memory may keep, 50 million being about 500 MB. `link`: to the other copies of the site; without one there may be none. */
  constructor(private readonly db: Database, private readonly most = 50_000_000, readonly link?: Link) {
    if (link) this.listen(link);
  }

  /** Objects of one kind. `env` is asked for when an object is made, so that it can hold the namespaces themselves. */
  namespace<T extends Made>(kind: string, Class: new (ctx: LiveState, env: any) => T, env: () => unknown): Namespace<T> {
    this.makers.set(kind, (cell) => new Class(cell, env()));
    const idFromName = (name: string): LiveId => ({ name, toString: () => name });
    const get = (id: LiveId): Stub<T> => new Proxy({} as Stub<T>, {
      get: (_, method) => {
        if (typeof method !== "string" || method === "then") return undefined; // or `await stub` would call it
        return (...given: unknown[]) => this.reach(kind, id, method, given);
      },
    });
    return { idFromName, get, getByName: (name) => get(idFromName(name)) };
  }

  /** Whether this object is in this process, or would be if somebody asked for it. */
  has(kind: string, name: string) {
    return !this.link || this.mine.has(shareOf(keyOf(kind, name)));
  }

  /** What somebody wants of an object, wherever it is. While it moves from one copy to another, they wait a little. */
  private async reach(kind: string, id: LiveId, method: string, given: unknown[]): Promise<unknown> {
    const { link } = this;
    if (!link) return this.call(kind, id, method, given);
    const share = shareOf(keyOf(kind, id.name));
    for (const until = Date.now() + PATIENCE_MS; ; ) {
      if (this.mine.has(share)) return this.call(kind, id, method, given);
      const at = this.seen.holders[share];
      if (at && at !== link.me) {
        if (!link.up) throw new Away(); // at once: their next try may come to that copy itself
        const said = await (method === "fetch" ? this.openThere(at, kind, id.name, given[0] as Request) : this.callThere(at, kind, id.name, method, given)).catch((error) => {
          if (error instanceof Unheard) return MOVED;
          throw error;
        });
        if (said !== MOVED) return said;
        if (this.seen.holders[share] === at) this.seen.holders[share] = undefined;
      }
      if (Date.now() > until) throw new Away("no copy of the site has it yet");
      void this.look();
      await Promise.race([this.news.promise, new Promise((ok) => setTimeout(ok, 100))]);
    }
  }

  /** One of an object's methods, here. What is handed over is a copy: neither side can change the other's. With other copies of the site it is only what `pack` takes, wherever the object is. */
  private call(kind: string, id: LiveId, method: string, given: unknown[]): Promise<unknown> {
    const copy = <V>(value: V): V => (this.link ? unpack(pack(value)) : structuredClone(value));
    const own = method === "fetch" ? <V>(value: V) => value : <V>(value: V) => (typeof value === "object" && value !== null ? copy(value) : value);
    const copies = given.map(own);
    return this.cell(kind, id).enter(async (object) => {
      const call = (object as unknown as Record<string, unknown>)[method];
      if (typeof call !== "function") throw new TypeError(`${kind} has no ${method}()`);
      return own(await call.apply(object, copies));
    });
  }

  /** Waits until no other process has these objects, then goes on with their alarms. With other copies it takes its part of them: those that nobody has, and more as others stop. */
  async start() {
    await this.guardIt();
    const first = !this.link || (await look(this.held())).there.size === 1;
    const stops = !first ? [] : await this.db.write((db) => db.delete(liveAlarm).where(and(eq(liveAlarm.kind, ""), this.link && eq(liveAlarm.name, ""))).returning({ at: liveAlarm.at })); // when the process before this one stopped
    this.started = Date.now();
    this.gap = stops.length ? Math.max(0, this.started - Math.max(...stops.map(({ at }) => at))) : 0;
    if (this.link) {
      await this.look();
      this.looker = setInterval(() => void this.look(), LOOK_MS);
    } else {
      const rows = await this.db.read.select().from(liveAlarm);
      for (const { kind, name, at } of rows) if (this.makers.has(kind)) this.plan(kind, name, at, 0);
    }
    this.sweeper = setInterval(() => this.sweep(), 5000);
    let last = performance.now();
    this.pulse = setInterval(() => {
      const now = performance.now();
      this.late = 0.7 * this.late + 0.3 * Math.max(0, now - last - PULSE_MS);
      last = now;
    }, PULSE_MS);
    this.forgiver = setInterval(() => { for (const cell of this.cells.values()) cell.spent /= 2; }, 1000);
  }

  /** With other copies: takes no more objects from now on, as this one is about to stop. It works on as before until `leave`. */
  async retire() {
    if (!this.link || this.retired) return;
    this.retired = true;
    await this.onGuard((client) => takeNoMore(client)).catch(() => {});
  }

  /** Closes every socket, so that the browsers connect again, to the next process, and rings no more. Requests under way still reach the objects: here, or at the copies that have them from now on. */
  leave() {
    if (this.stopped) return;
    this.stopped = true;
    this.left = Date.now();
    for (const timer of [this.sweeper, this.forgiver, this.pulse, this.looker]) if (timer) clearInterval(timer);
    for (const { timer } of this.alarms.values()) clearTimeout(timer);
    for (const cell of this.cells.values()) for (const ws of cell.sockets) ws.close(1012, "restarting");
    for (const { ws } of this.fronts.values()) ws.close(1012, "restarting");
    if (this.link) this.given = this.giveAll();
    this.given?.catch(() => {}); // `stop` tells
  }

  /** Saves all, then lets the next process begin. Only once no request is under way: what an object is told later is not kept. */
  async stop() {
    this.leave();
    await this.lastWork();
    try {
      if (this.given) return await this.given;
      await this.save();
      await this.db.over(this.held()).insert(liveAlarm).values({ kind: "", name: "", at: this.left }).onConflictDoUpdate({ target: [liveAlarm.kind, liveAlarm.name], set: { at: this.left } });
    } finally {
      await this.link?.close(); // first, or the others would take it for dead before its last answers are with them
      this.guard?.release(true);
      this.guard = null;
    }
  }

  private lastWork() {
    return Promise.race([Promise.allSettled([...this.waiting]), new Promise((ok) => setTimeout(ok, LAST_MS))]);
  }

  /** The other copies get all that is here, as soon as it is saved: they don't wait for whatever else this one still has to do. */
  private async giveAll() {
    const all = [...this.mine.keys()];
    this.mine.clear(); // from now on whoever asks for one of them waits for its next copy
    await this.lastWork();
    for (const end = Date.now() + LAST_MS; Date.now() < end && [...this.cells.values()].some((cell) => cell.busy); ) await new Promise((ok) => setTimeout(ok, 10));
    await this.save();
    await this.onGuard(async (client) => {
      await this.db.over(client).execute(sql`INSERT INTO ${liveAlarm} (kind, name, at) SELECT '', n, ${this.left}::bigint FROM unnest(${list(all.map(String))}::text[]) AS n ON CONFLICT (kind, name) DO UPDATE SET at = excluded.at`);
      await unlock(client, all);
    });
    this.link!.sayAll("free", "", all);
  }

  /** Puts in the database what an object is to begin with. Refused once it is in use here. */
  async seed(kind: string, name: string, values: Record<string, unknown>, alarm: number | null = null) {
    if (this.cells.has(keyOf(kind, name))) throw new Error(`${kind} ${name} is in use`);
    const cell = this.cell(kind, { name });
    for (const [key, value] of Object.entries(values)) cell.storage.kv.put(key, value);
    if (alarm !== null) cell.setAlarm(alarm);
    await this.save();
    this.letGo(cell);
  }

  stats() {
    let open = 0;
    for (const cell of this.cells.values()) open += cell.sockets.size;
    const copies = this.link && { live_shares: this.mine.size, live_copies: this.seen.there.size, live_sockets_of_other_copies: this.afar.size, live_sockets_at_other_copies: this.fronts.size, live_link_up: Number(this.link.up) };
    return { ...copies, live_objects: this.cells.size, live_sockets: open, live_alarms: this.alarms.size, live_letters: this.letters, live_unsaved_objects: this.dirty.size + this.writing.size };
  }

  // ---------------------------------------------------------------- for the objects

  /**
   * All objects share one process, so what browsers say is not heard as it comes but in turns, and the object that took the least
   * time lately goes first: a crowd that floods one of them makes that one late, and no other.
   */
  inTurn(cell: Cell, act: (object: Made) => unknown) {
    cell.line.push(act);
    this.lines.add(cell);
    if (this.turning) return;
    this.turning = true;
    setImmediate(() => this.takeTurns());
  }

  private takeTurns() {
    for (const end = performance.now() + TURN_MS; this.lines.size && performance.now() < end; ) {
      let next: Cell | null = null;
      for (const cell of this.lines) if (!next || cell.spent < next.spent) next = cell;
      const from = performance.now();
      next!.tell(next!.line.shift()!);
      next!.spent += performance.now() - from;
      if (!next!.line.length) this.lines.delete(next!);
    }
    this.turning = this.lines.size > 0;
    if (this.turning) setImmediate(() => this.takeTurns());
  }

  awayOf(cell: Cell) {
    const { from, gap } = (this.link ? this.mine.get(shareOf(keyOf(cell.kind, cell.id.name))) : { from: this.started, gap: this.gap }) ?? { from: 0, gap: 0 };
    return Date.now() - from < 60_000 ? gap : 0;
  }

  make(kind: string, cell: Cell) {
    return this.makers.get(kind)!(cell);
  }

  forget(cell: Cell) {
    if (this.cells.get(keyOf(cell.kind, cell.id.name)) === cell) this.letGo(cell);
  }

  waitFor(work: Promise<unknown>) {
    this.waiting.add(work);
    void work.finally(() => this.waiting.delete(work));
  }

  async stored(kind: string, name: string) {
    // An object that has just left the memory may still be on its way to the database.
    if ([...this.dirty, ...this.writing].some((cell) => cell.kind === kind && cell.id.name === name)) await this.save();
    return this.db.often("live", (read) => read.select({ key: live.key, value: live.value }).from(live).where(and(eq(live.kind, sql.placeholder("kind")), eq(live.name, sql.placeholder("name")))), { kind, name });
  }

  unsaved(cell: Cell) {
    this.dirty.add(cell);
    this.saveSoon();
  }

  setAlarm({ kind, id: { name } }: Cell, at: number | null) {
    const key = keyOf(kind, name);
    if (at === null) {
      clearTimeout(this.alarms.get(key)?.timer);
      this.alarms.delete(key);
    } else this.plan(kind, name, at, 0);
    this.dirtyAlarms.set(key, { kind, name });
    this.saveSoon();
  }

  /** All that is not in the database yet. If the database does not answer, it stays to be saved and is tried again. */
  async save(): Promise<void> {
    while (this.saving) await this.saving.catch(() => {}); // whoever asked for that one hears of it
    if (!this.dirty.size && !this.dirtyAlarms.size) return;
    this.saving = this.onGuard(() => this.writeAll()).finally(() => (this.saving = null));
    return this.saving;
  }

  // ---------------------------------------------------------------- inside

  private cell(kind: string, id: LiveId): Cell {
    const key = keyOf(kind, id.name);
    let cell = this.cells.get(key);
    if (!cell) {
      this.cells.set(key, (cell = new Cell(this, kind, id)));
      cell.alarm = this.alarms.get(key)?.at ?? null;
    }
    return cell;
  }

  private saveSoon() {
    this.saver ??= setTimeout(() => {
      this.saver = null;
      this.save().catch((error) => (console.error("Live objects are not saved yet:", error.message), this.stopped || this.saveSoon()));
    }, SAVE_MS);
  }

  private held(): PoolClient {
    if (!this.guard) throw new Error("this process does not hold the live objects' lock");
    return this.guard;
  }

  /** One after the other: a look, or a lock, never comes into the middle of a save. */
  private onGuard<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const done = this.turn.then(() => work(this.held()));
    this.turn = done.catch(() => {});
    return done;
  }

  /** A portion after the other, each whole or not at all. An object is always in one alone, with its alarm. What fails stays for the next time. */
  private async writeAll() {
    this.held();
    const alarms = this.dirtyAlarms;
    [this.writing, this.dirty, this.dirtyAlarms] = [this.dirty, new Set(), new Map()];
    try {
      while (this.writing.size || alarms.size) {
        const cells: Cell[] = [];
        let letters = 0;
        for (const cell of this.writing) {
          cells.push(cell);
          cell.makeToSave();
          for (const key of cell.unsaved) letters += cell.values.get(key)?.length ?? 0;
          if (letters > PORTION) break;
        }
        const theirs = new Set(cells.map((cell) => keyOf(cell.kind, cell.id.name)));
        const times = new Map([...alarms].filter(([key]) => theirs.has(key) || cells.length === this.writing.size));
        await this.write(cells, times);
        for (const cell of cells) this.writing.delete(cell);
        for (const key of times.keys()) alarms.delete(key);
      }
    } finally {
      for (const cell of this.writing) if (!cell.moved) this.dirty.add(cell);
      for (const [key, alarm] of alarms) this.dirtyAlarms.set(key, alarm);
      this.writing = new Set();
    }
  }

  private async write(cells: Cell[], alarms: Map<string, { kind: string; name: string }>) {
    const guard = this.held();
    const taken = cells.map((cell) => ({ cell, keys: [...cell.unsaved] }));
    const [put, gone]: [string[][], string[][]] = [[[], [], [], []], [[], [], []]];
    for (const { cell, keys } of taken) {
      cell.unsaved.clear();
      for (const key of keys) {
        const value = cell.values.get(key);
        const row = [cell.kind, cell.id.name, key, ...(value === undefined ? [] : [value])];
        row.forEach((column, i) => (value === undefined ? gone : put)[i]!.push(column));
      }
    }
    const times = [...alarms].map(([key, { kind, name }]) => ({ kind, name, at: this.alarms.get(key)?.at ?? null }));
    const [set, unset] = [times.filter((a) => a.at !== null), times.filter((a) => a.at === null)];
    try {
      // Each column is one value, however many rows there are: thousands of values take the database longer to read than to keep.
      const rows = (columns: unknown[][], ...types: string[]) => sql`unnest(${sql.join(columns.map((column, i) => sql`${list(column)}::${sql.raw(types[i] ?? "text")}[]`), sql`, `)})`;
      await this.db.transaction(async (client) => {
        const db = this.db.over(client);
        if (gone[0]!.length) await db.execute(sql`DELETE FROM ${live} USING ${rows(gone)} AS gone (kind, name, key) WHERE ${live.kind} = gone.kind AND ${live.name} = gone.name AND ${live.key} = gone.key`);
        if (put[0]!.length) await db.execute(sql`INSERT INTO ${live} (kind, name, key, value) SELECT * FROM ${rows(put)} ON CONFLICT (kind, name, key) DO UPDATE SET value = excluded.value`);
        if (unset.length) await db.execute(sql`DELETE FROM ${liveAlarm} USING ${rows([unset.map((a) => a.kind), unset.map((a) => a.name)])} AS gone (kind, name) WHERE ${liveAlarm.kind} = gone.kind AND ${liveAlarm.name} = gone.name`);
        if (set.length) await db.execute(sql`INSERT INTO ${liveAlarm} (kind, name, at) SELECT * FROM ${rows([set.map((a) => a.kind), set.map((a) => a.name), set.map((a) => a.at)], "text", "text", "bigint")} ON CONFLICT (kind, name) DO UPDATE SET at = excluded.at`);
      }, guard);
    } catch (error) {
      for (const { cell, keys } of taken) if (!cell.moved) for (const key of keys) cell.unsaved.add(key);
      throw error;
    }
  }

  private plan(kind: string, name: string, at: number, tries: number) {
    const key = keyOf(kind, name);
    clearTimeout(this.alarms.get(key)?.timer);
    const alarm = { kind, name, at, tries, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    this.alarms.set(key, alarm);
    const wait = () => {
      const left = at - Date.now();
      alarm.timer = setTimeout(left > LONGEST_TIMER ? wait : () => void this.ring(key, alarm), Math.min(Math.max(left, 0), LONGEST_TIMER));
    };
    wait();
  }

  /** The database forgets an alarm only once its work is done, so that a crash in the middle does not lose it. */
  private async ring(key: string, alarm: { kind: string; name: string; tries: number }) {
    if (this.stopped) return;
    const { kind, name, tries } = alarm;
    this.alarms.delete(key);
    const cell = this.cell(kind, { name });
    cell.alarm = null;
    const work = cell.enter((object) => object.alarm?.(), true);
    this.waitFor(work.catch(() => {}));
    try {
      await work;
    } catch (error) {
      console.error(`${kind} ${name}, alarm:`, error);
      if (this.stopped) return; // still in the database: it rings again in the next process
      if (!this.alarms.has(key) && tries < RETRIES) return this.plan(kind, name, (cell.alarm = Date.now() + 2 ** (tries + 1) * 1000), tries + 1);
    }
    if (!this.alarms.has(key)) {
      this.dirtyAlarms.set(key, { kind, name });
      if (!this.stopped) this.saveSoon();
    }
  }

  sweep(now = Date.now()) {
    for (const cell of this.cells.values()) if (this.idle(cell) && now - cell.used > (cell.values.size ? IDLE_MS : EMPTY_MS)) this.letGo(cell);
  }

  /** Nobody uses it now, and all of it is in the database. */
  private idle(cell: Cell) {
    return !cell.busy && !cell.sockets.size && !cell.unsaved.size && !this.dirty.has(cell) && !this.writing.has(cell);
  }

  private letGo(cell: Cell) {
    this.cells.delete(keyOf(cell.kind, cell.id.name));
    if (cell.here) this.letters -= cell.letters;
    cell.here = false;
  }

  /** Whether the memory is full, or would be with so many letters more, even once those that nobody uses have left it, the oldest first. */
  crowded(more = 0) {
    if (this.letters + more <= this.most) return false;
    for (const cell of this.cells.values()) {
      if (this.idle(cell)) this.letGo(cell);
      if (this.letters + more <= this.most * 0.9) return false; // some room at once, or each new one would look through all of them
    }
    this.makeRoom(more);
    return this.letters + more > this.most;
  }

  /** The network that keeps the most objects open loses some until it has only its share, or one: a single visitor could keep out all others. Those where nobody else is go first, then those with the fewest sockets. They are saved, so whoever comes back to one finds it as it was. */
  private makeRoom(more: number) {
    const networks = new Map<string, { letters: number; cells: Cell[] }>();
    let staying = more; // what has no socket is on its way out
    for (const cell of this.cells.values()) for (const ws of cell.sockets) {
      if (ws.readyState !== LiveSocket.OPEN) continue;
      const network = networks.get(ws.from) ?? { letters: 0, cells: [] };
      networks.set(ws.from, network);
      network.letters += cell.letters;
      network.cells.push(cell);
      staying += cell.letters;
      break; // the first one is of whoever opened it
    }
    networks.delete("");
    const [most] = [...networks.values()].sort((a, b) => b.letters - a.letters);
    if (!most || staying <= this.most) return;
    const alone = (cell: Cell) => { const [first, ...rest] = cell.sockets; return rest.every((ws) => ws.from === first!.from); };
    const last = new Map(most.cells.map((cell) => [cell, cell.sockets.size + (alone(cell) ? 0 : 1e9)]));
    for (const cell of most.cells.sort((a, b) => last.get(a)! - last.get(b)!).slice(0, -1)) {
      if (most.letters <= this.most * SHARE) return;
      most.letters -= cell.letters;
      for (const ws of cell.sockets) ws.close(1013, "too many at once");
    }
  }

  /** Two processes with the same objects would each play half of a game. Whoever holds this lock has them, alone or with other copies; it goes with its connection. */
  private async guardIt() {
    const client = await this.db.pool.connect();
    client.on("error", () => {}); // the query that waits hears of it, or "end" follows
    try {
      await client.query(ALIVE);
      for (let told = false; !(await client.query<{ got: boolean }>(`SELECT pg_try_advisory_lock${this.link ? "_shared" : ""}($1) AS got`, [ONLY_ONE])).rows[0]!.got; await new Promise((ok) => setTimeout(ok, 500))) {
        if (!told) console.log("Another process has the live objects: waiting until it stops");
        told = true;
      }
      if (this.link) await this.comeBack(client, this.link);
    } catch (error) {
      client.release(true);
      throw error;
    }
    this.guard = client;
    (client as unknown as Client).once("end", () => {
      if (this.guard !== client) return;
      this.guard = null;
      client.release(true);
      void this.guardAgain();
    });
  }

  /** The database went away, as when it moves to its other copy: the lock is taken again there. */
  private async guardAgain() {
    while (!this.stopped) {
      const failed = await this.guardIt().then(() => null, (error: Error) => error);
      if (!failed) return this.link && void this.look();
      console.error("The live objects' lock:", failed.message);
      await new Promise((ok) => setTimeout(ok, 1000));
    }
  }

  // ---------------------------------------------------------------- who has what, with other copies of the site

  /** Takes part, again after a lost connection. What was here stays, unless another copy had it meanwhile. */
  private async comeBack(client: PoolClient, link: Link) {
    await comeIn(client, link.me);
    if (this.retired) await takeNoMore(client);
    const had = [...this.mine.keys()];
    if (!had.length) return;
    const got = await lock(client, had);
    const still = new Set((await this.db.over(client).select({ name: live.name }).from(live).where(and(eq(live.kind, ""), eq(live.key, HELD), eq(live.value, link.me)))).map(({ name }) => Number(name)));
    const others = got.filter((n) => !still.has(n));
    if (others.length) await unlock(client, others);
    this.moved(had.filter((n) => !got.includes(n) || !still.has(n)));
  }

  /** Who has what now. What nobody has any more is dealt out to those who take part. */
  private look(): Promise<void> {
    if (this.looking) return (this.again = true), this.looking;
    return (this.looking = (async () => {
      do {
        this.again = false;
        await this.onGuard((client) => this.lookOnce(client, this.link!));
      } while (this.again && !this.stopped);
      this.tellNews(); // not when it failed: whoever waits would ask again at once, without end
    })().catch((error) => { if (!this.stopped && this.guard) console.error("Who has which live objects:", error.message); }).finally(() => (this.looking = null)));
  }

  private tellNews() {
    const { news } = this;
    this.news = Promise.withResolvers();
    news.resolve();
  }

  private async lookOnce(client: PoolClient, link: Link) {
    const before = this.seen, seen = await look(client), now = Date.now(), lives = new Map<string, boolean>();
    const isThere = async (copy: string) => {
      if (!lives.has(copy)) lives.set(copy, await link.lives(copy));
      return lives.get(copy)!;
    };
    this.seen = seen;
    if (before.parts.size !== seen.parts.size || [...before.parts.keys()].some((copy) => !seen.parts.has(copy))) this.steady = now;
    for (const copy of before.there) if (!seen.there.has(copy) && copy !== link.me) this.missing.set(copy, now);
    // One whose whole server is gone may seem to listen for minutes. The browsers that are led on to it would hear nothing and not know why.
    for (const [copy, since] of this.missing) {
      if (seen.there.has(copy)) this.missing.delete(copy);
      else if (now - since > this.graceFor || !(await isThere(copy))) this.missing.delete(copy), link.gone(copy);
    }
    const free: number[] = [], odd: number[] = [];
    for (let n = 0; n < SHARES; n++) {
      const who = seen.holders[n], was = this.lately[n]!;
      if (who === link.me && !this.mine.has(n) && !this.stopped) odd.push(n); // it was locked, and what comes after that failed
      if (who) {
        this.lately[n] = { who, at: now, free: 0, given: false };
        continue;
      }
      was.free ||= now;
      if (was.given || !was.who || now - was.free > this.graceFor || !(await isThere(was.who))) free.push(n);
    }
    if (odd.length) await unlock(client, odd), (this.again = true);
    const own = this.stopped ? [] : (deal(free, seen.parts).get(link.me) ?? []);
    if (own.length) await this.take(client, link, own);
    const most = Math.ceil(SHARES / Math.max(1, seen.parts.size));
    if (this.mine.size > most && seen.parts.has(link.me) && now - this.steady > this.steadyFor) await this.giveQuiet(client, link, this.mine.size - most);
  }

  private async take(client: PoolClient, link: Link, own: number[]) {
    const got = await lock(client, own), db = this.db.over(client), names = list(got.map(String));
    if (!got.length) return;
    try {
      const left = new Map((await db.delete(liveAlarm).where(and(eq(liveAlarm.kind, ""), sql`${liveAlarm.name} = ANY(${names}::text[])`)).returning()).map(({ name, at }) => [Number(name), at]));
      await db.execute(sql`INSERT INTO ${live} (kind, name, key, value) SELECT '', n, ${HELD}, ${link.me} FROM unnest(${names}::text[]) AS n ON CONFLICT (kind, name, key) DO UPDATE SET value = excluded.value`);
      const alarms = await db.select().from(liveAlarm).where(sql`${liveAlarm.kind} <> ''`);
      const now = Date.now(), here = new Set(got);
      if (this.stopped) return void (await unlock(client, got)); // told to stop meanwhile: what this copy had is given away already, without these
      for (const n of got) {
        const since = left.get(n) ?? this.lately[n]!.at;
        this.mine.set(n, { from: now, gap: since ? Math.max(0, now - since) : this.gap });
        this.seen.holders[n] = link.me;
      }
      for (const { kind, name, at } of alarms) if (this.makers.has(kind) && here.has(shareOf(keyOf(kind, name)))) this.plan(kind, name, at, 0);
    } catch (error) {
      await unlock(client, got).catch(() => {});
      throw error;
    }
    link.sayAll("have", "", got);
    this.tellNews();
  }

  /** Some shares where nobody is connected and all is saved, for a copy that has fewer. A game that goes on is never moved for that. */
  private async giveQuiet(client: PoolClient, link: Link, most: number) {
    const busy = new Set<number>();
    for (const cell of this.cells.values()) if (!this.idle(cell)) busy.add(shareOf(keyOf(cell.kind, cell.id.name)));
    for (const key of this.dirtyAlarms.keys()) busy.add(shareOf(key));
    const quiet = [...this.mine.keys()].filter((n) => !busy.has(n)).slice(0, most);
    if (!quiet.length) return;
    this.moved(quiet);
    await unlock(client, quiet);
    link.sayAll("free", "", quiet);
  }

  /** Another copy has these now, or is about to: they leave the memory as they are. */
  private moved(shares: number[]) {
    const gone = new Set(shares);
    if (!gone.size) return;
    for (const n of gone) this.mine.delete(n), this.seen.holders[n] === this.link!.me && (this.seen.holders[n] = undefined);
    for (const [key, cell] of this.cells) {
      if (!gone.has(shareOf(key))) continue;
      cell.moved = true;
      cell.line.length = 0;
      for (const set of [this.dirty, this.writing, this.lines]) set.delete(cell);
      for (const ws of cell.sockets) ws.close(1012, "moved");
      this.letGo(cell);
    }
    for (const [key, { timer }] of this.alarms) if (gone.has(shareOf(key))) clearTimeout(timer), this.alarms.delete(key);
    for (const key of this.dirtyAlarms.keys()) if (gone.has(shareOf(key))) this.dirtyAlarms.delete(key);
  }

  /** What went on with this copy is over, null for all of them: it stopped, or messages may be missing. The browsers connect again. */
  private parted(who: string | null) {
    for (const { ws, at } of this.fronts.values()) if (!who || at === who) ws.close(1012, "restarting");
    for (const [key, ws] of this.afar) if (!who || key.startsWith(`${who} `)) this.afar.delete(key), ws.closed(1006);
    void this.look();
  }

  // ---------------------------------------------------------------- what the copies say to each other

  private listen(link: Link) {
    const { on } = link;
    link.lost = (who) => this.parted(who);
    on.free = (from, _, shares: number[]) => {
      for (const n of shares) Object.assign(this.lately[n]!, { who: from, at: Date.now(), given: true }), (this.seen.holders[n] = undefined);
      void this.look();
    };
    on.have = (from, _, shares: number[]) => {
      if (!this.guard) this.moved(shares.filter((n) => this.mine.has(n))); // this copy lost its connection to the database, and another one took them. As long as it has it, its locks say what is its own
      for (const n of shares) this.seen.holders[n] = from;
      this.tellNews();
    };
    on.call = (from, text, n: number, kind: string, name: string, method: string) => void this.forAnother(from, n, kind, name, async () => link.answer(from, n, SAID, pack(await this.call(kind, { name }, method, unpack(text)))));
    on.open = (from, text, n: number, id: number, kind: string, name: string) => void this.forAnother(from, n, kind, name, async () => {
      const { url, headers, net } = JSON.parse(text) as { url: string; headers: [string, string][]; net: string };
      const answer = (await this.call(kind, { name }, "fetch", [new Request(url, { headers })])) as Response, socket = socketOf(answer);
      if (!socket) return link.answer(from, n, SAID, pack({ status: answer.status }));
      const key = `${from} ${id}`, { answersItself: reply } = this.cell(kind, { name });
      socket.from = net;
      this.afar.set(key, socket);
      link.answer(from, n, SAID, pack({ status: 101, reply: reply && { ...reply } }));
      socket.opened({
        send: (data) => {
          if (typeof data !== "string") throw new TypeError("Between copies of the site a socket says text only");
          link.say(from, "hears", data, id);
        },
        close: (code, reason) => link.say(from, "closes", reason, id, code),
      });
    });
    // What a socket here says and hears whose browser, or whose object, is at the other copy.
    on.says = (from, text, id: number) => this.afar.get(`${from} ${id}`)?.heard(text);
    on.leaves = (from, reason, id: number, code: number) => {
      const socket = this.afar.get(`${from} ${id}`);
      this.afar.delete(`${from} ${id}`);
      socket?.closed(code, reason);
    };
    on.hears = (_, text, ...ids: number[]) => { for (const id of ids) try { this.fronts.get(id)?.ws.send(text); } catch { /* it is closing */ } };
    on.closes = (_, reason, id: number, code: number | null) => this.fronts.get(id)?.ws.close(code ?? undefined, reason);
    on.all = (from, text, n: number, name: string) => void (async () => pack(await this.answers.get(name)?.(...(unpack(text) as unknown[]))))()
      .then((said) => link.answer(from, n, SAID, said), (error) => (console.error(`${name}, for another copy:`, error), link.answer(from, n, FAILED, pack({}))));
  }

  /** Something that another copy asks of an object which is here, as far as that copy knows. */
  private async forAnother(from: string, n: number, kind: string, name: string, work: () => Promise<unknown>) {
    const link = this.link!;
    if (!this.has(kind, name) || !this.makers.has(kind)) return link.answer(from, n, GONE);
    try {
      await work();
    } catch (error) {
      const { name: _, message, stack: __, ...more } = error as Error;
      link.answer(from, n, FAILED, JSON.stringify({ value: { ...more, message, is: (error as Error).constructor?.name } })); // whatever else such an error has, it must not fail here too
    }
  }

  private said({ how, text }: { how: number; text: string }) {
    if (how === FAILED) {
      const { is, ...error } = unpack(text) as { is: string; message: string };
      throw Object.hasOwn(this.errors, is) ? this.errors[is]!(error) : new Error(error.message ?? "it failed at another copy of the site");
    }
    return how === GONE ? MOVED : unpack(text);
  }

  private async callThere(at: string, kind: string, name: string, method: string, given: unknown[]) {
    return this.said(await this.link!.ask(at, "call", pack(given), [kind, name, method]));
  }

  /** A browser's socket whose object is at another copy. What each side says goes on to the other, and pings are answered here. */
  private async openThere(at: string, kind: string, name: string, request: Request): Promise<Response | typeof MOVED> {
    const link = this.link!, id = ++this.made, ws = new LiveSocket();
    let reply: WebSocketRequestResponsePair | null = null;
    ws.owner = {
      heard: (_, data) => {
        if (reply && data === reply.request) return ws.send(reply.response);
        if (typeof data === "string") link.say(at, "says", data, id);
        else ws.close(1003, "only text");
      },
      closed: (_, code, reason) => {
        if (this.fronts.delete(id)) link.say(at, "leaves", reason, id, code);
      },
    };
    this.fronts.set(id, { ws, at }); // before the answer: what the object says first may come together with it
    const net = netOf(request.headers.get("cf-connecting-ip") ?? "local");
    try {
      const said = this.said(await link.ask(at, "open", JSON.stringify({ url: request.url, headers: [...request.headers], net }), [id, kind, name]));
      if (said !== MOVED && said.status === 101) return (reply = said.reply), upgrade(ws);
      this.fronts.delete(id);
      return said === MOVED ? MOVED : new Response(null, { status: said.status });
    } catch (error) {
      ws.closed(1006);
      throw error;
    }
  }

  /** Something that every copy answers for itself, such as who is connected there. */
  onAll(name: string, answer: (...asked: any[]) => unknown) {
    this.answers.set(name, answer);
  }

  /** Asks all copies, this one too. One that does not answer soon is left out. */
  async askAll<T>(name: string, ...asked: unknown[]): Promise<T[]> {
    const { link } = this, text = pack(asked);
    const others = link ? [...this.seen.there].filter((copy) => copy !== link.me) : [];
    const said = await Promise.allSettled([(async () => this.answers.get(name)?.(...asked))(), ...others.map(async (copy) => this.said(await link!.ask(copy, "all", text, [name], 1000)))]);
    return said.flatMap((one) => (one.status === "fulfilled" && one.value != null ? [one.value as T] : []));
  }
}
