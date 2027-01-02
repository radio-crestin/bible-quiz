import { inArray } from "drizzle-orm";
import { session } from "../db/schema";
import { Crowded, LiveObject, type LiveSocket, type LiveState, WebSocketPair, WebSocketRequestResponsePair, upgrade } from "../host/live";
import { CLOSED, type Phase, type Reportable, type Role, type ToClient, type ToServer, type Tune, type Way } from "../shared/protocol";
import { type Place, isPlace } from "../shared/bible";
import { nameOf } from "../shared/names";
import { type Country, isCountry } from "../shared/battle";
import { LIMITS, POINTS_ONCE } from "../shared/limits";
import { notAsked } from "../shared/warm-up";
import type { Question, Slide } from "../shared/quiz";
import { drawOf, isRandom } from "../shared/random";
import { START, changes, robotRating } from "../shared/rating";
import { countedAlone } from "../shared/results";
import { addressIn } from "../shared/address";
import { type Lang, type Text, pick } from "../shared/text";
import { type Answer, Game, MAX_IN, MAX_PLAYERS, type Once, type Player, type Played, type State } from "./game";
import { keepReport } from "./reports";
import { type Note, countAnswers, countPlay, noteGame } from "./plays";
import { type Live, rooms } from "./playing";
import { type QuizCard, Quizzes } from "./quizzes";
import { drawFor } from "./random";
import { supplyFor } from "./supply";
import { isOwnNumber } from "../shared/numbers";
import { Results } from "./results";
import type { Finished } from "./solo";
import { accountOf, isGuestKey, matches, newSecret, ratingFor, secretHash } from "./hashes";
import { isPhone } from "./push";
import { guestRatingsOf, moveGuests, moveRatings, ratingsOf } from "./rating";
import { meeting } from "./stubs";

const HOUR = 3_600_000;
const MOST_MS = HOUR; // a game lasts so long at most from its first question, however it is played, and a lobby that nobody starts as long
const OVER_MS = HOUR; // its end can be looked at for so long, and another game begun from there
const CALL_MS = 90_000; // a phone that is off hears of the start of a game for so long, and then it is too late
const MOST_REPORTS = 10; // by one player in one game
const STOCK_MS = 8000; // a battle asks for more questions once in so long, while they have not come
const NEW_ANSWERS = 20; // to one question from one game, that nobody wrote before; more of them are only counted
const SHORT_OVER_MS = HOUR / 6; // but less online, where everyone leaves for the next game, and after a game that its hour ended
const ENDED_MS = 7 * 24 * HOUR; // so long its address says that the game is over, and its code goes to another only when none is found that had no game
const MOST_DEVICES = 20; // of whoever opened a game, besides the first
const MAX_SOCKETS = MAX_PLAYERS + 100;
const MAX_MESSAGE = 1000;
const MOST_HAD = 1000; // questions that a room remembers of its games
const CALM = 40; // with more players than this, what they do in the lobby is told to all together, a few times a second
const AT_ONCE = 20; // with fewer, so many comings and goings are told at once, and then so many a second: one person could else keep the room telling everyone without end
const A_SECOND = 10;
const LATE_MS = 50; // once the whole site runs so late, comings and goings are told together in every room, and up to MOST_LATE times more seldom: what people do themselves goes first
const MOST_LATE = 4;
export const LENDS_MS = 20_000; // where whoever leads takes each step, how long they may be away before somebody else can press, too
const COUNT_MS = 200; // and who came or went is told to the host and the big screens so often at most: each time it is the names of all
const BURST = 30; // messages a socket may send in BURST_MS
const BURST_MS = 5000;

/** Who is behind a socket. Kept with the socket, so that it survives the room going to sleep. */
interface Seat { role: Role | null; id: string | null; host: boolean; from?: string; lang?: Lang; watched?: number } // `from`: the sign-in that a host's key was given to. `watched`: when the last video that is over there began

/** What is left of a game that is over: enough to take its players' reports. No names. */
interface After { quizId: string; way?: Way; slides: Slide[]; shown: number; apart?: boolean; secrets: Record<string, string>; watched?: string[] }

/** A game that was going on when the site changed may still say its points in words. */
const asNow = (s: Slide): Slide => (s.type === "question" && typeof s.points === "string" ? { ...s, points: POINTS_ONCE[s.points as keyof typeof POINTS_ONCE] } : s);

const questionIds = (slides: readonly Slide[]) => slides.flatMap((s) => (s.type === "question" && s.id ? [s.id] : []));
const isLang = (said: unknown): said is Lang => said === "ro" || said === "en";

/** One live game: everyone's sockets, the clock, and what must outlive a restart. */
export class GameRoom extends LiveObject<Env> {
  private game: Game | null = null;
  private hostHash = "";
  /** The account that opened the game, if any, and the keys of its other devices: each may do what the first one may. `from`: the sign-in that each key was given to, and goes with. */
  private by = "";
  private from = "";
  private lent: { hash: string; from: string }[] = [];
  private after: After | null = null;
  private music: Tune | undefined;
  /** What whoever leads has open in the Bible, at which slide, and the page they opened it on, which says it again when it finds the line again. */
  private verse: { place: Place; index: number; by: LiveSocket } | null = null;
  private seats = new Map<LiveSocket, Seat>();
  private screens = 0;
  /** The host's page and the big screens. */
  private readonly big = new Set<LiveSocket>();
  /** Whoever opened the game, on their host's page or among the players. */
  private readonly hosts = new Set<LiveSocket>();
  private up = false;
  /** The players who are connected, each with one socket: whoever opens the game elsewhere loses the one before. */
  private readonly present = new Set<string>();
  private noted: string | null = null;
  /** How many of those who said who they are have the site in each language. */
  private readonly langs = new Map<Lang | undefined, number>();
  private reported = new Set<string>();
  private fresh = new Map<string, number>(); // the new answers this room gave to each question
  private drawing = false;
  private readonly asking = new Map<string, string | null>(); // the quiz each player suggested last, while it is looked up
  private told = "";
  private telling: ReturnType<typeof setTimeout> | null = null;
  /** Something happened that not everyone was told of yet. */
  private untold = false;
  private calm = { left: AT_ONCE, at: 0 };
  private counting: ReturnType<typeof setTimeout> | null = null;
  /** Somebody looked away or came back in the middle of a game, and the phones were not told yet. */
  private looked = false;
  private pace = new WeakMap<LiveSocket, { from: number; count: number }>();
  /** Whose key's sign-in is being looked at. */
  private readonly looksAt = new Map<LiveSocket, Promise<void>>();

