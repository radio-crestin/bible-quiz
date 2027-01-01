import { LiveObject } from "../host/live";
import { HOUR, forget } from "./people";
import { forgetGuests } from "./rating";
import { Results } from "./results";
import { tellOwner } from "./waiting";

/** The hourly clock: what has served its purpose goes, and the owner hears of new quizzes that wait. It keeps nothing itself. */
export class Vault extends LiveObject<Env> {
  /** Starts the clock, unless it is going. */
  async tick() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + HOUR);
  }

  override async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + HOUR); // first, so that one bad hour does not stop the clock
    const now = Date.now();
    for (const job of [() => forget(this.env.DB, now), () => new Results(this.env.DB).sweep(now), () => forgetGuests(this.env.DB, now), () => this.env.MEDIA.sweep(now), () => tellOwner(this.env, now)]) await job().catch((error) => console.error(error));
  }
}
