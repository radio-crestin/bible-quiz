/** One browser in a game, as src/client/live.ts has it: it pings, tries again when it lost its connection, and comes back to its own place. It also checks all that the site tells it. */
import type { Lang } from "../../src/shared/text";
import { sameChoice } from "../../src/shared/score";
import { CLOSED, type Role, type ToClient, type ToServer, type View } from "../../src/shared/protocol";

export const now = () => performance.timeOrigin + performance.now(); // the same in every process of this machine

/** What was measured, in ms, by what it is; and what went wrong, counted. */
export class Notes {
  times: Record<string, number[]> = {};
  wrong: Record<string, number> = {};
  stories: Record<string, string> = {};
  time(what: string, ms: number) { (this.times[what] ??= []).push(Math.round(ms * 10) / 10); }
  /** `story`: what came before it. The first of each kind is kept, to be read. */
  bad(what: string, story?: string[]) {
    this.wrong[what] = (this.wrong[what] ?? 0) + 1;
    if (story) this.stories[what] ??= story.slice(-12).join("\n    ");
  }
}

export interface Where { at: string; origin: string; from: string }
export const headersOf = ({ origin, from }: Where) => ({ host: new URL(origin).host, origin, "x-forwarded-proto": "https", "cf-connecting-ip": from });
/** As `call` in src/client/api.ts: while Redis is away a game is only at one copy, and whoever came to another asks again. */
export async function askOn<T>(where: () => Where, ...asked: Parameters<typeof ask> extends [any, ...infer R] ? R : never) {
  for (let tries = 1; ; tries++) {
    const said = await ask<T>(where(), ...asked);
    if (said.status !== 503 || tries >= 12 || !(said.body as { again?: boolean }).again) return said;
    await Bun.sleep(300);
  }
}
export async function ask<T>(where: Where, method: string, path: string, body?: unknown, more: Record<string, string> = {}): Promise<{ status: number; body: T; headers: Headers }> {
  const answer = await fetch(where.at + path, { method, redirect: "manual", headers: { ...headersOf(where), ...(body !== undefined && { "content-type": "application/json" }), ...more }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const text = await answer.text();
  return { status: answer.status, headers: answer.headers, body: (/json/.test(answer.headers.get("content-type") ?? "") && text ? JSON.parse(text) : text) as T };
}

export class Phone {
  view: View | null = null;
  private readonly story: string[] = [];
  pass: { id: string; token: string } | null = null;
  refused: string | null = null;
  over = false;
  /** A copy of the site is about to end without a word: whoever was there loses the connection, and that is no fault. */
  static mayLose = false;
  /** When it was dropped on purpose, or by the site's restart: until it sees its place again. */
  private dropped = 0;
  private ws: WebSocket | null = null;
  private tries = 0;
  private patience = 8000;
  private heard = 0;
  private beat: ReturnType<typeof setInterval> | undefined;
  private sent: { index: number; choice: number[]; at: number; seen: boolean } | null = null;
  private points = 0;
  private hits = 0;
  private judged = -1;
  /** Its connection went since the last result it saw, so that it may have missed one; and since the last view. */
  private away = false;
  private returns = false;
  onView: (view: View, before: View | null) => void = () => {};

  constructor(private readonly where: () => Where, readonly code: string, readonly role: Role, private readonly notes: Notes, private readonly host?: string, private readonly lang: Lang = "ro") {}

  open() {
    if (this.over) return;
    const where = this.where(), began = now();
    const ws = (this.ws = new WebSocket(`${where.at.replace("http", "ws")}/-/games/${this.code}/ws`, { headers: headersOf(where) } as unknown as string[])); // Bun takes headers here
    setTimeout(() => {
      if (ws.readyState !== WebSocket.CONNECTING || this.ws !== ws) return;
      this.patience = Math.min(this.patience * 2, 32_000);
      this.notes.time("gave up connecting", now() - began);
      this.lost(ws);
    }, this.patience);
    ws.onopen = () => {
      this.patience = 8000;
      this.heard = Date.now();
      this.say({ t: "hello", role: this.role, id: this.pass?.id, token: this.role === "player" ? this.pass?.token : this.host, host: this.role === "player" ? this.host : undefined, lang: this.lang });
      for (let i = 0; i < 4; i++) setTimeout(() => this.ws === ws && this.say({ t: "clock", c: Date.now() }), i * 250);
      this.beat = setInterval(() => {
        if (Date.now() - this.heard > 20_000) return this.bad("silent for 20 s"), this.lost(ws);
        if (ws.readyState === WebSocket.OPEN) ws.send("ping");
      }, 10_000);
    };
    ws.onmessage = ({ data }) => {
      this.heard = Date.now();
      if (data === "pong") return;
      const m = JSON.parse(String(data)) as ToClient;
      if (this.asked && (m.t as string) === this.asked.for) this.notes.time(m.t as string, now() - this.asked.at), (this.asked = null);
      if (m.t === "view") this.see(m);
      else if (m.t === "joined") this.pass = { id: m.id, token: m.token };
      else if (m.t === "refused") (this.refused = m.why), this.bad(`refused: ${m.why}`);
    };
    ws.onclose = ({ code }) => {
      if (this.ws !== ws || this.over) return;
      this.tell(`closed: ${code}`);
      if (code === CLOSED.gone && this.view?.phase === "podium") this.over = true;
      else if (Object.values(CLOSED).includes(code as 4001)) (this.over = true), this.bad(`thrown out: ${code}`);
      else {
        if (code === 1012 || Phone.mayLose) this.dropped ||= now();
        else if (!this.dropped) this.bad(this.view ? `connection lost: ${code}` : `not let in: ${code}`);
        this.lost(ws);
      }
    };
  }

  private lost(ws: WebSocket) {
    if (this.over || this.ws !== ws) return;
    this.ws = null;
    this.away = this.returns = true;
    clearInterval(this.beat);
    ws.close();
    setTimeout(() => this.open(), Math.min(400 * 2 ** this.tries++, 5000) * (0.7 + Math.random() * 0.6));
  }

  /** The network goes, without a word to the site. */
  drop() {
    const { ws } = this;
    if (this.over || !ws) return;
    this.dropped = now();
    (ws as unknown as { terminate(): void }).terminate();
    this.lost(ws);
  }

  private bad(what: string) { this.notes.bad(what, this.story); }
  private tell(what: string) {
    this.story.push(`${(Date.now() % 1e6) / 1000} ${what}`);
    if (this.story.length > 30) this.story.splice(0, 15);
  }
  /** The test's time is over. */
  give() {
    if (!this.over && this.view?.phase !== "podium") this.bad(`stuck in ${this.view?.phase ?? "nothing yet"}`);
    this.close();
  }

  say(m: ToServer) {
    if (m.t !== "clock") this.tell(`says ${JSON.stringify(m).slice(0, 80)}${this.ws?.readyState === WebSocket.OPEN ? "" : ", to nobody"}`);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** As a person does who taps: what did not arrive while the connection was lost, they tap again. */
  answer(choice: number[]) {
    const index = this.view!.index;
    if (this.sent?.index === index) return;
    this.sent = { index, choice, at: now(), seen: false };
    this.say({ t: "answer", index, choice });
  }

  /** They tap once more. After a restart the question has its time again, so it may open only in a moment. */
  private again(sent: NonNullable<Phone["sent"]>, { index, opensAt }: View) {
    setTimeout(() => {
      sent.at = now();
      this.say({ t: "answer", index, choice: sent.choice });
    }, Math.max(0, opensAt - Date.now()) + 200 + Math.random() * 1000);
  }

  private asked: { for: string; at: number } | null = null;
  /** A list that the site makes for whoever opens it. */
  ask(what: "whoChose" | "places") {
    this.asked = { for: what === "whoChose" ? "chosen" : what, at: now() };
    this.say({ t: what } as unknown as ToServer);
  }

  close() {
    this.over = true;
    clearInterval(this.beat);
    this.ws?.close();
  }

  private see(view: View) {
    const before = this.view;
    this.view = view;
    this.tell(`sees ${view.phase} ${view.index}, ${view.players} players, ${view.answered} answered, own ${view.me?.choice}, opens ${(view.opensAt % 1e6) / 1000}, closes ${(view.closesAt % 1e6) / 1000}`);
    this.tries = 0;
    const { me, slide } = view;
    if (this.dropped && (this.role !== "player" || me || !this.pass)) this.notes.time("back", now() - this.dropped), (this.dropped = 0);
    if (this.pass && this.role === "player" && !me) this.bad("place lost");
    if (me && this.sent?.index === view.index) {
      if (me.choice && !this.sent.seen) {
        this.sent.seen = true;
        this.notes.time("answer", now() - this.sent.at);
        if (!sameChoice(me.choice, this.sent.choice)) this.bad("another answer than the one given");
      } else if (!me.choice && this.sent.seen && view.phase === "open") {
        // Games are saved four times a second: what came right before a copy was killed is given once more, as the question has its time again.
        if (!Phone.mayLose) this.bad("answer lost");
        else this.notes.time("had to answer again", now() - this.sent.at), (this.sent.seen = false), this.again(this.sent, view);
      }
      else if (!me.choice && this.returns && view.phase === "open") this.again(this.sent, view); // it was on its way when the connection went
    }
    if (view.phase === "open") this.returns = false; // alone, the question is asked anew first
    // Each question's result is what they answered, and the points add up.
    if (me?.result && view.phase === "reveal" && slide?.type === "question" && this.judged !== view.index) {
      this.judged = view.index;
      const mine = this.sent?.index === view.index ? this.sent : null;
      if (mine && !me.result.answered) this.bad(this.away ? "question over before they were back" : "answer lost");
      if (mine && me.result.answered && me.result.right !== sameChoice(mine.choice, slide.correct!)) this.bad("judged wrongly");
      this.points += me.result.points;
      this.hits += Number(me.result.right);
      if (this.away ? me.score < this.points || me.hits < this.hits : me.score !== this.points || me.hits !== this.hits) this.bad("points do not add up");
      [this.points, this.hits, this.away] = [me.score, me.hits, false];
    }
    this.onView(view, before);
  }
}