  constructor(ctx: LiveState, env: Env) {
    super(ctx, env);
    const kv = ctx.storage.kv;
    const state = kv.get<Omit<State, "slides">>("state");
    if (state) {
      if (state.battle?.land && !state.battle.stage) Object.assign(state, { battle: undefined, phase: "podium", movesAt: 0 }); // one by the rules of before 2027-01-02, as the site changed in the middle of it: whoever has the most points has won
      const players = kv.get<Player[]>("players") ?? [];
      const answers = [...kv.list<Answer>({ prefix: "a:" })].map(([k, a]) => [k.slice(2), a] as const);
      this.game = new Game({ ...state, way: state.way ?? "hall", slides: (kv.get<Slide[]>("slides") ?? []).map(asNow), warmUp: kv.get<Played["warmUp"]>("warmUp"), supply: kv.get<State["supply"]>("supply") }, new Map(players.map((p) => [p.id, p])), new Map(answers));
      this.hostHash = kv.get<string>("host") ?? "";
      this.by = kv.get<string>("by") ?? "";
      this.from = kv.get<string>("from") ?? "";
      this.lent = kv.get<GameRoom["lent"]>("lent") ?? [];
      this.music = kv.get<Tune>("music");
    }
    this.after = kv.get<After>("after") ?? null;
    this.reported = new Set(kv.get<string[]>("reported"));
    this.fresh = new Map(kv.get<[string, number][]>("fresh"));
    for (const ws of ctx.getWebSockets()) this.place(ws, ws.deserializeAttachment() as Seat);
    this.game?.restarted(this.here(), Date.now(), ctx.away);
    this.up = true; // everybody has their seat again
    this.watchLead(Date.now());
    if (this.game?.state.way === "online" && this.game.state.phase === "podium" && !this.game.state.rated) this.changed(Date.now()); // the site stopped in the middle of its end
    if (this.game && Date.now() >= this.expires) void this.schedule(); // from before 2027-01-02, when a game could wait for a day: nothing else wakes it in time
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** False when this code has a game already, or had one this week, unless `spare`. `at`: the address of the site where it is made. `by`: the account that opens it, and `from` which sign-in of it. */
  async create(code: string, quiz: Played, hostHash: string, at: string, way: Way = "hall", apart = false, by = "", from = "", country?: Country, hurry = false, spare = false): Promise<boolean> {
    if (this.game || this.after || (this.endedAt && !spare)) return false;
    this.fits(quiz);
    this.ctx.storage.kv.delete("ended");
    this.game = Game.create(code, quiz, Date.now(), way, apart, country, hurry);
    this.watchLead(Date.now());
    this.hostHash = hostHash;
    this.by = by;
    this.from = from;
    this.lent = [];
    this.music = undefined;
    this.keepQuiz(quiz);
    this.ctx.storage.kv.put("host", hostHash);
    this.ctx.storage.kv.put("at", at);
    if (by) this.ctx.storage.kv.put("by", by);
    if (from) this.ctx.storage.kv.put("from", from);
    this.save();
    this.stock();
    return true;
  }

  private stocking = 0;
  /** A battle asks for as long as it lasts: more questions are brought while there are still some. Where the database does not answer, the next step of the game tries again. */
  private stock() {
    const { game } = this, needs = game?.needs, now = Date.now();
    if (!needs || now - this.stocking < STOCK_MS) return;
    this.stocking = now;
    const had = [...game!.known, ...(this.ctx.storage.kv.get<{ ids: string[] }>("drawn")?.ids ?? [])];
    this.ctx.waitUntil(supplyFor(this.env.DB, game!.state.quizId ?? "", needs, had).then((more) => {
      if (this.game !== game || !game?.state.battle) return; // it is over, or for points now
      game.stock(more);
      this.keepQuiz(game.state);
      game.turned = false;
      this.save();
    }).catch(console.error).finally(() => (this.stocking = 0)));
  }

  /** The site's address where this game was made, "" if that was before it was written down, null without a game. */
  async madeAt(): Promise<string | null> {
    return this.game && (this.ctx.storage.kv.get<string>("at") ?? "");
  }

  /** Whether this key is of whoever opened the game: the one it was opened with, or that of another device of theirs. */
  private isHost(token: unknown): boolean {
    return this.keyOf(token) !== undefined;
  }

  private keyOf(token: unknown): { from: string } | undefined {
    return typeof token === "string" ? [{ hash: this.hostHash, from: this.from }, ...this.lent].find(({ hash }) => hash !== "" && matches(token, hash)) : undefined;
  }

  /** Another device of the account that opened the game may run it from now on, with this key. */
  async lend(who: string, hash: string, from: string): Promise<{ quizId?: string } | null> {
    if (!this.game || !this.by || who !== this.by) return null;
    this.lent = [...this.lent, { hash, from }].slice(-MOST_DEVICES); // the one before them all asks again by itself
    this.ctx.storage.kv.put("lent", this.lent);
    return { quizId: this.game.state.quizId };
  }

  /** A device of whoever opened the game is signed out, or all of them (no `from`): its key is good for nothing any more, and what is open there leads nothing. */
  async takeBack(who: string, from?: string): Promise<void> {
    if (!this.game || !this.by || who !== this.by) return;
    const ends = (its?: string) => from === undefined || its === from, { kv } = this.ctx.storage, now = Date.now();
    if (ends(this.from)) kv.put("host", (this.hostHash = ""));
    kv.put("lent", (this.lent = this.lent.filter((key) => !ends(key.from))));
    const theirs = [...this.seats].filter(([, seat]) => seat.host && ends(seat.from));
    for (const [ws, seat] of theirs) {
      this.sit(ws, { ...seat, role: seat.role === "host" ? null : seat.role, host: false, from: undefined });
      if (seat.role === "host") send(ws, { t: "refused", why: "host" });
      else this.show(ws, now);
    }
    if (theirs.length) this.crowd(now); // another one may lead now
  }

  /** Takes back the keys whose sign-in is over. Whoever signed out could not always tell this game so: see takeKeys in hosting.ts. */
  async takeEnded(): Promise<void> {
    const from = [...new Set([this.from, ...[...this.lent, ...this.seats.values()].map((its) => its.from ?? "")])].filter(Boolean);
    if (!this.game || !this.by || !from.length) return;
    const stand = new Set((await this.env.DB.read.select({ id: session.id }).from(session).where(inArray(session.id, from))).map(({ id }) => id));
    for (const one of from) if (!stand.has(one)) await this.takeBack(this.by, one);
  }

  /** A quiz may be large, and all the games share one memory. */
  private fits(quiz: Pick<Played, "slides" | "warmUp">) {
    if (this.ctx.crowded(JSON.stringify([quiz.slides, quiz.warmUp]).length)) throw new Crowded();
  }

  /** Its largest parts are kept by themselves, as they seldom change during a game: see `save`. */
  private keepQuiz({ slides, warmUp }: Pick<Played, "slides" | "warmUp">) {
    const { kv } = this.ctx.storage, { supply } = this.game!.state;
    kv.put("slides", slides);
    if (supply) kv.put("supply", supply);
    else kv.delete("supply");
    if (warmUp) kv.put("warmUp", warmUp);
    else kv.delete("warmUp");
  }

  /** The questions of the games that this room had, by their ids, the oldest first: in questions drawn at random they come back only once there are no others. */
  private get had(): string[] {
    return this.ctx.storage.kv.get<string[]>("had") ?? [];
  }
  /** The same with those of the game that is there now, for whoever leads it and wants others at random. Null: it is not theirs. */
  async asked(token: unknown): Promise<string[] | null> {
    return this.game && this.isHost(token) ? [...this.had, ...questionIds(this.game.state.slides)] : null;
  }

  /** Another quiz for the people already here, once this one is over. */
  async change(token: unknown, quiz: Played): Promise<"missing" | "host" | "playing" | null> {
    if (this.keyOf(token)?.from) await this.takeEnded().catch(console.error);
    if (!this.game) return "missing";
    if (!this.isHost(token)) return "host";
    if (this.game.state.phase !== "podium" && this.game.state.phase !== "lobby") return "playing";
    this.fits(quiz);
    const now = Date.now();
    this.playAgain(now, quiz);
    this.keepQuiz(quiz);
    this.changed(now);
    return null;
  }

  /** Online: whether someone new may still come and wait here. A quiz that was changed since the lobby opened is played as it is now; questions drawn at random are those of whoever waits already, unless their names differ: then what everybody here chose is less, and others take their place. Without `quiz` it stays as it is. */
  async takes(quiz?: Played): Promise<boolean> {
    if (this.game?.state.way !== "online" || this.game.state.phase !== "lobby" || this.game.players.size >= MAX_IN.online) return false;
    if (!this.here().size) this.game.state.since = Date.now(); // empty until now: its time starts again
    else if (quiz && isRandom(quiz.quizId ?? "") && quiz.quizId === this.game.state.quizId) return true;
    if (!quiz) return this.save(), true;
    Object.assign(this.game.state, quiz);
    this.keepQuiz(quiz);
    this.save();
    if (this.here().size) this.showAll(Date.now()); // whoever waits sees what it is about now
    return true;
  }

  /** "ended": there was a game here, and it is over for good. */
  async peek(): Promise<{ title: Text; over: boolean; way: Way } | "ended" | null> {
    if (!this.game) return this.endedAt ? "ended" : null;
    return { title: this.game.title, over: this.game.state.phase === "podium", way: this.game.state.way };
  }

  /** The questions whose right answer this player has seen, to report one. Null: they are not in this game. */
  async shown(id: string, token: string): Promise<Reportable[] | null> {
    const games = this.seenBy(id, token);
    const from = games.find((g) => g.shown >= 0) ?? games[0];
    if (!from) return null;
    let number = 0;
    return from.slides.slice(0, from.shown + 1).flatMap((s) => {
      if (s.type !== "question") return [];
      number++;
      const answer = s.options.filter((o) => o.correct).map((o) => o.text);
      return s.id && !isOwnNumber(s.id) ? { id: s.id, number, text: s.showText || from.apart ? s.text : null, reference: s.reference, answer, sent: this.reported.has(this.mark(token, from.quizId, s.id)) } : [];
    });
  }

  /** Once for a question, from the moment it is open; nothing that comes back tells its answer. `network`: where it came from, only to slow a flood down; it is not kept. */
  async report(id: string, token: string, question: string, answer: string, network: string): Promise<"missing" | "sent" | "enough" | null> {
    const asked = (s: Slide): s is Question => s.type === "question" && s.id === question;
    const from = this.seenBy(id, token).find((g) => g.slides.slice(0, g.asked + 1).some(asked));
    if (!from) return "missing";
    const mark = this.mark(token, from.quizId, question);
    if (this.reported.has(mark)) return "sent";
    if (from.slides.filter((s) => s.type === "question" && s.id && this.reported.has(this.mark(token, from.quizId, s.id))).length >= MOST_REPORTS) return "enough";
    // Marked first, so that the same one sent twice at once counts once.
    const about = `${from.quizId}:${question}`;
    const count = (n: number) => this.fresh.set(about, (this.fresh.get(about) ?? 0) + n);
    const mayAdd = (this.fresh.get(about) ?? 0) < NEW_ANSWERS;
    this.keepMarks(() => (this.reported.add(mark), mayAdd && count(1)));
    try {
      const added = await keepReport(this.env.DB, from.quizId, from.slides.find(asked)!, answer, async () => mayAdd && (await this.env.NEW_ANSWERS.limit({ key: `${network} ${about}` })).success);
      if (mayAdd && !added) this.keepMarks(() => count(-1));
    } catch (error) {
      this.keepMarks(() => (this.reported.delete(mark), mayAdd && count(-1)));
      throw error;
    }
    return null;
  }

  /** For what a player says of the game at its end, which the next one may have taken the place of by now: what they played, and a key that only their phone can make again. Null: nobody who played here. Who only watched is not asked and may not write: they can join, leave and join again without end, as somebody new each time. */
  async opinionOf(id: string, token: string): Promise<{ id: string; quizId: string; way: Way } | null> {
    const from = this.seenBy(id, token).find((g) => g.shown >= 0 && !g.watched);
    return from ? { id: this.mark(token, from.quizId, "opinion"), quizId: from.quizId, way: from.way ?? "online" } : null;
  }

  /** The games in this room that the player was in: the one being played, then the one before it. `asked`: the last slide they could answer or saw the answer of. */
  private seenBy(id: string, token: string): (Pick<After, "quizId" | "way" | "slides" | "shown" | "apart"> & { asked: number; watched?: boolean })[] {
    const games = [];
    const player = this.game?.players.get(id);
    if (this.game && player && matches(token, player.secret)) {
      const { state } = this.game;
      games.push({ ...state, apart: !this.game.led, quizId: state.quizId ?? "", asked: state.phase === "open" ? state.index : state.shown, watched: player.watches });
    }
    if (this.after && Object.hasOwn(this.after.secrets, id) && matches(token, this.after.secrets[id]!)) games.push({ ...this.after, asked: this.after.shown, watched: this.after.watched?.includes(id) });
    return games;
  }

  /** Only the phone that sent a report can make its mark again: the room itself cannot tell whose it is. */
  private mark(token: string, quizId: string, question: string) {
    return secretHash(`${token}:${quizId}:${question}`);
  }

  /** What to keep of the game that is over: enough to take its players' reports. */
  private over(): After | null {
    const { state, players } = this.game!;
    if (!state.quizId || state.shown < 0 || !players.size) return this.after;
    return { quizId: state.quizId, way: state.way, slides: state.slides, shown: state.shown, apart: !this.game!.led, secrets: Object.fromEntries([...players.values()].map((p) => [p.id, p.secret])), watched: [...players.values()].filter((p) => p.watches).map((p) => p.id) };
  }

  /** The same people play again, this quiz or another; what they saw in the last game can still be reported. */
  private playAgain(now: number, other?: Partial<Played>) {
    this.after = this.over();
    this.verse = null;
    const { kv } = this.ctx.storage;
    if (this.after) kv.put("after", this.after);
    kv.put("had", [...new Set([...this.had, ...questionIds(this.game!.state.slides)])].slice(-MOST_HAD));
    this.game!.again(now, other);
  }

  /** A quiz that has other questions in each game: those that this room had come back only once there are no others. */
  private async playOthers(quizId: string) {
    if (this.drawing) return; // pressed twice
    this.drawing = true;
    const { kv } = this.ctx.storage;
    let slides: Slide[] | undefined, ease: Played["ease"], files: Played["files"], warmUp: Played["warmUp"];
    const now = questionIds(this.game!.state.slides);
    const had = [...new Set([...this.had, ...now])];
    try {
      ({ slides, ease } = await drawFor(this.env.DB, drawOf(quizId) ?? { count: now.length, about: null }, { seen: had }));
      this.fits({ slides });
      ({ files } = await this.env.MEDIA.toPlay(slides));
    } catch (error) {
      console.error(error); // they play the same ones again, rather than not at all
      slides = undefined;
    } finally {
      this.drawing = false;
    }
    const { game } = this;
    if (game?.state.phase !== "podium" || game.state.quizId !== quizId) return; // meanwhile it ended, or another quiz was picked
    if (slides) {
      const again = slides.some((s) => s.type === "question" && had.includes(s.id!));
      if (again) kv.put("had", []); // there are no others left: all but the last ones may come again
      warmUp = game.state.warmUp && notAsked(game.state.warmUp, slides);
      this.keepQuiz({ slides, warmUp });
    }
    const at = Date.now();
    this.playAgain(at, slides && { slides, ease, files, warmUp });
    this.changed(at);
  }

  /** What a player would like next, for everyone to see. Only a public quiz: the others are told its title. */
  private async suggest(ws: LiveSocket, id: string, quizId: string | null) {
    const { game } = this, since = game!.state.since;
    if (!game!.suggesting) return;
    this.asking.set(id, quizId);
    let quiz: QuizCard | undefined;
    if (quizId !== null && !Object.hasOwn(game!.state.suggested ?? {}, quizId)) {
      [quiz] = await new Quizzes(this.env.DB, null).some([quizId]).catch((error) => (console.error(error), []));
      // Meanwhile they asked for another one, or the next game has begun.
      if (this.game !== game || game!.state.since !== since || this.asking.get(id) !== quizId) return;
    }
    this.asking.delete(id);
    if (!game!.suggest(id, quizId, quiz && { title: quiz.title, questions: quiz.questions })) return;
    const now = Date.now();
    this.save();
    this.show(ws, now); // who pressed it sees it at once, also among hundreds
    this.tell(now);
  }

  private keepMarks(change: () => void) {
    change();
    this.ctx.storage.kv.put("fresh", [...this.fresh]);
    this.ctx.storage.kv.put("reported", [...this.reported]);
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 426 });
    if (this.seats.size >= MAX_SOCKETS && !this.makeRoom()) return new Response(null, { status: 503 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (this.game) this.sit(server, { role: null, id: null, host: false });
    else server.close(CLOSED.gone, "no such game");
    return upgrade(client);
  }

  override async webSocketMessage(ws: LiveSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE || this.tooFast(ws, Date.now())) return ws.close(1008, "too much");
    let message: ToServer;
    try {
      message = JSON.parse(raw);
    } catch {
      return ws.close(1008, "not understood");
    }
    // Who comes with a host's key waits until its sign-in was looked at, and so does what they say meanwhile, in its order.
    if (message?.t === "hello" && (this.keyOf(message.token) ?? this.keyOf(message.host))?.from && !this.looksAt.has(ws))
      this.looksAt.set(ws, this.takeEnded().catch(console.error).finally(() => this.looksAt.delete(ws))); // a database that does not answer keeps no host out of their game
    const looks = this.looksAt.get(ws);
    if (looks) await looks;
    const now = Date.now(), seat = this.seats.get(ws);
    if (!this.game || !seat) return ws.close(CLOSED.gone, "no such game");
    this.handle(ws, seat, message, now);
  }

