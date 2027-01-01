/**
 * What passes between the copies of the site, through Redis: calls to an object that another copy has, what its sockets say and hear, and the counts that are one for all of them.
 * Nothing stays there that anybody would miss. Redis says each thing once, and only to whoever listens at that moment: a copy that lost its connection may have missed some of it.
 * So then all that it had under way with the others ends, on both sides, and the browsers connect again.
 */
import { RedisClient } from "bun";

const EVERYONE = "all";
const BEAT_MS = 1000;
const SILENT_MS = 5000; // a Redis that says nothing for so long is gone, also when its connection never ended
const AGAIN_MS = [100, 250, 500, 1000, 2000]; // before each new try to connect
const ANSWER_MS = 20_000; // for what another copy does for us
const SOON_MS = 250; // for what Redis itself is asked: a visitor waits for it
const PORTION = 1_000_000; // letters in one message at most, but for a single longer one

/** What is said to be answered. Its number comes first of what is its own. */
const QUESTIONS = new Set(["call", "open", "all"]);

const nothing = () => {}; // never null: Bun's client then has no `close` any more

/** Another copy has it, and cannot be asked now. */
export class Away extends Error {
  constructor(why = "another copy of the site has it, and does not answer") { super(why); }
}

/** Nobody heard it: that copy has just stopped. So it was not done either, and may be asked of the next one. */
export class Unheard extends Away {}

/** One thing said: what it is, how many letters of the text are its own, and the rest of it. */
type Frame = [what: string, letters: number, ...more: unknown[]];
export type Hear = (from: string, text: string, ...more: any[]) => void;

