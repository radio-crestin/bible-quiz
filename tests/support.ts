import type { Counted, Taken } from "../scripts/local/mailbox";
import { Database } from "../src/host/db";
import type { Role, ToClient, ToServer, View } from "../src/shared/protocol";

/** The site under test: `TEST_URL`, or the one `bun run dev` serves. */
export const SITE = process.env.TEST_URL ?? "http://127.0.0.1:8787";
/**
 * Nobody started what these tests need: one sentence that says how, in place of a failure from each of them.
 * Only before the first answer, and never in a run whose site was seen to answer (TEST_STARTED, scripts/test-full.ts): one that goes away later fails the tests, as it should.
 */
function notStarted(what: string): never {
  console.error(`\nThese tests need ${what}, and none answers: run them as \`bun run test:full ${Bun.main.match(/[^/]+\/[^/]+\.test\.ts$/)?.[0] ?? "tests/live.test.ts"}\`, with as many files as you like, which starts a site and a database of its own.\n`);
  process.exit(1);
}
if (!process.env.TEST_STARTED && !(await fetch(`${SITE}/api/site`, { signal: AbortSignal.timeout(10_000) }).then(() => true, (error) => error.name === "TimeoutError"))) notStarted(`a site at ${SITE}`);
/** The address it had before it moved: see MOVED_FROM in src/settings.ts, and scripts/dev.ts. */
export const OLD_SITE = process.env.TEST_OLD_URL ?? SITE.replace("127.0.0.1", "localhost");

/** What `bun run dev` starts in Telnyx's place, next to the site: scripts/local/mailbox.ts. */
export const BOX = process.env.TEST_MAILBOX ?? SITE.replace(/\d+$/, (port) => String(Number(port) + 1));
export const mailsTo = async (part: string) => ((await (await fetch(`${BOX}/mails`)).json()) as Taken[]).filter((mail) => mail.to[0]!.includes(part));
/**
 * The steps taken from then on that would have gone to PostHog, in the order of their times as it has them, once the last of them is one that `ends` it: they go out some seconds later, together.
 * With several copies of the site (COPIES) each sends its own, so what the others were told before may come up to so many seconds after.
 */
export async function stepsSince(began: string, ends: (step: Counted) => boolean) {
  const steps = async () => ((await (await fetch(`${BOX}/steps`)).json()) as Counted[]).filter((s) => s.timestamp >= began).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  for (const end = Date.now() + 15_000; !(await steps()).some(ends) && Date.now() < end; ) await Bun.sleep(100);
  if (Number(process.env.COPIES ?? 1) > 1) await Bun.sleep(5500); // EVERY_MS in src/worker/posthog.ts
  return steps();
}
/** Until so many emails came: they go out after the answer. */
export async function came(part: string, count: number) {
  for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(50)) if ((await mailsTo(part)).length >= count) break;
  return mailsTo(part);
}
/** What a link in an email opens the page with. */
export const keyIn = (mail: Taken) => mail.text_body.match(/\/new-password#([\w-]+)/)![1]!;

/** Someone at a browser: their cookies, and the site's own origin on every request. */
export class Person {
  private cookies = new Map<string, string>();
  /** An address of their own: sign-up is limited per address. (Cloudflare sets this header itself: a visitor cannot.) */
  readonly address = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 250)).join(".");

  constructor(private site = SITE) {}

  /** The same browser at another copy of the site. */
  at(site: string) { this.site = site; }

  /** The answer itself, not yet read. */
  async raw(method: string, path: string, body?: unknown, more: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = { origin: this.site, "cf-connecting-ip": this.address, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...more };
    const bytes = body instanceof Uint8Array;
    if (body !== undefined) headers["content-type"] = bytes ? "application/octet-stream" : "application/json";
    const response = await fetch(this.site + path, { method, headers, redirect: "manual", body: body === undefined ? undefined : bytes ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) });
    for (const line of response.headers.getSetCookie()) {
      const [name, ...value] = line.split(";")[0]!.split("=");
      this.cookies.set(name!, value.join("="));
    }
    return response;
  }

  async send(method: string, path: string, body?: unknown, more?: Record<string, string>): Promise<{ status: number; body: any; location: string | null }> {
    const response = await this.raw(method, path, body, more);
    const text = await response.text();
    return { status: response.status, location: response.headers.get("location"), body: text && response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
  }

  static async signedUp(name: string, email = `${name}-${crypto.randomUUID()}@example.com`, site = SITE): Promise<Person> {
    const person = new Person(site);
    const { status, body } = await person.send("POST", "/api/auth/sign-up/email", { name, email, password: "o-parola-buna" });
    if (status !== 200) throw new Error(`sign-up: ${status} ${JSON.stringify(body)}`);
    return person;
  }
}