  override async webSocketClose(ws: LiveSocket) {
    this.leave(ws);
  }

  override async webSocketError(ws: LiveSocket) {
    this.leave(ws);
  }

  override async alarm() {
    const now = Date.now();
    if (!this.game) return this.forget(now);
    const { state } = this.game;
    if (now >= this.expires) {
      // Its hour is over in the middle of it: whoever is here sees how it stands, and everything counts as at any other end.
      if (state.phase !== "lobby" && state.phase !== "podium") return this.game.finish(now, !this.present.size, true), this.changed(now);
      // These close while people may still look at how they ended, and report a question.
      return state.way === "online" || state.timeUp ? this.end() : this.erase();
    }
    if (this.lends && state.lentAt !== state.unledAt) {
      state.lentAt = state.unledAt;
      this.save();
      this.showAll(now);
    }
    const news = this.gather(now);
    if (this.game.deserted(this.here(), now)) this.game.finish(now, true);
    else if (!this.game.tick(now) && !news) return this.announce(), this.schedule();
    this.changed(now);
  }

  private handle(ws: LiveSocket, seat: Seat, m: ToServer, now: number) {
    const game = this.game!;
    switch (m?.t) {
      case "clock":
        return send(ws, { t: "clock", c: Number(m.c), s: now });
      case "hello":
        return this.hello(ws, m, now);
      case "lang":
        if (!seat.role || !isLang(m.lang)) return;
        this.sit(ws, { ...seat, lang: m.lang });
        if (seat.host && seat.role !== "screen") this.speak(m.lang, now);
        return;
      case "join": {
        const name = nameOf(m.name);
        if (seat.role !== "player" || seat.id || !name) return;
        const token = newSecret();
        // The number gives each person of a room a face of their own: see Avatar.
        const id = `${Number(game.state.code) + game.players.size}-${crypto.randomUUID()}`;
        const account = game.state.quizId === undefined ? undefined : accountOf(this.env.BETTER_AUTH_SECRET, m.key, game.state.quizId);
        const rated = account ?? accountOf(this.env.BETTER_AUTH_SECRET, m.rated, ratingFor(game.state.code)); // one person has one account here
        const guest = rated === undefined && isGuestKey(m.guest) ? secretHash(m.guest) : undefined;
        const player = game.join(id, name, secretHash(token), this.here(), now, account, account !== undefined || m.shown === true, rated, guest);
        if (typeof player === "string") return send(ws, { t: "refused", why: player });
        this.sit(ws, { ...seat, id: player.id });
        this.savePlayers();
        send(ws, { t: "joined", id: player.id, token });
        this.show(ws, now);
        return this.crowd(now);
      }
      case "ready":
      case "name": {
        const player = game.players.get(seat.id ?? "");
        if (!player || game.state.way !== "online" || game.state.phase !== "lobby") return;
        if (m.t === "ready") player.ready = true;
        else {
          const name = nameOf(m.name);
          if (!name || player.account) return; // on a leaderboard stands the name that they saw beside those words
          if (!game.rename(player.id, name)) return send(ws, { t: "refused", why: "taken" });
        }
        return this.crowd(now);
      }
      case "call": {
        const player = game.players.get(seat.id ?? "");
        if (!player || game.state.phase !== "lobby" || (m.phone && !(isPhone(m.phone) && this.env.PUSH.phones.includes(m.phone.system)))) return;
        player.calls = m.phone ? { system: m.phone.system, token: m.phone.token, lang: seat.lang ?? game.state.lang ?? "ro" } : undefined;
        this.savePlayers();
        return this.show(ws, now);
      }
      case "away": {
        const player = game.players.get(seat.id ?? "");
        if (!player || typeof m.on !== "boolean" || m.on === Boolean(player.away)) return;
        player.away = m.on ? now : undefined;
        this.watchLead(now);
        if (seat.host) this.save(); // also while another device of theirs is there
        if (!game.alone) {
          this.looked = true;
          return void (this.allWatched(now) || this.crowd(now)); // the others may have waited for them alone
        }
        if (m.on) game.pause(now);
        else game.resume(now);
        this.save();
        return this.show(ws, now);
      }
      case "answer":
        if (!seat.id || !game.answer(seat.id, m.index, m.choice, now)) return;
        this.ctx.storage.kv.put("a:" + seat.id, game.answers.get(seat.id)!);
        this.show(ws, now);
        return this.closeIfDone(now) || (game.state.battle?.heads ? this.tell(now) : this.tally()); // a rival on the map sees at once who was faster
      case "watched":
        if (!seat.role || game.state.phase !== "watch" || m.index !== game.state.index) return;
        this.sit(ws, { ...seat, watched: game.state.since });
        return void this.allWatched(now);
      case "whoChose": {
        const chosen = seat.id && game.chosen(seat.id, this.here());
        return chosen ? send(ws, chosen) : undefined;
      }
      case "places": {
        const places = seat.id && game.places(seat.id, now);
        return places ? send(ws, places) : undefined;
      }
      case "warmUp": // with their right answers: each phone tells its own player, and nothing of it counts
        return seat.id && game.state.phase === "lobby" && game.state.warmUp ? send(ws, { t: "warmUp", questions: game.state.warmUp }) : undefined;
      case "warmAll":
        if ((seat.host || this.leads(seat)) && game.state.way !== "online" && typeof m.on === "boolean" && game.setWarmAll(m.on)) this.changed(now);
        return;
      case "suggest":
        if (seat.id && (m.quizId === null || (typeof m.quizId === "string" && m.quizId.length <= 100))) return void this.suggest(ws, seat.id, m.quizId);
        return;
      case "next":
        if (this.mayPress(seat, m.phase) && game.next(m.phase, m.index, now)) this.changed(now);
        return;
      case "lead":
        if (seat.host && game.setLed(m.plays === false)) this.changed(now);
        return;
      case "room":
        if (seat.host && typeof m.apart === "boolean" && game.setApart(m.apart) && !this.allWatched(now)) this.changed(now); // a video may have waited for pages that do not play it any more
        return;
      case "mute":
        if (seat.host && typeof m.on === "boolean" && game.mute(m.on)) this.changed(now);
        return;
      case "hear":
        if (seat.host && typeof m.on === "boolean" && game.hear(m.on)) this.changed(now);
        return;
      case "music": {
        const { choice, loud, effects, off, stopped, by } = m, volume = (n: unknown) => typeof n === "number" && n >= 0 && n <= 100;
        if (!seat.host || typeof choice !== "string" || !/^[a-z-]{1,40}$/.test(choice) || !volume(loud) || !(effects === undefined || volume(effects)) || typeof off !== "boolean" || !(stopped === undefined || typeof stopped === "boolean") || !(by === undefined || (typeof by === "string" && /^[\w-]{1,40}$/.test(by)))) return;
        const { music } = this;
        if (music && music.choice === choice && music.loud === loud && music.effects === effects && music.off === off && Boolean(music.stopped) === Boolean(stopped)) return;
        this.ctx.storage.kv.put("music", (this.music = { choice, loud, effects, off, stopped, by }));
        for (const [other, s] of this.seats) if (s.role === "screen" || s.host) this.show(other, now);
        return;
      }
      case "read":
        return void ((seat.host || this.leads(seat)) && seat.role !== "screen" && !game.alone && game.state.way !== "online" && (m.place === null || isPlace(m.place)) && this.showVerse(m.place, now, ws));
      case "auto":
        if (!(seat.host || this.leads(seat)) || typeof m.on !== "boolean") return;
        game.setAuto(m.on, now, m.anew === true);
        game.tick(now);
        return this.allWatched(now) || this.changed(now);
      case "teams": // among friends too only whoever opened the game, not who may start it once they are away
        if (!seat.host || !game.setTeams(m.teams, now)) return;
        game.setTeamNames(m.names, true);
        return this.changed(now);
      case "limit":
        if (!seat.host || !game.setLimit(m.players)) return;
        game.setTeamNames(m.names, true);
        return this.changed(now);
      case "battle":
        if (seat.host && (m.country === null || isCountry(m.country)) && game.setBattle(m.country)) this.changed(now);
        return;
      case "take":
        if (!seat.id || !game.take(seat.id, m.region, now)) return;
        this.save();
        this.show(ws, now);
        return void this.closeIfDone(now);
      case "teamNames":
        if (seat.host && game.setTeamNames(m.names)) this.changed(now);
        return;
      case "move":
        if (seat.host && typeof m.id === "string" && game.move(m.id, m.team, now, seat.id)) this.changed(now);
        return;
      case "create":
        return this.choose(seat, now, (teams, me) => teams.create(me));
      case "quit":
        return this.choose(seat, now, (teams, me) => teams.quit(me));
      case "ask":
        return this.choose(seat, now, (teams, me) => teams.ask(me, m.team));
      case "answerTo":
        return this.choose(seat, now, (teams, me) => teams.answer(me, game.players.get(m.id), m.yes === true));
      case "enter": // the team may be full by now, or gone
        return this.choose(seat, now, (teams, me) => typeof m.key === "string" && teams.enter(me, m.key)) || send(ws, { t: "refused", why: "team" });
      case "leaderboard": {
        const { every } = m;
        if (!(seat.host || this.leads(seat)) || game.state.way === "online" || game.state.phase !== "lobby") return;
        if (every !== null && !(Number.isInteger(every) && every >= 0 && every <= LIMITS.slides)) return;
        game.setLeaderboard(every ?? undefined);
        return this.changed(now);
      }
      case "kick":
        if (!seat.host || typeof m.id !== "string") return;
        this.remove(m.id, now);
        return this.show(ws, now); // who pressed it sees it at once, also among hundreds
      case "gone": {
        const player = game.players.get(seat.id ?? "");
        if (!player || game.alone || game.state.phase === "lobby") return;
        player.gone = now;
        return this.news(now);
      }
      case "leave":
        if (!seat.id) return;
        if (game.state.way !== "online" || game.state.phase === "lobby" || game.state.phase === "podium") return this.remove(seat.id, now);
        Object.assign(game.players.get(seat.id)!, { gone: now, left: now }); // whoever is losing online stays in the game's result
        for (const [other, s] of this.seats) if (s.id === seat.id) this.drop(other, CLOSED.removed, "left");
        return void (this.closeIfDone(now) || this.news(now));
      case "end":
        if (!seat.host) return;
        if (game.state.phase === "podium" || game.state.phase === "lobby") return this.end();
        game.finish(now);
        return this.changed(now);
      case "again":
        if (!(seat.host || this.leads(seat)) || game.state.phase !== "podium") return;
        if (isRandom(game.state.quizId ?? "")) return void this.playOthers(game.state.quizId!);
        this.playAgain(now);
        return this.changed(now);
    }
  }

