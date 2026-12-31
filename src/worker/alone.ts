import type { Across } from "../host/locks";

const AGAIN_MS = 500;

/**
 * Many at a time, or one alone, each in the order they came: whoever wants to be alone waits for those who are inside, and whoever comes after waits for it.
 * But only for the ones that came before: however many ask to be alone, one after another, everyone else has their turn too.
 * It holds within this process and, with `across`, for all copies of the site.
 */
export class Alone {
  private inside = 0;
  private closed = false; // the one inside is alone
  private line: { alone: boolean; enter: () => void }[] = [];

  /** So long at least does one try to come in, where another copy keeps them out: longer than PostgreSQL needs to notice that a copy's whole server is gone (noticeDeath in src/host/locks.ts). */
  patience = 35_000;
  constructor(private readonly across?: Across) {}

  among<T>(work: () => Promise<T>): Promise<T> {
    return this.turn(false, work);
  }

  alone<T>(work: () => Promise<T>): Promise<T> {
    return this.turn(true, work);
  }

  private async turn<T>(alone: boolean, work: () => Promise<T>): Promise<T> {
    for (const end = Date.now() + this.patience; ; await Bun.sleep(AGAIN_MS)) { // out of the line meanwhile, so that the others here go on
      await new Promise<void>((enter) => {
        this.line.push({ alone, enter });
        this.next();
      });
      try {
        if (!this.across) return await work();
        const goOut = await this.across.comeIn(alone);
        if (goOut) try { return await work(); } finally { await goOut(); }
      } finally {
        this.inside--;
        this.closed = false;
        this.next();
      }
      if (Date.now() > end) throw new Error("another copy of the site lets nobody sign in, or never ends to");
    }
  }

  private next() {
    for (let first; (first = this.line[0]) && !this.closed && !(first.alone && this.inside); ) {
      this.line.shift();
      this.inside++;
      this.closed = first.alone;
      first.enter();
    }
  }
}
