import type { Across } from "../host/locks";

/**
 * Many at a time, or one alone, each in the order they came: whoever wants to be alone waits for those who are inside, and whoever comes after waits for it.
 * But only for the ones that came before: however many ask to be alone, one after another, everyone else has their turn too.
 * It holds within this process and, with `across`, for all copies of the site.
 */
export class Alone {
  private inside = 0;
  private closed = false; // the one inside is alone
  private line: { alone: boolean; enter: () => void }[] = [];

  constructor(private readonly across?: Across) {}

  among<T>(work: () => Promise<T>): Promise<T> {
    return this.turn(false, work);
  }

  alone<T>(work: () => Promise<T>): Promise<T> {
    return this.turn(true, work);
  }

  private async turn<T>(alone: boolean, work: () => Promise<T>): Promise<T> {
    await new Promise<void>((enter) => {
      this.line.push({ alone, enter });
      this.next();
    });
    try {
      return await (this.across ? this.across.turn(alone, work) : work());
    } finally {
      this.inside--;
      this.closed = false;
      this.next();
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
