/** The outline of a region on a map, as scripts/make/maps.ts writes it: "M304 131l2 4 -1 4z", one or several rings of straight lines. */
export type Ring = [x: number, y: number][];
const known = new Map<string, Ring[]>();
export function ringsOf(path: string): Ring[] {
  let rings = known.get(path);
  if (rings) return rings;
  known.set(path, (rings = []));
  let x = 0, y = 0;
  for (const [, how, rest] of path.matchAll(/([a-z])([^a-z]*)/gi)) {
    if (/z/i.test(how!)) { [x, y] = rings.at(-1)?.[0] ?? [0, 0]; continue; }
    if (!/[ml]/i.test(how!)) { rings.length = 0; break; } // curves are only in icons, which nobody presses
    const all = rest!.match(/-?[\d.]+/g)?.map(Number) ?? [], by = how === how!.toLowerCase();
    if (/m/i.test(how!)) rings.push([]);
    for (let i = 0; i + 1 < all.length; i += 2) rings.at(-1)!.push([(x = (by ? x : 0) + all[i]!), (y = (by ? y : 0) + all[i + 1]!)]);
  }
  return rings;
}
