import type { Taken } from "../scripts/mailbox";
import type { Names, Role, ToClient, ToServer, View } from "../src/shared/protocol";

/** The site under test: `TEST_URL`, or the one `bun run dev` serves. */
export const SITE = process.env.TEST_URL ?? "http://127.0.0.1:8787";
/** The address it had before it moved: see MOVED_FROM in wrangler.jsonc, and scripts/dev.ts. */
export const OLD_SITE = process.env.TEST_OLD_URL ?? SITE.replace("127.0.0.1", "localhost");

/** What `bun run dev` starts in the place of the emails' proxy, next to the site: scripts/mailbox.ts. */
export const BOX = process.env.TEST_MAILBOX ?? SITE.replace(/\d+$/, (port) => String(Number(port) + 1));
export const mailsTo = async (part: string) => ((await (await fetch(`${BOX}/mails`)).json()) as Taken[]).filter((mail) => mail.to[0]!.includes(part));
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

  constructor(private readonly site = SITE) {}

  async send(method: string, path: string, body?: unknown, more: Record<string, string> = {}): Promise<{ status: number; body: any; location: string | null }> {
    const headers: Record<string, string> = { origin: this.site, "cf-connecting-ip": this.address, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...more };
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(this.site + path, { method, headers, redirect: "manual", body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of response.headers.getSetCookie()) {
      const [name, ...value] = line.split(";")[0]!.split("=");
      this.cookies.set(name!, value.join("="));
    }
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

/**
 * One SQL statement for the database of the site under test, on this machine only: `wrangler dev` runs it inside the site.
 * Never `wrangler d1 execute`, a second process on the same file: now and then the database is then locked, for the test or for the site, which answers 500.
 */
export const sql = async (statement: string): Promise<any[]> => {
  const databases = `${SITE}/cdn-cgi/local/explorer/api/d1/database`;
  const { result: [db] } = await (await fetch(databases)).json() as { result: [{ uuid: string }] };
  const response = await fetch(`${databases}/${db.uuid}/raw`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sql: statement }) });
  const { success, errors, result } = await response.json() as { success: boolean; errors: unknown; result: [{ results: { columns: string[]; rows: unknown[][] } }] };
  if (!success) throw new Error(`${response.status} ${JSON.stringify(errors)}: ${statement.slice(0, 200)}`);
  const [{ results: { columns, rows } }] = result;
  return rows.map((row) => Object.fromEntries(row.map((value, i) => [columns[i], value])));
};

/** How a socket is asked for: by /api/ or by the way of the site's own pages, and from which internet address. */
type Asked = { way?: string; from?: Record<string, string> };

/** One socket in a game. `heard` keeps every message exactly as it came. */
export class Seat {
  readonly heard: string[] = [];
  view: View | null = null;
  joined: { id: string; token: string } | null = null;
  readonly offered: Names[] = []; // "join" takes a name of the last two
  closed: number | null = null;
  private waiting: (() => void)[] = [];

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = ({ data }) => {
      this.heard.push(String(data));
      const m = JSON.parse(String(data)) as ToClient;
      if (m.t === "view") this.view = m;
      if (m.t === "joined") this.joined = m;
      if (m.t === "names") this.offered.push(m);
      this.wake();
    };
    ws.onclose = ({ code }) => {
      this.closed = code;
      this.wake();
    };
  }

  static async open(code: string, hello: Omit<Extract<ToServer, { t: "hello" }>, "t">, site = SITE, { way = "/api/", from }: Asked = {}): Promise<Seat> {
    const ws = new WebSocket(`${site.replace("http", "ws")}${way}games/${code}/ws`, { headers: from ?? {} } as unknown as string[]); // Bun takes headers here, which the browser's types do not know
    const seat = new Seat(ws);
    await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
    seat.say({ t: "hello", ...hello });
    return seat;
  }

  /** Joins with a name the site offers; `name` is that one afterwards. `key`: online, agrees to be on the leaderboard. */
  static async player(code: string, { lang = "ro", kind = "woman", key, host, ...asked }: { lang?: "ro" | "en"; kind?: keyof Names; key?: string; host?: string } & Asked = {}): Promise<Seat> {
    const seat = await Seat.open(code, { role: "player", host }, SITE, asked);
    seat.say({ t: "names", lang });
    await seat.until((s) => s.offered.length > 0);
    seat.say({ t: "join", name: seat.offered[0]![kind], key });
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

export type { Role };
