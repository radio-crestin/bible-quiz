import { Unheard } from "../host/link";
import { LiveObject } from "../host/live";
import type { Country } from "../shared/battle";
import { EVERY, common } from "../shared/parts";
import type { Way } from "../shared/protocol";
import { type Draw, drawName, drawOf } from "../shared/random";
import { LEVELS, commonLevels } from "../shared/ranks";
import type { OpenLobby } from "../shared/results";
import { notAsked } from "../shared/warm-up";
import type { Played } from "./game";
import { newSecret, secretHash } from "./hashes";
import { drawn } from "./random";
import { roomOf } from "./stubs";

const KEY = "waits:", BEFORE = "lobby:"; // by the room's code; the versions before kept them by the quiz, under the other word, and nobody would clear those away
const LOST_MS = 30_000; // one that should have started so long ago is gone, and could not say so
const PATIENCE_MS = 2000; // for one room's answer, while everybody else who wants to play waits too
/** So long those who played the last game together come first, before others may come to their rematch. */
const AMONG_THEM_MS = 10_000;
const COMING_MS = 5000; // whoever was sent to a lobby a moment ago is on their way to it
/** `again`: the rematch of the game with this code, which is for those who were in it until then. */
interface Lobby extends OpenLobby { code: string; came: number; again?: { of: string; until: number } }
type Named = Played & { quizId: string };
/** The parts of the Bible that a game's questions come from, or null where it is about something else, or is a certain quiz. */
const partsOf = (its: Draw | null) => (its && !its.about ? (its.parts ?? EVERY) : null);

/**
 * Where people who play online meet: one place for the whole site. Whoever wants the same quiz waits together, each map apart; and whoever takes questions at random,
 * with those who chose the same parts of the Bible and the same difficulties or, where nobody did, the most of them: the questions then come from what everybody there chose.
 */
export class Online extends LiveObject<Env> {
  /** One after another: two who come at the same moment meet. */
  private last: Promise<unknown> = Promise.resolve();
  private turn<T>(what: () => Promise<T>): Promise<T> {
    const turn = this.last.then(what, what);
    this.last = turn.catch(() => {});
    return turn;
  }
  private cleared = false;
  private get lobbies(): Lobby[] {
    const { kv } = this.ctx.storage, now = Date.now();
    if (!this.cleared) for (const [key] of [...kv.list({ prefix: BEFORE })]) kv.delete(key);
    this.cleared = true;
    return [...kv.list<Lobby>({ prefix: KEY })].flatMap(([key, lobby]) => (lobby.startsAt && now - lobby.startsAt > LOST_MS ? (kv.delete(key), []) : [lobby]));
  }
  private keep(lobby: Lobby) {
    this.ctx.storage.kv.put<Lobby>(KEY + lobby.code, lobby);
  }

  /** The code of the room to wait in. `battle`: for this country's map. */
  async enter(quizId: string, quiz: Played, at: string, battle?: Country): Promise<string> {
    // What two choices share is drawn between two turns: nobody waits for somebody else's questions. Who waits may be others by then, so it is looked at again.
    const brought = new Map([[quizId, { ...quiz, quizId }]]);
    for (;;) {
      const found = await this.turn(() => this.finds(quizId, brought, at, battle));
      if ("code" in found) return found.code;
      brought.set(found.needs, await this.draws(found.needs, quiz));
    }
  }

  /** The room for whoever wants this quiz; or the name of what they share with those who wait, where its questions are not among the `brought` yet. */
  private async finds(quizId: string, brought: Map<string, Named>, at: string, battle?: Country): Promise<{ code: string } | { needs: string }> {
    const now = Date.now(), open = this.lobbies.filter((l) => l.battle === battle && !(l.again && l.again.until > now)), want = drawOf(quizId), mine = partsOf(want), hard = want?.levels ?? LEVELS, own = brought.get(quizId)!;
    const same = open.filter((l) => l.quizId === quizId), company = (l: Lobby) => l.waiting > 0 || now - l.came < COMING_MS;
    for (const lobby of same.filter(company)) if (await this.goes(lobby, own)) return lobby;
    // Nobody waits for the same: with whoever has the most in common. An empty lobby is no company.
    const near = mine ? open.flatMap((lobby) => {
      const its = drawOf(lobby.quizId), parts = partsOf(its), both = parts && its!.count === want!.count && company(lobby) ? common(mine, parts) : [], levels = commonLevels(hard, its?.levels ?? LEVELS);
      return both.length && levels.length ? [{ lobby, both, levels, name: drawName({ count: its!.count, about: null, parts: both, levels }) }] : [];
    }).sort((a, b) => b.both.length - a.both.length || b.levels.length - a.levels.length || b.lobby.waiting - a.lobby.waiting) : [];
    for (const { lobby, name } of near) {
      const stays = name === lobby.quizId; // all that they chose is wanted here too: they keep their questions
      if (!stays && !brought.has(name)) return { needs: name }; // what this one brought may hold what the others left out
      if (await this.goes(lobby, stays ? undefined : brought.get(name))) return lobby;
    }
    for (const lobby of same.filter((l) => !company(l))) if (await this.goes(lobby, own)) return lobby;
    return { code: await this.opens(own, at, battle) };
  }

