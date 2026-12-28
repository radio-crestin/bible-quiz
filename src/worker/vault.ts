import { hashPassword, verifyPassword } from "better-auth/crypto";
import { DurableObject } from "cloudflare:workers";
import { HOUR, forget } from "./people";
import { Results } from "./results";
import { fill } from "./shelf";

/**
 * What a Worker on Cloudflare's free plan has no room for. It keeps nothing.
 * - Processor time: a good password hash takes longer than a Worker's 10 ms, and an object gets 30 seconds.
 * - An hourly clock: an account has five timed jobs for all its sites, and an object's alarm is not one of them.
 */
export class Vault extends DurableObject<Env> {
  hash(password: string): Promise<string> {
    return hashPassword(password);
  }

  verify(hash: string, password: string): Promise<boolean> {
    return verifyPassword({ hash, password });
  }

  /** Starts the clock, unless it is going. */
  async tick() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + HOUR);
  }

  override async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + HOUR); // first, so that one bad hour does not stop the clock
    const now = Date.now();
    for (const job of [() => forget(this.env.DB, now), () => new Results(this.env.DB).sweep(now), () => fill(this.env.DB)]) await job().catch((error) => console.error(error));
  }
}
