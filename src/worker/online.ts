import { Unheard } from "../host/link";
import { LiveObject } from "../host/live";
import type { Way } from "../shared/protocol";
import type { OpenLobby } from "../shared/results";
import type { Played } from "./game";
import { newSecret, secretHash } from "./hashes";
import { roomOf } from "./stubs";

const KEY = "lobby:";
interface Lobby extends OpenLobby { code: string }

/** Where people who play online meet: one open lobby for each quiz. There is a single one of these for the whole site. */
export class Online extends LiveObject<Env> {
  private turns = new Map<string, Promise<string>>();

  /** The code of the room to wait in. Asked for at the same moment by many, all get the same one. */
  async enter(quizId: string, quiz: Played, at: string): Promise<string> {
    const before = this.turns.get(quizId);
    const turn = (async () => {
      await before?.catch(() => {});
      return this.find(quizId, quiz, at);
    })();
    this.turns.set(quizId, turn);
    try {
      return await turn;
    } finally {
      if (this.turns.get(quizId) === turn) this.turns.delete(quizId);
    }
  }

  private async find(quizId: string, quiz: Played, at: string): Promise<string> {
    const open = this.ctx.storage.kv.get<Lobby>(KEY + quizId);
    if (open && (await roomOf(this.env, open.code).takes(quiz))) {
      const lobby = this.ctx.storage.kv.get<Lobby>(KEY + quizId); // it may have said something meanwhile
      if (lobby?.code === open.code) this.ctx.storage.kv.put<Lobby>(KEY + quizId, { ...lobby, title: quiz.title });
      return open.code;
    }
    const code = await newRoom(this.env, { ...quiz, quizId }, secretHash(newSecret()), at, "online"); // a host nobody can be
    this.ctx.storage.kv.put<Lobby>(KEY + quizId, { code, quizId, title: quiz.title, waiting: 0, startsAt: 0 });
    return code;
  }

  /** A room says how many wait in it, or null once it takes nobody any more. */
  async tell(quizId: string, code: string, waiting: number | null, startsAt = 0) {
    const kv = this.ctx.storage.kv;
    const lobby = kv.get<Lobby>(KEY + quizId);
    if (lobby?.code !== code) return; // a newer one took its place
    if (waiting === null) kv.delete(KEY + quizId);
    else kv.put<Lobby>(KEY + quizId, { ...lobby, waiting, startsAt });
  }

  async list(): Promise<OpenLobby[]> {
    return [...this.ctx.storage.kv.list<Lobby>({ prefix: KEY })]
      .filter(([, l]) => l.waiting > 0)
      .map(([, { code: _, ...l }]) => l)
      .sort((a, b) => b.waiting - a.waiting);
  }
}

/** Opens a room under a code nobody uses. `at`: the address of the site where it is made. */
export async function newRoom(env: Env, quiz: Played, hostHash: string, at: string, way: Way, apart = false, by?: string, from?: string): Promise<string> {
  // While Redis is away a new game is made at this copy, under one of the codes that are its own.
  for (let tries = 0, away = 0; tries < 10; ) {
    const code = String(100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000));
    try {
      if (await roomOf(env, code).create(code, quiz, hostHash, at, way, apart, by, from)) return code;
      tries++;
    } catch (error) {
      if (!(error instanceof Unheard)) throw error;
      if (++away === 100) throw error; // this copy has just started, and has none: whoever asks tries another one
    }
  }
  throw new Error("no free code");
}