  /** The rematch of a game: whoever of it asks first opens its lobby, with the quiz that they `brought`, and the others come there. Null where there is none yet, and nothing to open it with. */
  again(of: string, brought?: { quiz: Named; at: string; battle?: Country }): Promise<string | null> {
    return this.turn(async () => {
      const there = this.lobbies.find((l) => l.again?.of === of);
      if (there && (await this.goes(there))) return there.code;
      return brought ? this.opens(brought.quiz, brought.at, brought.battle, { of, until: Date.now() + AMONG_THEM_MS }) : null;
    });
  }

  private drawing = new Map<string, Promise<Named>>();
  /** Questions by this name: once for all who need them at the same moment. */
  private draws(name: string, { warmUp }: Played): Promise<Named> {
    const draw = async () => {
      const other = (await drawn(this.env.DB, name))!;
      return { ...other, files: (await this.env.MEDIA.toPlay(other.slides)).files, warmUp: warmUp && notAsked(warmUp, other.slides) };
    };
    const under = this.drawing.get(name) ?? draw().finally(() => this.drawing.delete(name));
    this.drawing.set(name, under);
    return under;
  }

  /** Whether that room takes one more, for this quiz or, without one, for its own. One that takes nobody is no lobby any more; of one that doesn't answer nothing is known, and it keeps nobody waiting. */
  private async goes(lobby: Lobby, quiz?: Named): Promise<boolean> {
    const { kv } = this.ctx.storage, key = KEY + lobby.code;
    const takes = await Promise.race([roomOf(this.env, lobby.code).takes(quiz), Bun.sleep(PATIENCE_MS)]).catch((error) => console.error("A lobby does not answer", error));
    if (takes === false) kv.delete(key);
    if (!takes) return false;
    const now = kv.get<Lobby>(key); // it may have said something meanwhile
    if (now) this.keep({ ...now, came: Date.now(), ...(quiz && { quizId: quiz.quizId, title: quiz.title }) });
    return true;
  }

  private async opens(quiz: Named, at: string, battle?: Country, again?: Lobby["again"]): Promise<string> {
    const code = await newRoom(this.env, quiz, secretHash(newSecret()), at, "online", false, undefined, undefined, battle, Boolean(again)); // a host nobody can be
    for (const old of this.lobbies) if (!old.waiting && old.quizId === quiz.quizId && old.battle === battle && !old.again) this.ctx.storage.kv.delete(KEY + old.code);
    this.keep({ code, quizId: quiz.quizId, title: quiz.title, came: Date.now(), waiting: 0, startsAt: 0, battle, again });
    return code;
  }

  /** A room says how many wait in it, or null once it takes nobody any more. */
  async tell(code: string, waiting: number | null, startsAt = 0) {
    const { kv } = this.ctx.storage, lobby = kv.get<Lobby>(KEY + code);
    if (!lobby) return;
    if (waiting === null) kv.delete(KEY + code);
    else this.keep({ ...lobby, waiting, startsAt });
  }

  async list(): Promise<OpenLobby[]> {
    const now = Date.now();
    return this.lobbies.filter((l) => l.waiting > 0 && !(l.again && l.again.until > now)).map(({ code: _, again: __, came: ___, ...l }) => l).sort((a, b) => b.waiting - a.waiting);
  }
}

/** Opens a room under a code nobody uses: one that had no game this week, if ten tries find it, else also one whose game is over. So games that are over never keep anyone from a new one, however many they are. `at`: the address of the site where it is made. */
export async function newRoom(env: Env, quiz: Played, hostHash: string, at: string, way: Way, apart = false, by?: string, from?: string, country?: Country, hurry = false): Promise<string> {
  // While Redis is away a new game is made at this copy, under one of the codes that are its own.
  for (let tries = 0, away = 0; tries < 20; ) {
    const code = String(100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000));
    try {
      if (await roomOf(env, code).create(code, quiz, hostHash, at, way, apart, by, from, country, hurry, tries >= 10)) return code;
      tries++;
    } catch (error) {
      if (!(error instanceof Unheard)) throw error;
      if (++away === 100) throw error; // this copy has just started, and has none: whoever asks tries another one
    }
  }
  throw new Error("no free code");
}