export class Link {
  /** The name of this copy, a new one each time it starts. */
  readonly me = crypto.randomUUID().slice(0, 8);
  up = false;
  /** What is done when something is said, by its name. */
  readonly on: Record<string, Hear> = {};
  /** What went on with this copy is over, null for all of them. */
  lost: (who: string | null) => void = () => {};
  /** Redis is there again, and has forgotten all it had. */
  back = () => {};
  private ends: { listens: RedisClient; says: RedisClient } | null = null;
  private readonly out = new Map<string, { frames: Frame[]; texts: string[]; letters: number }>();
  private readonly asked = new Map<number, { of: string; what: string; heard?: boolean; gone?: boolean; ok: (said: { how: number; text: string }) => void; no: (why: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private readonly marks = new Map<number, () => void>();
  private readonly owed = new Set<string>(); // what others asked and have no answer to yet
  private readonly left = new Set<string>(); // copies that said they hear nothing any more
  private count_ = 0;
  private closed = false;
  private tries = 0;
  private heard = 0;
  private looked = 0;
  private beat: ReturnType<typeof setInterval> | null = null;

  /** `name`: before all that is ours in this Redis, as others may use it too. */
  constructor(private readonly url: string, private readonly name = "quiz") {
    this.on.new = (from) => this.gone(from);
    // It has stopped. Its answers came before this: what has none it never heard, so that may be asked of the next copy, but for what it was still at work on.
    this.on.bye = (from, _, ...atWork: number[]) => {
      this.left.add(from);
      for (const [n, { of }] of this.asked) if (of === from) this.end(n, atWork.includes(n) ? new Away() : new Unheard());
    };
    this.on.answer = (_, text, n: number, how: number) => {
      const one = this.asked.get(n);
      if (!one) return;
      this.asked.delete(n);
      clearTimeout(one.timer);
      one.ok({ how, text });
    };
  }

  /** The first try to connect, whatever comes of it: a copy works without the others too, for those who find their game in it. */
  async start() {
    await this.connect();
    this.beat = setInterval(() => {
      const now = Date.now(), late = now - this.looked > SILENT_MS / 2; // this process was held up itself, and could hear nobody
      this.looked = now;
      if (!this.up) return;
      if (late) this.heard = now;
      if (now - this.heard > SILENT_MS) return this.down(this.ends, "it says nothing");
      this.say(this.me, "beat");
    }, BEAT_MS);
  }

  private async connect() {
    if (this.closed) return;
    const make = () => new RedisClient(this.url, { autoReconnect: false, enableOfflineQueue: false, connectionTimeout: 3000 });
    const ends = { listens: make(), says: make() };
    try {
      await Promise.all([ends.listens.connect(), ends.says.connect()]);
      for (const to of [this.me, EVERYONE]) await ends.listens.subscribe(`${this.name}:${to}`, (said) => this.hear(said));
      if (this.closed) throw new Error("closed");
      ends.listens.onclose = ends.says.onclose = (error) => this.down(ends, error?.message);
      if (!ends.listens.connected || !ends.says.connected) throw new Error("lost again");
    } catch (error) {
      for (const one of Object.values(ends)) one.onclose = nothing, one.close();
      return this.later((error as Error).message);
    }
    const again = this.tries > 0;
    this.tries = 0;
    [this.ends, this.up, this.heard, this.looked] = [ends, true, Date.now(), Date.now()];
    this.say(EVERYONE, "new"); // first of all: whatever the others still had under way with us is over
    if (again) console.log("Redis is back"), this.back();
  }

  private later(why = "") {
    if (this.closed) return;
    if (!this.tries) console.error("Redis does not answer, and is tried again:", why);
    setTimeout(() => void this.connect(), AGAIN_MS[Math.min(this.tries++, AGAIN_MS.length - 1)]);
  }

  private down(ends: Link["ends"], why?: string) {
    if (!ends || this.ends !== ends) return;
    [this.ends, this.up] = [null, false];
    for (const one of Object.values(ends)) one.close();
    this.out.clear();
    this.gone(null);
    this.later(why);
  }

  /** Once all that the others had said by now is heard here. What Redis itself is asked comes back another way, and may be here before it. */
  async heardAll() {
    if (!this.up) return;
    const n = ++this.count_;
    await new Promise<void>((ok) => {
      const timer = setTimeout(ok, 1000); // Redis may be gone just now, which ends it all in another way
      this.marks.set(n, () => (clearTimeout(timer), ok()));
      this.say(this.me, "mark", "", n);
    });
    this.marks.delete(n);
  }

  /** Nothing more comes of what went on with this copy: it stopped, or either of us may have missed something. */
  gone(who: string | null) {
    for (const [n, one] of this.asked) {
      if (who && one.of !== who) continue;
      if (who && !one.heard) one.gone = true; // Redis is about to say whether it was heard at all: if not, the next copy may be asked
      else this.end(n, new Away());
    }
    this.lost(who);
  }

  private end(n: number, why: Error) {
    const one = this.asked.get(n)!;
    this.asked.delete(n);
    clearTimeout(one.timer);
    one.no(why);
  }

  // ---------------------------------------------------------------- what the copies say

  /** Says it to one copy. All that is said in the same moment goes together, in its order; the same text for many sockets, one after the other, goes once. */
  say(to: string, what: string, text = "", ...more: unknown[]) {
    if (!this.up) return;
    let box = this.out.get(to);
    if (!box) {
      if (!this.out.size) setImmediate(() => this.sendAll());
      this.out.set(to, (box = { frames: [], texts: [], letters: 0 }));
    }
    const last = box.frames.at(-1);
    if (what === "hears" && last?.[0] === what && last[1] === text.length && box.texts.at(-1) === text) return void last.push(...more);
    box.frames.push([what, text.length, ...more]);
    box.texts.push(text);
    if ((box.letters += text.length) > PORTION) this.out.delete(to), this.send(to, box);
  }

  sayAll(what: string, text = "", ...more: unknown[]) { this.say(EVERYONE, what, text, ...more); }

  /** Says it, and waits for what comes back. */
  ask(to: string, what: string, text: string, more: unknown[], within = ANSWER_MS): Promise<{ how: number; text: string }> {
    return new Promise((ok, no) => {
      if (!this.up) return no(new Away());
      if (this.left.has(to)) return no(new Unheard());
      const n = ++this.count_;
      this.asked.set(n, { of: to, what, ok, no, timer: setTimeout(() => (this.asked.delete(n), no(new Away())), within) });
      this.say(to, what, text, n, ...more);
    });
  }

  /** To a question of another copy. `how`: a number that the two agree on. */
  answer(to: string, n: number, how: number, text = "") {
    this.owed.delete(`${to} ${n}`);
    this.say(to, "answer", text, n, how);
  }

  private sendAll() {
    const all = [...this.out];
    this.out.clear();
    for (const [to, box] of all) this.send(to, box);
  }

  private send(to: string, { frames, texts }: { frames: Frame[]; texts: string[] }) {
    // Its texts come after it as they are: put in as JSON inside JSON, each of their quotes would be written and read once more.
    this.ends?.says.publish(`${this.name}:${to}`, `${JSON.stringify([this.me, frames])}\n${texts.join("")}`).then((ears) => {
      if (to === EVERYONE) return;
      for (const [what, , n] of frames) {
        const one = this.asked.get(n as number);
        if (one?.of !== to || one.what !== what) continue;
        one.heard = ears > 0;
        if (!ears) this.end(n as number, new Unheard());
        else if (one.gone) this.end(n as number, new Away());
      }
    }, nothing); // that the connection ended is heard from itself
  }

  private hear(said: string) {
    const head = said.indexOf("\n");
    const [from, frames] = JSON.parse(said.slice(0, head)) as [string, Frame[]];
    if (from === this.me) {
      for (const [what, , n] of frames) if (what === "mark") this.marks.get(n as number)?.();
      return void (this.heard = Date.now());
    }
    let at = head + 1;
    for (const [what, letters, ...more] of frames) {
      const text = said.slice(at, (at += letters));
      if (this.closed && what !== "answer") continue; // whoever asks this one now is told that it was not heard
      if (QUESTIONS.has(what)) this.owed.add(`${from} ${more[0]}`);
      try {
        this.on[what]?.(from, text, ...more); // a copy of the next version may say more than this one knows
      } catch (error) {
        console.error(`said by another copy, ${what}:`, error);
      }
    }
  }

  // ---------------------------------------------------------------- what Redis itself does

  private async soon<T>(work: ((redis: RedisClient) => Promise<T>)): Promise<T | null> {
    if (!this.ends) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((ok) => (timer = setTimeout(ok, SOON_MS, null)));
    return Promise.race([work(this.ends.says).catch(() => null), late]).finally(() => clearTimeout(timer));
  }

  /** One more of this, and how many that makes for all copies together, until `seconds` after the first. Null when Redis does not say. */
  async count(what: string, seconds: number): Promise<number | null> {
    const key = `${this.name}:count:${what}`;
    return this.soon((redis) => {
      const n = redis.incr(key);
      // Said in the same moment, and with each: a connection that ends after the first alone would leave a count that is never forgotten.
      void redis.send("EXPIRE", [key, `${seconds}`, "NX"]).catch(nothing);
      return n;
    });
  }

  /** One of `most` places, for all copies together: its name, for `free`; false when all are taken. After `seconds` it is free by itself, as whoever had it may have died. Null when Redis does not say. */
  async take(what: string, most: number, seconds: number): Promise<string | false | null> {
    for (let n = 0; n < most; n++) {
      const name = `${this.name}:place:${what} ${n}`, got = await this.soon((redis) => redis.set(name, this.me, "EX", seconds, "NX").then((said) => said === "OK"));
      if (got !== false) return got && name;
    }
    return false;
  }
  free(name: string) { void this.soon((redis) => redis.del(name)); }

  /** Whether that copy listens. A program that died does not, from the first moment on; when Redis does not say, it may well live. */
  async lives(copy: string): Promise<boolean> {
    const said = await this.soon((redis) => redis.send("PUBSUB", ["NUMSUB", `${this.name}:${copy}`]) as Promise<[string, number]>);
    return !said || Number(said[1]) > 0;
  }

  /** Something small that every copy may need for a while, and that never changes under its name. */
  async put(what: string, value: string, seconds: number) { await this.soon((redis) => redis.set(`${this.name}:${what}`, value, "EX", seconds)); }
  async get(what: string): Promise<string | null> { return this.soon((redis) => redis.get(`${this.name}:${what}`)); }

  /** Takes no more questions, and says so after its last answers. Whoever was told that Redis had passed a question on cannot know that it came to nobody: Bun's client drops what comes while it unsubscribes. */
  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.beat) clearInterval(this.beat);
    const { ends } = this;
    if (ends) {
      const soon = (work: Promise<unknown>) => Promise.race([work.catch(nothing), new Promise((ok) => setTimeout(ok, SOON_MS))]);
      await new Promise((ok) => setTimeout(ok, 20)); // the answers to what came before are made
      this.sendAll();
      const at = new Map<string, number[]>();
      for (const one of this.owed) { const [who, n] = one.split(" "); at.set(who!, [...(at.get(who!) ?? []), Number(n)]); }
      for (const [who, ns] of at) this.say(who, "bye", "", ...ns);
      this.sendAll();
      this.sayAll("bye"); // those above know it already, and have nothing left to end
      this.sendAll();
      await soon(ends.says.ping());
      await soon(Promise.all([this.me, EVERYONE].map((to) => ends.listens.unsubscribe(`${this.name}:${to}`))));
      ends.listens.onclose = ends.says.onclose = nothing;
      for (const one of Object.values(ends)) one.close();
    }
    [this.ends, this.up] = [null, false];
    for (const { no, timer } of this.asked.values()) clearTimeout(timer), no(new Away());
    this.asked.clear();
  }
}