  /** Everyone who plays, and the big screens, see the verse that whoever leads has open, once everyone has seen the answer. */
  private showVerse(place: Place | null, now: number, by?: LiveSocket) {
    const game = this.game!, { phase, index } = game.state;
    if (phase !== "reveal" && phase !== "board") place = null;
    if (!place && !this.verse) return;
    this.verse = place && by ? { place, index, by } : null;
    const { held } = game.state;
    game.showsVerse(this.verse !== null, now);
    if (game.state.held !== held) return this.changed(now); // everyone sees that the game waits
    this.tell(now);
  }

  /** The game's language is its host's: everyone who has chosen none sees it in this one. */
  private speak(lang: Lang, now: number) {
    const { state } = this.game!;
    if (state.lang === lang) return;
    state.lang = lang;
    this.save();
    this.tell(now);
  }

  /** Whoever opened the game is here: it speaks as they do, unless they are here on another device already, which says it. */
  private greet(ws: LiveSocket, now: number) {
    const { lang } = this.seats.get(ws)!;
    const others = this.hosted(ws);
    if (!others) this.showVerse(null, now); // open on a page that is gone
    if (lang && !(others && this.game!.state.lang)) this.speak(lang, now);
  }

  /** Whether whoever opened the game is here, on a page that leads it other than this one. */
  private hosted(but?: LiveSocket): boolean {
    return [...this.hosts].some((ws) => ws !== but && this.seats.get(ws)!.role !== "screen");
  }