/** One SQL statement for the database of the site under test, on this machine only: `bun run test:full` says where it is. */
export const database = new Database(process.env.TEST_DATABASE_URL ?? "postgres://postgres:local@127.0.0.1:5432/postgres");
let answered = Boolean(process.env.TEST_STARTED);
export async function sql(statement: string): Promise<any[]> {
  try {
    const { rows } = await database.pool.query(statement);
    answered = true;
    return rows;
  } catch (error) {
    if (!answered && (error as { code?: string }).code === "ECONNREFUSED") notStarted("the site's database at 127.0.0.1:5432, or at TEST_DATABASE_URL");
    throw error;
  }
}

/** How a socket is asked for: by /api/ or by the way of the site's own pages, and from which internet address. `also`: said in the same breath as who they are. */
type Asked = { way?: string; from?: Record<string, string>; also?: ToServer };

let people = 0;
/** One socket in a game. `heard` keeps every message exactly as it came. */
export class Seat {
  readonly heard: string[] = [];
  view: View | null = null;
  joined: { id: string; token: string } | null = null;
  closed: number | null = null;
  private waiting: (() => void)[] = [];

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = ({ data }) => {
      this.heard.push(String(data));
      const m = JSON.parse(String(data)) as ToClient;
      if (m.t === "view") this.view = m;
      if (m.t === "joined") this.joined = m;
      this.wake();
    };
    ws.onclose = ({ code }) => {
      this.closed = code;
      this.wake();
    };
  }

  /** A host and a big screen are here once they see something, or are refused: a page has no buttons before that, and a host's key is looked at first. */
  static async open(code: string, hello: Omit<Extract<ToServer, { t: "hello" }>, "t">, site = SITE, { way = "/-/", from, also }: Asked = {}): Promise<Seat> {
    const ws = new WebSocket(`${site.replace("http", "ws")}${way}games/${code}/ws`, { headers: from ?? {} } as unknown as string[]); // Bun takes headers here, which the browser's types do not know
    const seat = new Seat(ws);
    await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
    seat.say({ t: "hello", ...hello });
    if (also) seat.say(also);
    if (hello.role !== "player") await seat.until((s) => s.heard.length > 0 || s.closed !== null);
    return seat;
  }

  /** Joins with a name, one that nobody else in these tests has unless it is given. `key`: online, for an account's result on the leaderboard; `shown`: only for the others in the game to see the name. */
  static async player(code: string, { name = `Ana ${++people}`, key, rated, guest, shown, host, ...asked }: { name?: string; key?: string; rated?: string; guest?: string; shown?: boolean; host?: string } & Asked = {}, site = SITE): Promise<Seat> {
    const seat = await Seat.open(code, { role: "player", host }, site, asked);
    seat.say({ t: "join", name, key, rated, guest, shown });
    await seat.until((s) => s.joined !== null && s.view?.me !== undefined);
    return seat;
  }

  get name() {
    return this.view!.me!.name;
  }

  say(m: ToServer) {
    this.ws.send(JSON.stringify(m));
  }

  /** The host's button, as pressed on what they see now. */
  next() {
    this.say({ t: "next", phase: this.view!.phase, index: this.view!.index });
  }

  answer(...choice: number[]) {
    this.say({ t: "answer", index: this.view!.index, choice });
  }

  /** What they type, where the question asks for it. */
  write(said: string) {
    this.say({ t: "answer", index: this.view!.index, choice: said });
  }

  async until(done: (seat: Seat) => boolean, ms = 8000): Promise<void> {
    const end = Date.now() + ms;
    while (!done(this)) {
      if (Date.now() > end) throw new Error(`waited ${ms} ms for ${done}; last: ${this.heard.at(-1)}; closed: ${this.closed}`);
      await new Promise<void>((ok) => {
        const timer = setTimeout(ok, end - Date.now() + 1);
        this.waiting.push(() => (clearTimeout(timer), ok()));
      });
    }
  }

  phase(phase: View["phase"], index?: number) {
    return this.until((s) => s.view?.phase === phase && (index === undefined || s.view.index === index));
  }

  leave() {
    this.ws.close();
  }

  private wake() {
    for (const go of this.waiting.splice(0)) go();
  }
}

/** A ready quiz whose questions have one right answer each. */
export const READY = "rc-people-joseph-1";

export type { Role };
