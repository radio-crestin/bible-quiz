import { DurableObject } from "cloudflare:workers";
import type { Way } from "../shared/protocol";
import type { OpenLobby } from "../shared/results";
import type { Played } from "./game";
import { Results } from "./results";
import { newSecret, secretHash } from "./secrets";
import { roomOf } from "./stubs";

const DAY = 24 * 3_600_000;
const KEY = "lobby:";
interface Lobby extends OpenLobby { code: string }

/** Where people who play online meet: one open lobby for each quiz. There is a single one of these for the whole site. */
export class Online extends DurableObject<Env> {
  private turns = new Map<string, Promise<string>>();

  /** The code of the room to wait in. Asked for at the same moment by many, all get the same one. */
  async enter(quizId: string, quiz: Played): Promise<string> {
    const before = this.turns.get(quizId);
    const turn = (async () => {
      await before?.catch(() => {});
      return this.find(quizId, quiz);
    })();
    this.turns.set(quizId, turn);
    try {
      return await turn;
    } finally {
      if (this.turns.get(quizId) === turn) this.turns.delete(quizId);
    }
  }

  private async find(quizId: string, quiz: Played): Promise<string> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + DAY);
    const open = this.ctx.storage.kv.get<Lobby>(KEY + quizId);
    if (open && (await roomOf(this.env, open.code).takes())) return open.code;
    const code = await newRoom(this.env, quiz, secretHash(newSecret()), "online", quizId); // a host nobody can be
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

  /** Results are deleted when their time is up, whether or not anybody plays. */
  override async alarm() {
    const now = Date.now();
    const next = await new Results(this.env.DB).sweep(now);
    if (next !== null) await this.ctx.storage.setAlarm(Math.max(next, now + 60_000));
  }
}

/** Opens a room under a code nobody uses. */
export async function newRoom(env: Env, quiz: Played, hostHash: string, way: Way, quizId?: string): Promise<string> {
  for (let tries = 0; tries < 10; tries++) {
    const code = String(100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000));
    if (await roomOf(env, code).create(code, quiz, hostHash, way, quizId)) return code;
  }
  throw new Error("no free code");
}