  private hello(ws: LiveSocket, m: Extract<ToServer, { t: "hello" }>, now: number) {
    const seat = this.seats.get(ws);
    if (seat?.role) return; // said once: a socket is one person
    if (seat && isLang(m.lang)) seat.lang = m.lang;
    if (m.role === "host" || m.role === "screen") {
      const { way } = this.game!.state;
      if (way === "online" || way === "alone") return this.drop(ws, CLOSED.gone, "no big screen here"); // it would show who did not agree to be shown
      const key = this.keyOf(m.token);
      if (m.role === "host" && !key) return send(ws, { t: "refused", why: "host" });
      this.sit(ws, { role: m.role, id: null, host: Boolean(key), from: key?.from });
      if (m.role === "host") this.greet(ws, now);
      if (m.role === "screen" && this.game!.wallOpens()) return this.changed(now);
      this.show(ws, now);
      if (m.role === "screen" || this.game!.state.lentAt) this.crowd(now);
      return;
    }
    if (m.role !== "player") return;
    const player = typeof m.id === "string" ? this.game!.players.get(m.id) : undefined;
    const known = player && matches(m.token, player.secret);
    if (known) for (const [other, s] of this.seats) if (s.id === player.id && other !== ws) this.drop(other, CLOSED.elsewhere, "opened elsewhere");
    const back = known && player.gone !== undefined;
    if (known) {
      player.left = 0;
      player.gone = undefined;
      player.away = m.away === true ? player.away || now : undefined; // a page behind another one finds the line again, too
      if (!player.away) this.game!.resume(now);
      this.looked = true;
    }
    const { way } = this.game!.state;
    const key = way === "friends" || way === "alone" ? this.keyOf(m.host) : undefined, opened = Boolean(key);
    if (way === "alone" && !known) return opened ? this.alone(ws, now, m.away === true) : this.drop(ws, CLOSED.gone, "somebody plays alone here");
    this.sit(ws, { role: "player", id: known ? player.id : null, host: opened, from: key?.from });
    if (opened) this.greet(ws, now);
    this.show(ws, now);
    if (back) this.tell(now); // whoever was left alone has company again
    if (known) this.save();
    if (known || way === "online") this.crowd(now);
  }

  /** Whoever opened a game to play it alone has its only place, with no name, and it begins when they come. Also when their browser never heard which place that is. */
  private alone(ws: LiveSocket, now: number, away: boolean) {
    const game = this.game!;
    const token = newSecret();
    const [before] = game.players.values();
    const player = before ?? game.join(`${game.state.code}-${crypto.randomUUID()}`, "", secretHash(token), this.here(), now);
    if (typeof player === "string") return;
    for (const [other, s] of this.seats) if (s.id === player.id) this.drop(other, CLOSED.elsewhere, "opened elsewhere");
    Object.assign(player, { secret: secretHash(token), left: 0, away: away ? now : undefined });
    this.sit(ws, { role: "player", id: player.id, host: true });
    send(ws, { t: "joined", id: player.id, token });
    game.next("lobby", -1, now);
    game.resume(now);
    if (away) game.pause(now); // another app was opened while the page came
    this.changed(now);
  }

