/**
 * Which copy of the site has which live objects. They are dealt out in shares, each to one copy at a time, and PostgreSQL's locks say to whom: a copy has a share for as long as its
 * connection holds that lock (locks.ts), and it saves over the same connection. So there is never a moment when two copies could save the same object, and no list that may be wrong.
 */

export const SHARES = 128;

/** The same in every version, for as long as two of them may run beside each other. */
export const shareOf = (key: string) => Bun.hash.xxHash32(key) % SHARES;

/** Shares that nobody has, each to whoever has the fewest then. Every copy that sees the same comes to the same, so no two reach for one. `counts`: how many each copy has. */
export function deal(free: readonly number[], counts: ReadonlyMap<string, number>): Map<string, number[]> {
  const all = [...counts].map(([copy, n]) => ({ copy, n, given: [] as number[] })).sort((a, b) => (a.copy < b.copy ? -1 : 1));
  for (const share of all.length ? free : []) {
    const least = all.reduce((a, b) => (b.n < a.n ? b : a));
    least.n++;
    least.given.push(share);
  }
  return new Map(all.map(({ copy, given }) => [copy, given]));
}
