import { DurableObject } from "cloudflare:workers";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { CLOSED, type Names, type Role, type ToClient, type ToServer, type Tune } from "../shared/protocol";
import { POINTS_ONCE } from "../shared/limits";
import type { Slide } from "../shared/quiz";
import type { Text } from "../shared/text";
import { type Answer, Game, MAX_PLAYERS, type Player, type Played, type State } from "./game";
import { twoNames } from "./names";

const HOUR = 3_600_000;
const IDLE_MS = 6 * HOUR; // a room nobody moved for this long is deleted
const OVER_MS = HOUR; // and one whose game is over, sooner
const MAX_SOCKETS = MAX_PLAYERS + 100;
const MAX_MESSAGE = 1000;
const BURST = 30; // messages a socket may send in BURST_MS
const BURST_MS = 5000;

/** Who is behind a socket. Kept with the socket, so that it survives the room going to sleep. */
interface Seat { role: Role | null; id: string | null; host: boolean; names?: Names } // `names`: offered, and not joined with yet

export const secretHash = (secret: string) => createHash("sha256").update(secret).digest("hex");
export const newSecret = () => randomBytes(18).toString("base64url");
const matches = (secret: unknown, hash: string) =>
  typeof secret === "string" && timingSafeEqual(Buffer.from(secretHash(secret)), Buffer.from(hash));

/** A game that was going on when the site changed may still say its points in words. */
const asNow = (s: Slide): Slide => (s.type === "question" && typeof s.points === "string" ? { ...s, points: POINTS_ONCE[s.points as keyof typeof POINTS_ONCE] } : s);

/** One live game: everyone's sockets, the clock, and what must outlive a restart. */
export class GameRoom extends DurableObject<Env> {
  private game: Game | null = null;
  private hostHash = "";
  private music: Tune | undefined;
  private seats = new Map<WebSocket, Seat>();
  private pace = new WeakMap<WebSocket, { from: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const kv = ctx.storage.kv;
    const state = kv.get<Omit<State, "slides">>("state");
    if (state) {
      const players = kv.get<Player[]>("players") ?? [];
      const answers = [...kv.list<Answer>({ prefix: "a:" })].map(([k, a]) => [k.slice(2), a] as const);
      this.game = new Game({ ...state, slides: (kv.get<Slide[]>("slides") ?? []).map(asNow) }, new Map(players.map((p) => [p.id, p])), new Map(answers));
      this.hostHash = kv.get<string>("host") ?? "";
      this.music = kv.get<Tune>("music");
    }
    for (const ws of ctx.getWebSockets()) this.seats.set(ws, ws.deserializeAttachment() as Seat);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** False when this code has a game already. `at`: the address of the site where it is made. */
  async create(code: string, quiz: Played, hostHash: string, at: string): Promise<boolean> {
    if (this.game) return false;
    this.game = Game.create(code, quiz, Date.now());
    this.hostHash = hostHash;
    this.ctx.storage.kv.put("slides", quiz.slides);
    this.ctx.storage.kv.put("host", hostHash);
    this.ctx.storage.kv.put("at", at);
    this.save();
    return true;
  }

  /** The site's address where this game was made, "" if that was before it was written down, null without a game. */
  async madeAt(): Promise<string | null> {
    return this.game && (this.ctx.storage.kv.get<string>("at") ?? "");
  }

  /** Another quiz for the people already here, once this one is over. */
  async change(token: unknown, quiz: Played): Promise<"missing" | "host" | "playing" | null> {
    if (!this.game) return "missing";
    if (!matches(token, this.hostHash)) return "host";
    if (this.game.state.phase !== "podium" && this.game.state.phase !== "lobby") return "playing";
    const now = Date.now();
    this.game.again(now, quiz);
    this.ctx.storage.kv.put("slides", quiz.slides);
    this.changed(now);
    return null;
  }

  async peek(): Promise<{ title: Text; over: boolean } | null> {
    return this.game && { title: this.game.state.title, over: this.game.state.phase === "podium" };
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 426 });
    if (this.seats.size >= MAX_SOCKETS && !this.makeRoom()) return new Response(null, { status: 503 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (this.game) this.sit(server, { role: null, id: null, host: false });
    else server.close(CLOSED.gone, "no such game");
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const now = Date.now();
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE || this.tooFast(ws, now)) return ws.close(1008, "too much");
    let message: ToServer;
    try {
      message = JSON.parse(raw);
    } catch {
      return ws.close(1008, "not understood");
    }
    const seat = this.seats.get(ws);
    if (!this.game || !seat) return ws.close(CLOSED.gone, "no such game");
    this.handle(ws, seat, message, now);
  }