  /** Someone is out of the game, by their own choice or the host's. */
  private remove(id: string, now: number) {
    const game = this.game!;
    if (!game.remove(id)) return;
    this.ctx.storage.kv.delete("a:" + id);
    if (this.after?.secrets[id]) {
      delete this.after.secrets[id];
      this.ctx.storage.kv.put("after", this.after);
    }
    for (const [ws, s] of this.seats) if (s.id === id) this.drop(ws, CLOSED.removed, "removed");
    if (this.closeIfDone(now)) return;
    this.gather(now); // a lobby may have waited for them alone
    this.news(now); // everyone's place may be another now
  }

  private closeIfDone(now: number): boolean {
    if (this.game?.allAnswered(this.here())) this.game.close(now);
    else if (!this.game?.allTook(this.here(), now)) return false;
    this.changed(now);
    return true;
  }

  /** A video goes on until every page that plays it has seen it: in one room the big screens, where there are any, and else the players'. */
  private allWatched(now: number): boolean {
    const { state, spread, players } = this.game!;
    if (state.phase !== "watch") return false;
    const plays = [...this.seats.values()].filter((s) => s.role === "screen" || (s.id && (spread || !this.screens) && !players.get(s.id)?.away && !players.get(s.id)?.watches));
    if (!plays.length || plays.some((s) => s.watched !== state.since) || !this.game!.watched(now)) return false;
    this.changed(now);
    return true;
  }

  private leave(ws: LiveSocket) {
    const seat = this.seats.get(ws), led = Boolean(this.game && seat?.id && this.leads(seat));
    this.place(ws, null);
    if (this.game?.state.reading && !this.hosted() && !(this.verse && this.seats.has(this.verse.by))) { // nobody is there to close it: it stays until the game goes on by itself
      this.game.showsVerse(false, Date.now());
      this.changed(Date.now());
    }
    if (!this.game || !(seat?.id || seat?.host || seat?.role === "screen")) return; // a host may have led it from there alone
    const now = Date.now();
    const player = this.game.players.get(seat.id ?? "");
    if (player) {
      player.left = now;
      this.looked = true;
      this.game.pause(now);
      this.save();
    }
    if (led) for (const [other, s] of this.seats) if (s.id && s.id === this.first) this.show(other, now); // whoever leads now hears so at once, and not only with the next step
    if (!this.allWatched(now)) this.crowd(now); // the others may have waited for them alone
  }

  /** A player does something about their own team, for everyone to see. False when it may not be, or no more. */
  private choose(seat: Seat, now: number, what: Parameters<Game["choose"]>[1]): boolean {
    if (!seat.id || !this.game!.choose(seat.id, what)) return false;
    this.save();
    for (const [ws, s] of this.seats) if (s.id === seat.id) this.show(ws, now);
    this.tell(now);
    return true;
  }

  /** Somebody came, went or did something, and the game stays where it is: told at once to those `whom` picks or, among many, in a moment to everyone, so that what others do meanwhile goes out with it. */
  private tell(now: number, whom: (seat: Seat) => boolean = () => true) {
    const once: Once = {};
    if (this.isCalm(now)) for (const [ws, seat] of this.seats) whom(seat) && this.show(ws, now, once);
    else {
      this.untold = true;
      this.telling ??= setTimeout(() => {
        this.telling = null;
        if (this.game && this.untold) this.showAll(Date.now()); // or else they were told with the game's next step already
      }, Math.max(2 * this.game!.players.size, 1000 / A_SECOND) * Math.min(MOST_LATE, 1 + this.ctx.late / LATE_MS));
    }
  }

  /** Whether so few are here, and so little happened lately, that each thing can be told by itself. */
  private isCalm(now: number): boolean {
    if (this.game!.players.size > CALM || this.ctx.late > LATE_MS) return false;
    const { left, at } = this.calm;
    this.calm = { left: Math.min(AT_ONCE, left + (Math.max(0, now - at) * A_SECOND) / 1000), at: now };
    if (this.calm.left < 1) return false;
    this.calm.left--;
    return true;
  }

  /** What a single player did changed something for everyone. Never `changed` for that: they may do it again and again. */
  private news(now: number) {
    this.count(now);
    this.save();
    this.announce();
    this.tell(now);
  }

  private showAll(now: number) {
    this.untold = false;
    const once: Once = {};
    for (const ws of this.seats.keys()) this.show(ws, now, once);
  }

  /** Whether the game goes on when this one presses. A host's always does. Where they play too only the start is anyone's to press, and the rest moves by itself, unless they chose to take each step after a question. Alone, what there is to read waits for its reader. */
  private mayPress(seat: Seat, phase: Phase): boolean {
    const game = this.game!;
    if (game.led) return seat.host;
    return (seat.host || this.leads(seat)) && (game.alone ? phase === "reveal" || phase === "map" || phase === "info" || phase === "watch" : phase === "lobby" || phase === "watch" || (game.waits && ["reveal", "board", "map", "info"].includes(phase)));
  }

  /** Who leads a game among friends: whoever opened it or, once they are gone, the first one here. */
  private leads(seat: Seat): boolean {
    if (this.game!.alone) return Boolean(seat.id);
    if (this.game!.state.way !== "friends" || !seat.id) return false;
    if (seat.host) return true;
    // Where nothing goes on until somebody presses, it waits for them a while also when their line fell, as when they load the page again.
    return (this.mayLend ? this.lends : !this.hosts.size) && seat.id === this.first;
  }

  /** The first player here: where nothing goes on until they press, one who has the game in front of them. Who only watches it leads when nobody else is there. */
  private get first(): string | undefined {
    const { players, waits } = this.game!, here = this.here();
    let away: string | undefined, watches: string | undefined;
    for (const [id, p] of players) {
      if (!here.has(id)) continue;
      if (p.watches) watches ??= id;
      else if (!waits || !p.away) return id;
      else away ??= id;
    }
    return away ?? watches;
  }

  /** Where whoever leads takes each step, and has been gone or has looked at something else for a while, the first player here may press too, until they are back. */
  private get lends(): boolean {
    const { unledAt = 0 } = this.game!.state;
    return unledAt > 0 && Date.now() >= unledAt + LENDS_MS && this.mayLend;
  }
  private get mayLend(): boolean {
    const { waits, state } = this.game!;
    return waits && state.phase !== "lobby" && state.phase !== "podium";
  }

  /** Whether whoever opened the game is there: playing with the game in front of them, or leading it from another device of theirs. A big screen of theirs says nothing of that: it stays on in the room when they are gone. */
  private watchLead(now: number) {
    if (!this.up || !this.game?.waits) return;
    const { state } = this.game;
    const there = [...this.hosts].some((ws) => { const { role, id } = this.seats.get(ws)!; return role === "host" || Boolean(id && !this.game!.players.get(id)?.away); });
    if (there === !state.unledAt) return;
    state.unledAt = there ? 0 : now;
    this.save();
  }

  /** Online, at the end: the results of those with an account go on the quiz's leaderboard. The game ends well even if that fails. */
  private async keep(now: number) {
    const { quizId, slides } = this.game!.state;
    if (quizId && !isRandom(quizId)) await new Results(this.env.DB).save(quizId, slides, this.game!.results(), now).catch(console.error);
  }

