import { Unheard } from "../host/link";
import { LiveObject } from "../host/live";
import type { Country } from "../shared/battle";
import { NEW } from "../shared/memory";
import { EVERY, common } from "../shared/parts";
import type { Way } from "../shared/protocol";
import { type Draw, drawName, drawOf } from "../shared/random";
import type { OpenLobby } from "../shared/results";
import { notAsked } from "../shared/warm-up";
import type { Played } from "./game";
import { newSecret, secretHash } from "./hashes";
import { drawn } from "./random";
import { roomOf } from "./stubs";

const KEY = "lobby:";
/** So long those who played the last game together come first, before others may come to their rematch. */
const AMONG_THEM_MS = 10_000;
const COMING_MS = 5000; // whoever opened a lobby a moment ago is on their way to it
/** `again`: the rematch of the game with this code, which is for those who were in it until then. */
interface Lobby extends OpenLobby { code: string; opened: number; again?: { of: string; until: number } }
/** The parts of the Bible that a game's questions come from, or null where it is about something else, or is a certain quiz. */
const partsOf = (its: Draw | null) => (its && !its.about ? (its.parts ?? EVERY) : null);

/**
 * Where people who play online meet: one place for the whole site. Whoever wants the same quiz waits together, each map apart; and whoever takes questions at random,
 * with those who chose the same parts of the Bible or, where nobody did, the most of them: the questions then come from what everybody there chose.
 */
export class Online extends LiveObject<Env> {
  /** One after another: two who come at the same moment meet. */
  private last: Promise<unknown> = Promise.resolve();
  private turn<T>(what: () => Promise<T>): Promise<T> {
    const turn = this.last.then(what, what);
    this.last = turn.catch(() => {});
    return turn;
  }
  private get lobbies(): Lobby[] {
    return [...this.ctx.storage.kv.list<Lobby>({ prefix: KEY })].map(([, lobby]) => lobby);
  }
  private keep(lobby: Lobby) {
    this.ctx.storage.kv.put<Lobby>(KEY + lobby.code, lobby);
  }

  /** The code of the room to wait in. `battle`: for this country's map. */
  enter(quizId: string, quiz: Played, at: string, battle?: Country): Promise<string> {
    return this.turn(async () => {
      const now = Date.now(), open = this.lobbies.filter((l) => l.battle === battle && !(l.again && l.again.until > now)), want = drawOf(quizId), mine = partsOf(want);
      for (const lobby of open.filter((l) => l.quizId === quizId)) if (await this.goes(lobby, { ...quiz, quizId })) return lobby.code;
      // Nobody waits for the same: with whoever has the most in common. An empty lobby is no company.
      const near = mine ? open.flatMap((lobby) => {
        const its = drawOf(lobby.quizId), parts = partsOf(its), both = parts && its!.count === want!.count && (lobby.waiting > 0 || now - lobby.opened < COMING_MS) ? common(mine, parts) : [];
        return both.length ? [{ lobby, both, name: drawName({ count: its!.count, about: null, parts: both }) }] : [];
      }).sort((a, b) => b.both.length - a.both.length || b.lobby.waiting - a.lobby.waiting) : [];
      for (const { lobby, name } of near) {
        const other = name === lobby.quizId ? null : await this.draws(name, quiz);
        if (await this.goes(lobby, other ?? { ...quiz, quizId: name })) return lobby.code;
      }
      return this.opens({ ...quiz, quizId }, at, battle);
    });
  }

  /** The rematch of a game: the same kind, with other questions where they are drawn. Whoever of it asks first opens the lobby, and the others come there. */
  again(of: string, at: string): Promise<string | null> {
    return this.turn(async () => {
      const last = await roomOf(this.env, of).played();
      if (!last) return null;
      const { quiz, battle } = last, there = this.lobbies.find((l) => l.again?.of === of);
      if (there && (await roomOf(this.env, there.code).takes({ ...quiz, quizId: there.quizId }))) return there.code;
      const ids = quiz.slides.flatMap((s) => (s.type === "question" && s.id ? [s.id] : []));
      return this.opens((await this.draws(quiz.quizId!, quiz, ids)) ?? quiz, at, battle, { of, until: Date.now() + AMONG_THEM_MS });
    });
  }

  /** Questions by this name, or null where they are not drawn for each game. */
  private async draws(name: string, { warmUp }: Played, seen: string[] = []): Promise<(Played & { quizId: string }) | null> {
    const other = await drawn(this.env.DB, name, { level: NEW.level, seen, missed: [] });
    return other && { ...other, files: (await this.env.MEDIA.toPlay(other.slides)).files, warmUp: warmUp && notAsked(warmUp, other.slides) };
  }

  /** Whether that room takes one more, for this quiz. */
  private async goes(lobby: Lobby, quiz: Played & { quizId: string }): Promise<boolean> {
    if (!(await roomOf(this.env, lobby.code).takes(quiz))) return false;
    const now = this.ctx.storage.kv.get<Lobby>(KEY + lobby.code); // it may have said something meanwhile
    if (now) this.keep({ ...now, quizId: quiz.quizId, title: quiz.title });
    return true;
  }

  private async opens(quiz: Played & { quizId?: string }, at: string, battle?: Country, again?: Lobby["again"]): Promise<string> {
    const code = await newRoom(this.env, quiz, secretHash(newSecret()), at, "online", false, undefined, undefined, battle, Boolean(again)); // a host nobody can be
    for (const old of this.lobbies) if (!old.waiting && old.quizId === quiz.quizId && old.battle === battle && !old.again) this.ctx.storage.kv.delete(KEY + old.code);
    this.keep({ code, quizId: quiz.quizId!, title: quiz.title, opened: Date.now(), waiting: 0, startsAt: 0, battle, again });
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
    return this.lobbies.filter((l) => l.waiting > 0 && !(l.again && l.again.until > now)).map(({ code: _, again: __, opened: ___, ...l }) => l).sort((a, b) => b.waiting - a.waiting);
  }
}

/** Opens a room under a code nobody uses. `at`: the address of the site where it is made. */
export async function newRoom(env: Env, quiz: Played, hostHash: string, at: string, way: Way, apart = false, by?: string, from?: string, country?: Country, hurry = false): Promise<string> {
  // While Redis is away a new game is made at this copy, under one of the codes that are its own.
  for (let tries = 0, away = 0; tries < 10; ) {
    const code = String(100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000));
    try {
      if (await roomOf(env, code).create(code, quiz, hostHash, at, way, apart, by, from, country, hurry)) return code;
      tries++;
    } catch (error) {
      if (!(error instanceof Unheard)) throw error;
      if (++away === 100) throw error; // this copy has just started, and has none: whoever asks tries another one
    }
  }
  throw new Error("no free code");
}