  override async webSocketClose(ws: WebSocket) {
    this.leave(ws);
  }

  override async webSocketError(ws: WebSocket) {
    this.leave(ws);
  }

  override async alarm() {
    const now = Date.now();
    if (!this.game || now >= this.expires) return this.end();
    if (this.game.tick(now)) this.changed(now);
    else await this.schedule();
  }

  private handle(ws: WebSocket, seat: Seat, m: ToServer, now: number) {
    const game = this.game!;
    switch (m?.t) {
      case "clock":
        return send(ws, { t: "clock", c: Number(m.c), s: now });
      case "hello":
        return this.hello(ws, m, now);
      case "names": {
        if (seat.role !== "player" || seat.id) return;
        const offered = new Set([...this.seats.values()].flatMap((s) => (s.names ? Object.values(s.names) : [])));
        const names = twoNames(m.lang, (n) => offered.has(n) || game.hasName(n));
        this.sit(ws, { ...seat, names });
        return send(ws, { t: "names", ...names });
      }
      case "join": {
        if (seat.role !== "player" || seat.id || !seat.names || !Object.values(seat.names).includes(m.name)) return;
        const token = newSecret();
        // The number gives each person of a room a face of their own: see Avatar.
        const id = `${Number(game.state.code) + game.players.size}-${crypto.randomUUID()}`;
        const player = game.join(id, m.name, secretHash(token), this.here(), now);
        if (typeof player === "string") return send(ws, { t: "refused", why: player });
        this.sit(ws, { ...seat, id: player.id, names: undefined });
        this.savePlayers();
        send(ws, { t: "joined", id: player.id, token });
        this.show(ws, now);
        return this.crowd(now);
      }
      case "answer":
        if (!seat.id || !Array.isArray(m.choice) || !game.answer(seat.id, m.index, m.choice, now)) return;
        this.ctx.storage.kv.put("a:" + seat.id, game.answers.get(seat.id)!);
        this.show(ws, now);
        return this.closeIfDone(now) || this.tally();
      case "next":
        if (seat.host && game.next(m.phase, m.index, now)) this.changed(now);
        return;
      case "music": {
        const { choice, loud, off } = m;
        if (!seat.host || typeof choice !== "string" || !/^[a-z-]{1,40}$/.test(choice) || !(loud >= 0 && loud <= 100) || typeof off !== "boolean") return;
        const { music } = this;
        if (music && music.choice === choice && music.loud === loud && music.off === off) return;
        this.ctx.storage.kv.put("music", (this.music = { choice, loud: Number(loud), off }));
        for (const [other, s] of this.seats) if (s.role === "screen") this.show(other, now);
        return;
      }
      case "auto":
        if (!seat.host || typeof m.on !== "boolean") return;
        game.setAuto(m.on, now);
        return this.changed(now);
      case "kick":
        if (!seat.host || typeof m.id !== "string" || !game.remove(m.id)) return;
        this.ctx.storage.kv.delete("a:" + m.id);
        for (const [other, s] of this.seats) if (s.id === m.id) this.drop(other, CLOSED.removed, "removed");
        return this.closeIfDone(now) || this.changed(now); // everyone's place may be another now
      case "end":
        if (!seat.host) return;
        if (game.state.phase === "podium" || game.state.phase === "lobby") return this.end();
        game.finish(now);
        return this.changed(now);
      case "again":
        if (!seat.host || game.state.phase !== "podium") return;
        game.again(now);
        return this.changed(now);
    }
  }