  /** Online, at the end: who won moves up, and who lost moves down. The game ends well even if that fails. */
  private async rate(now: number) {
    const game = this.game!, sides = game.ranked();
    if (!sides) return;
    try {
      const people = sides.flatMap(({ who }) => who), [had, guests] = await Promise.all([ratingsOf(this.env.DB, people.flatMap((p) => p.rated ?? [])), guestRatingsOf(this.env.DB, people.flatMap((p) => p.guest ?? []))]);
      const of = (p: Player) => (p.rated ? had.get(p.rated)! : p.guest ? guests.get(p.guest)! : p.robot !== undefined ? robotRating(p.robot) : START);
      const by = changes(sides.map(({ place, who }) => ({ place, rating: who.reduce((sum, p) => sum + of(p), 0) / who.length })));
      const moved = sides.flatMap(({ place, who }, i) => who.filter((p) => p.robot === undefined).map((p) => ({ p, place, by: by[i]! })));
      const has = await moveRatings(this.env.DB, game.name, moved.flatMap(({ p, by }) => (p.rated ? [{ userId: p.rated, by }] : [])), now);
      const have = await moveGuests(this.env.DB, game.name, moved.flatMap(({ p, by }) => (p.guest ? [{ guest: p.guest, by }] : [])), now);
      // Said only once it is so. Whoever comes with no key, as from a second window, sees what it would be as their first game.
      game.state.rated = Object.fromEntries(moved.flatMap(({ p, place, by }) => { const its = p.rated ? has.get(p.rated) : p.guest ? have.get(p.guest) : [START, START + by] as const; return its ? [[p.id, [...its, place]]] : []; }));
    } catch (error) {
      console.error(error);
    }
  }

  /** Online, at the end: this player wants a rematch, and the others see it. What it is made of, with the questions that they had just now; null for anybody else. */
  async wantsAgain(id: string, token: string): Promise<{ quizId: string; seen: string[]; battle?: Country } | null> {
    const { state, players } = this.game ?? {}, player = players?.get(id);
    if (!state || state.way !== "online" || state.phase !== "podium" || !player || !matches(token, player.secret)) return null;
    if (!state.again?.includes(id)) {
      (state.again ??= []).push(id);
      this.save();
      this.showAll(Date.now());
    }
    return { quizId: state.quizId!, seen: state.slides.flatMap((s) => (s.type === "question" && s.id ? [s.id] : [])), battle: state.battle?.country };
  }

  /** A finished game of this player, for this account. It counts for one account alone: whoever asks first, or who played it. */
  private ended(id: string, token: string, userId: string): Finished | null {
    const player = this.game?.players.get(id), game = player && matches(token, player.secret) && this.game!.finished(id);
    return game && this.claims(player, userId) ? game : null;
  }
  /** Whether this player's game is this account's, from now on if it was nobody's: its points and its rating go to one account. */
  private claims(player: Player, userId: string): boolean {
    if ((player.claimed ?? player.account ?? player.rated ?? userId) !== userId) return false;
    if (!player.claimed) {
      player.claimed = userId;
      this.savePlayers();
    }
    return true;
  }

  /** A finished game played alone, to keep with its player's account. Null: there is none here, or it is not theirs. */
  async finished(id: string, token: string, userId: string): Promise<Finished | null> {
    return this.game?.alone ? this.ended(id, token, userId) : null;
  }

  /** Puts a finished game on the quiz's leaderboard: one played alone, for a part of its points, or online, of somebody who signed in at its end. False: there is no such game, or no leaderboard for it. */
  async rank(id: string, token: string, userId: string, name: string): Promise<boolean> {
    const game = this.ended(id, token, userId), alone = this.game?.alone === true, slides = this.game?.state.slides;
    if (!game?.quizId || isRandom(game.quizId) || !slides || this.game!.battle) return false; // a battle is won by regions, not points
    const score = alone ? countedAlone(game.score) : game.score;
    if (score) await new Results(this.env.DB).save(game.quizId, slides, [{ userId, name, score, hits: game.hits, alone }], game.at);
    return true;
  }

  /** Every game counts for its quiz, whoever plays it. The game goes on even if that fails. */
  private count(now: number) {
    const { quizId } = this.game!.state;
    const news = this.game!.counts(now);
    if (quizId && news) this.ctx.waitUntil(countPlay(this.env.DB, quizId, news).catch(console.error));
    this.note(this.game!.noted(now));
    if (this.game!.state.phase === "podium") this.countAnswers();
  }

  /** Once, when a game is over: how many people got each of the site's questions right, from which later games know how hard it is. */
  private countAnswers() {
    const { state } = this.game!, { tally } = state;
    if (!tally) return;
    state.tally = undefined;
    this.ctx.waitUntil(countAnswers(this.env.DB, tally).catch(console.error));
  }

  /** In the history that the site's owner sees: as the game begins, and as it ends. */
  private note(note: Note | null) {
    if (!note || (!note.end && note.id === this.noted)) return;
    this.noted = note.id;
    this.ctx.waitUntil(noteGame(this.env.DB, note).catch(console.error));
  }

  /** Whether it is on this domain. */
  at(env: Env) {
    return this.env === env;
  }

  /** What is going on here right now, for the site's owner: see playing.ts. */
  live(): Live | null {
    if (!this.game) return null;
    const { way, phase, since, started } = this.game.state;
    return { title: this.game.title, way, people: this.present.size, playing: phase !== "lobby" && phase !== "podium", waiting: phase === "lobby", since: started ?? since };
  }

  /** Online: the meeting point hears how many wait here, and when it takes nobody any more. */
  private announce(open = this.game!.state.phase === "lobby") {
    const { way, code, movesAt } = this.game!.state;
    if (way !== "online") return;
    const news: [string, number | null, number] = [code, open ? this.here().size : null, movesAt];
    if (JSON.stringify(news) === this.told) return;
    this.told = JSON.stringify(news);
    this.ctx.waitUntil(meeting(this.env).tell(...news).catch(console.error));
  }

  /** The game starts: whoever asked for it hears so on their phone, once. If they look at the game already, the app shows nothing. */
  private callAll(now: number) {
    const { state: { code, phase, title }, players } = this.game!;
    if (phase === "lobby") return;
    for (const player of players.values()) if (player.calls) {
      const { lang, ...phone } = player.calls;
      delete player.calls;
      this.ctx.waitUntil(this.env.PUSH.tell(phone, { title: lang === "ro" ? "Jocul începe!" : "Your game is starting!", body: pick(title, lang), link: addressIn(lang, `/${code}`), of: `game-${code}`, until: now + CALL_MS }));
    }
  }

  /** Which online game's end was seen to, however it came: by the clock, or by the last one who saw a video to its end. */
  private settled?: string;
  /** A new phase: kept, timed, and shown to everyone at once. An online game's end is shown with what it did to everybody's rating. */
  private changed(now: number) {
    this.callAll(now);
    const game = this.game!;
    if (game.state.way === "online" && game.state.phase === "podium" && this.settled !== game.name) {
      this.settled = game.name;
      return this.ctx.waitUntil(Promise.all([this.keep(now), this.rate(now)]).then(() => void (this.game === game && this.changed(Date.now()))));
    }
    this.count(now);
    this.watchLead(now);
    if (this.game!.turned) this.keepQuiz(this.game!.state);
    this.game!.turned = false;
    this.save();
    this.stock();
    this.announce();
    this.showAll(now);
  }

  /** `once`: what the same step shows to everyone, for whoever tells more than one of them. */
  private show(ws: LiveSocket, now: number, once?: Once) {
    const seat = this.seats.get(ws);
    if (!seat?.role) return;
    const game = this.game!;
    const view = game.view(seat.role, now, this.here(), seat.id ?? undefined, seat.host, once);
    if (view.me) {
      view.me.leads = this.leads(seat);
      if (view.me.leads && game.state.way === "friends" && game.state.phase === "lobby") view.auto = game.state.auto;
      if (view.me.leads && game.waits) view.next = game.nextStep;
    }
    if (!this.mayPress(seat, game.state.phase)) view.next = null; // a screen opened from the link shows the game, and cannot lead it
    if (seat.role === "screen" || seat.host) view.music = this.music;
    if ((seat.role !== "player" || seat.id) && this.verse?.index === game.state.index && (view.phase === "reveal" || view.phase === "board")) view.verse = this.verse.place;
    if (seat.role === "screen" || !seat.host) view.lang = game.state.lang;
    const { me, ...rest } = view;
    // Every phone is told the same but for its own part. Not so for whoever leads, and in teams, where each has some of its own.
    if (!once || seat.role !== "player" || !me || me.leads || seat.host || view.teams) return send(ws, view);
    once.sent ??= JSON.stringify(rest).slice(0, -1);
    say(ws, `${once.sent},"me":${JSON.stringify(me)}}`);
  }

