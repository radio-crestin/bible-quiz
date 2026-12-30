/**
 * Many at a time, or one alone: whoever wants to be alone waits for those who are inside, and whoever comes after waits for it.
 * It holds within this process, and the site is one process: README.md.
 */
export class Alone {
  private inside = 0;
  private line: Promise<unknown> = Promise.resolve(); // the ones alone, one after another
  private waits = 0;
  private empty: (() => void) | null = null;

  async among<T>(work: () => Promise<T>): Promise<T> {
    while (this.waits) await this.line;
    this.inside++;
    try {
      return await work();
    } finally {
      if (!--this.inside) this.empty?.();
    }
  }

  alone<T>(work: () => Promise<T>): Promise<T> {
    this.waits++;
    const mine = this.line.then(async () => {
      try {
        if (this.inside) await new Promise<void>((ok) => (this.empty = ok));
        this.empty = null;
        return await work();
      } finally {
        this.waits--;
      }
    });
    this.line = mine.catch(() => {});
    return mine;
  }
}