  private hello(ws: WebSocket, m: Extract<ToServer, { t: "hello" }>, now: number) {
    if (this.seats.get(ws)?.role) return; // said once: a socket is one person
    if (m.role === "host" || m.role === "screen") {
      const host = matches(m.token, this.hostHash);
      if (m.role === "host" && !host) return send(ws, { t: "refused", why: "host" });
      this.sit(ws, { role: m.role, id: null, host });
      this.show(ws, now);
      if (m.role === "screen") this.crowd(now);
      return;
    }
    if (m.role !== "player") return;
    const player = typeof m.id === "string" ? this.game!.players.get(m.id) : undefined;
    const known = player && matches(m.token, player.secret);
    if (known) for (const [other, s] of this.seats) if (s.id === player.id && other !== ws) this.drop(other, CLOSED.elsewhere, "opened elsewhere");
    this.sit(ws, { role: "player", id: known ? player.id : null, host: false });
    this.show(ws, now);
    if (known) this.crowd(now);
  }

  private closeIfDone(now: number): boolean {
    if (!this.game?.allAnswered(this.here())) return false;
    this.game.close(now);
    this.changed(now);
    return true;
  }

  private leave(ws: WebSocket) {
    const seat = this.seats.get(ws);
    this.seats.delete(ws);
    if (!this.game || !(seat?.id || seat?.role === "screen")) return;
    const now = Date.now();
    const player = this.game.players.get(seat.id ?? "");
    if (player) {
      player.left = now;
      this.savePlayers();
    }
    this.crowd(now);
  }

  /** A new phase: kept, timed, and shown to everyone at once. */
  private changed(now: number) {
    this.save();
    for (const ws of this.seats.keys()) this.show(ws, now);
  }

  private show(ws: WebSocket, now: number) {
    const seat = this.seats.get(ws);
    if (!seat?.role) return;
    const view = this.game!.view(seat.role, now, this.here(), seat.id ?? undefined);
    if (!seat.host) view.next = null; // a screen opened from the link shows the game, and cannot lead it
    if (seat.role === "screen") view.music = this.music;
    if (seat.role === "host") view.screens = [...this.seats.values()].filter((s) => s.role === "screen").length;
    send(ws, view);
  }

  /** Someone came or left, or a projector did: only the host and the projector list names. */
  private crowd(now: number) {
    for (const [ws, seat] of this.seats) if (seat.role === "host" || seat.role === "screen") this.show(ws, now);
  }

  private tally() {
    const { players, answers } = this.game!;
    for (const [ws, seat] of this.seats)
      if (seat.role === "host" || seat.role === "screen") send(ws, { t: "tally", players: players.size, answered: answers.size });
  }

  private here(): Set<string> {
    const ids = new Set<string>();
    for (const seat of this.seats.values()) if (seat.id) ids.add(seat.id);
    return ids;
  }

  private sit(ws: WebSocket, seat: Seat) {
    this.seats.set(ws, seat);
    ws.serializeAttachment(seat);
  }

  /** In a full room, whoever has been here longest without being the host or a player gives way, so that the host and the players can always connect again. */
  private makeRoom(): boolean {
    for (const [ws, seat] of this.seats) if (!seat.host && !seat.id) return this.drop(ws, 1013, "full"), true;
    return false;
  }

  private drop(ws: WebSocket, code: number, why: string) {
    this.seats.delete(ws);
    ws.close(code, why);
  }

  private tooFast(ws: WebSocket, now: number): boolean {
    const p = this.pace.get(ws);
    if (!p || now - p.from > BURST_MS) this.pace.set(ws, { from: now, count: 1 });
    else p.count++;
    return (p?.count ?? 0) > BURST;
  }

  private save() {
    const { slides: _, ...state } = this.game!.state;
    const kv = this.ctx.storage.kv;
    kv.put("state", state);
    if (!this.game!.answers.size) for (const [key] of [...kv.list({ prefix: "a:" })]) kv.delete(key);
    this.savePlayers();
    this.ctx.waitUntil(this.schedule());
  }

  private savePlayers() {
    this.ctx.storage.kv.put("players", [...this.game!.players.values()]);
  }

  private get expires() {
    const { phase, since } = this.game!.state;
    return since + (phase === "podium" ? OVER_MS : IDLE_MS);
  }

  private schedule() {
    return this.ctx.storage.setAlarm(Math.min(this.game!.due ?? Infinity, this.expires));
  }

  private async end() {
    for (const ws of this.seats.keys()) ws.close(CLOSED.gone, "the game is over");
    this.seats.clear();
    this.game = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}

function send(ws: WebSocket, message: ToClient) {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // The socket is closing: webSocketClose follows.
  }
}