  /** Someone came, left or looked away, or a projector did: told to the host and the projector, or to everyone where there are none, and while teams gather. */
  private crowd(now: number) {
    const game = this.game!;
    const inLobby = game.state.phase === "lobby";
    const together = inLobby || (!game.led && (game.state.phase === "podium" || game.state.held || game.waits)); // another one may lead now, or end the pause
    if (!game.state.unledAt) game.state.lentAt = 0;
    if (game.state.way === "online" && game.state.phase === "lobby") {
      this.gather(now);
      if (game.tick(now)) return this.changed(now);
      this.save();
      this.announce();
    }
    if (together) this.tell(now, (seat) => seat.id !== null || seat.role === "host" || seat.role === "screen");
    else if (this.isCalm(now)) this.showBig(now);
    else this.counting ??= setTimeout(() => {
      this.counting = null;
      if (this.game) this.showBig(Date.now());
    }, COUNT_MS);
  }

  /** To whoever opened the game and the big screens, from which the sound may now have to come or go. The other phones only hear who is away, when that changed. */
  private showBig(now: number) {
    const once: Once = {}, big = new Set([...this.big, ...this.hosts]);
    for (const ws of big) this.show(ws, now, once);
    if (!this.looked) return;
    this.looked = false;
    const paused = JSON.stringify({ t: "paused", ...this.game!.paused(this.here()) } satisfies ToClient);
    for (const [ws, seat] of this.seats) if (seat.id && !big.has(ws)) say(ws, paused);
  }

  private tally() {
    const { playing, answers } = this.game!;
    for (const ws of this.big) send(ws, { t: "tally", players: playing, answered: answers.size });
  }

  private gather(now: number): boolean {
    return this.game!.gather(this.here(), now);
  }

  private here(): ReadonlySet<string> {
    return this.present;
  }

  private sit(ws: LiveSocket, seat: Seat) {
    seat = { lang: this.seats.get(ws)?.lang, ...seat };
    this.place(ws, seat);
    ws.serializeAttachment(seat);
  }

  /** Every change of who sits where, null for nobody any more. What is known of all of them is counted here, one at a time: in a full room a walk past everyone for each message would take all the site's time. */
  private place(ws: LiveSocket, seat: Seat | null) {
    const was = this.seats.get(ws);
    if (was?.id) this.present.delete(was.id);
    if (seat?.id) this.present.add(seat.id);
    if (seat?.host) this.hosts.add(ws);
    else this.hosts.delete(ws);
    if (seat?.role === "host" || seat?.role === "screen") this.big.add(ws);
    else this.big.delete(ws);
    this.screens += Number(seat?.role === "screen") - Number(was?.role === "screen");
    if (this.present.size) rooms.add(this);
    else rooms.delete(this);
    if (was?.role) this.langs.set(was.lang, this.langs.get(was.lang)! - 1);
    if (seat?.role) this.langs.set(seat.lang, (this.langs.get(seat.lang) ?? 0) + 1);
    if (seat) this.seats.set(ws, seat);
    else this.seats.delete(ws);
    this.look();
    this.watchLead(Date.now());
  }

  /** What the game knows of its screens: how many big ones there are, and which languages are on all of them. */
  private look() {
    if (!this.game) return;
    this.game.screens = this.screens;
    const langs = [...this.langs].flatMap(([lang, n]) => (n ? [lang] : []));
    this.game.langs = langs.length && !langs.includes(undefined) ? (langs as Lang[]) : undefined; // a page from before does not say
  }

  /** In a full room, whoever has been here longest without being the host or a player gives way, so that the host and the players can always connect again. */
  private makeRoom(): boolean {
    for (const [ws, seat] of this.seats) if (!seat.host && !seat.id) return this.drop(ws, 1013, "full"), true;
    return false;
  }

  private drop(ws: LiveSocket, code: number, why: string) {
    this.place(ws, null);
    ws.close(code, why);
  }

  private tooFast(ws: LiveSocket, now: number): boolean {
    const p = this.pace.get(ws);
    if (!p || now - p.from > BURST_MS) this.pace.set(ws, { from: now, count: 1 });
    else p.count++;
    return (p?.count ?? 0) > BURST;
  }

  private save() {
    const { game } = this, { kv } = this.ctx.storage;
    kv.putLater("state", () => ({ ...game!.state, slides: undefined, warmUp: undefined, supply: undefined })); // see `keepQuiz`
    if (!game!.answers.size) for (const [key] of [...kv.list({ prefix: "a:" })]) kv.delete(key);
    this.savePlayers();
    this.ctx.waitUntil(this.schedule());
  }

  private savePlayers() {
    const { players } = this.game!;
    this.ctx.storage.kv.putLater("players", () => [...players.values()]);
  }

  private get expires() {
    const { phase, since, started = since, way, timeUp } = this.game!.state;
    if (phase === "lobby") return since + MOST_MS;
    if (phase !== "podium") return started + MOST_MS; // also while it stands still for somebody who plays alone
    return since + (timeUp && !this.seats.size ? 0 : timeUp || way === "online" ? SHORT_OVER_MS : OVER_MS);
  }

  /** When the last game of this room was over for good, if it had one. */
  private get endedAt(): number | undefined {
    return this.ctx.storage.kv.get<number>("ended");
  }

  /** An online lobby with somebody in it always wakes in the end, for its start or for robots. So it also sees who is gone when the site stopped, as for a new version: nothing else says so. */
  private schedule() {
    const { due, state } = this.game!;
    const lends = state.unledAt && state.lentAt !== state.unledAt && this.mayLend ? state.unledAt + LENDS_MS : Infinity;
    return this.ctx.storage.setAlarm(Math.min(lends, due ?? Infinity, state.robotsAt || Infinity, this.expires));
  }

  /** The host closed the game. Its names and scores go at once; for an hour more, its players may report a question. */
  private async end() {
    const after = this.over();
    const marks = [...this.reported];
    const fresh = [...this.fresh];
    await this.erase();
    if (!after) return;
    this.after = after;
    this.reported = new Set(marks);
    this.fresh = new Map(fresh);
    this.ctx.storage.kv.put("fresh", fresh);
    this.ctx.storage.kv.put("after", after);
    this.ctx.storage.kv.put("reported", marks);
    await this.ctx.storage.setAlarm(Date.now() + OVER_MS);
  }

  /** No game is here any more: first what its players could report goes, and in the end also that there was one. */
  private async forget(now: number) {
    const until = (this.endedAt ?? 0) + ENDED_MS, { kv } = this.ctx.storage;
    if (now >= until) return this.erase();
    this.after = null;
    this.reported.clear();
    this.fresh.clear();
    for (const key of ["after", "reported", "fresh"]) kv.delete(key);
    await this.ctx.storage.setAlarm(until);
  }

  /** Of a game only one thing is left: when it was over, for whoever opens its address again. */
  private async erase() {
    const had = Boolean(this.game);
    if (this.game) {
      this.announce(false);
      this.note(this.game.noted(this.game.state.since, true)); // when it last moved
      this.countAnswers();
    }
    for (const ws of this.seats.keys()) ws.close(CLOSED.gone, "the game is over");
    for (const ws of [...this.seats.keys()]) this.place(ws, null);
    this.game = this.after = null;
    this.reported.clear();
    this.fresh.clear();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (!had) return;
    const now = Date.now();
    this.ctx.storage.kv.put("ended", now);
    await this.ctx.storage.setAlarm(now + ENDED_MS);
  }
}

const send = (ws: LiveSocket, message: ToClient) => say(ws, JSON.stringify(message));
function say(ws: LiveSocket, words: string) {
  try {
    ws.send(words);
  } catch {
    // The socket is closing: webSocketClose follows.
  }
}
