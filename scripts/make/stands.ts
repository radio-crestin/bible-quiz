/**
 * Where the three towers of a base stand in each region of each map, so that they are wholly inside it and as large as fits there: `base` in src/client/lands, the point between their feet and how large they are drawn.
 * And the regions that are too narrow for towers one could see on a phone, where no base is offered: NARROW in src/shared/near.ts. scripts/make/maps.ts does this after it drew a map; by itself, after the towers were drawn anew (src/client/towers.tsx):
 *
 *   bun scripts/make/stands.ts
 */
import { join } from "node:path";
import { ringsOf } from "../../src/client/outline";
import { BROAD, GREAT_DOWN, PLACES, RIM_WIDE, SLIM } from "../../src/client/towers";

type P = [x: number, y: number];
const MOST = 0.9; // no larger than this, however large the region is
const SPARE = 0.96; // of two places nearly as good, the one more in the middle
const LEAST_PX = 18; // all three together, on a phone

/** The line around some points, as a rope would lie. */
function ropeAround(points: P[]): P[] {
  const all = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]), half = (some: P[]) => some.reduce<P[]>((rope, p) => {
    for (let a, b; (b = rope.at(-1)) && (a = rope.at(-2)) && (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0; ) rope.pop();
    return [...rope, p];
  }, []).slice(0, -1);
  return [...half(all), ...half(all.toReversed())];
}
/** The corners of a tower's outline, which is written in points and the ends of its curves. */
const cornersOf = (d: string) => { let [x, y] = [0, 0]; return [...d.matchAll(/([MLHVQ])([^A-Z]*)/g)].flatMap(([, how, rest]) => { const n = rest!.match(/-?\d*\.?\d+/g)!.map(Number), all: P[] = []; for (let i = 0; i < n.length; i += how === "H" || how === "V" ? 1 : 2) { [x, y] = how === "H" ? [n[i]!, y] : how === "V" ? [x, n[i]!] : [n[i]!, n[i + 1]!]; all.push([x, y]); } return all; }); };
/** Around all three towers and their white rim. */
export const AROUND = ropeAround(PLACES.flatMap(({ x: place, great }) => cornersOf(great ? BROAD : SLIM).flatMap(([x, y]) => Array.from({ length: 12 }, (_, i): P => [x + place + (RIM_WIDE / 2) * Math.cos((i * Math.PI) / 6), y + (great ? GREAT_DOWN : 0) + (RIM_WIDE / 2) * Math.sin((i * Math.PI) / 6)]))));
const ends = (i: 0 | 1): P => [Math.min(...AROUND.map((p) => p[i])), Math.max(...AROUND.map((p) => p[i]))], [left, right] = ends(0), [top, bottom] = ends(1);
export const WIDE = right - left, MIDDLE = (top + bottom) / 2;

/** How large the towers can be about a point before they reach another one: by the side of the rope that is towards it. */
const sides = AROUND.flatMap(([ax, ay], i) => { const [bx, by] = AROUND[(i + 1) % AROUND.length]!, [nx, ny] = [by - ay, ax - bx], far = nx * ax + ny * (ay - MIDDLE); return [nx / far, ny / far]; });
function until(x: number, y: number) { let most = 0; for (let i = 0; i < sides.length; i += 2) most = Math.max(most, sides[i]! * x + sides[i + 1]! * y); return most; }

/** The place for a base in a region with this outline: [x, y] between the towers' feet, and their size. */
export function standIn(d: string): [x: number, y: number, by: number] {
  const lines = ringsOf(d).flatMap((ring) => ring.map((a, i) => [...a, ...ring[(i + 1) % ring.length]!] as [number, number, number, number]));
  const border = lines.flatMap(([ax, ay, bx, by]) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3)); return Array.from({ length: n }, (_, i): P => [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]); });
  const inside = (x: number, y: number) => lines.reduce((is, [ax, ay, bx, by]) => (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !is : is), false);
  const sizeAt = (x: number, y: number, least = 0) => { if (!inside(x, y)) return 0; let size = MOST; for (const [a, b] of border) if ((size = Math.min(size, until(a - x, b - y))) <= least) return 0; return size; };
  const xs = border.map((p) => p[0]), ys = border.map((p) => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let most = 0;
  /** The best of the places on a grid, and those that are nearly as good. */
  const look = (x0: number, x1: number, y0: number, y1: number, step: number) => { const all: { x: number; y: number; size: number }[] = []; for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) { const size = sizeAt(x, y, 0.85 * most); if (size) (all.push({ x, y, size }), (most = Math.max(most, size))); } return all.sort((a, b) => b.size - a.size); };
  const step = Math.max(x1 - x0, y1 - y0) / 30, first = look(x0 + step / 2, x1, y0 + step / 2, y1, step), fine = Math.max(1, step / 6);
  const near = first.slice(0, 4).flatMap(({ x, y }) => look(x - step, x + step, y - step, y + step, fine)).sort((a, b) => b.size - a.size), best = near[0]!;
  const isGood = ({ size }: { size: number }) => size >= SPARE * best.size, wide = first.filter(isGood), good = [...first, ...near].filter(isGood), all = wide.length > 2 ? wide : good;
  const mean = (of: "x" | "y") => all.reduce((sum, one) => sum + one[of], 0) / all.length, [mx, my] = [mean("x"), mean("y")];
  const { x, y, size } = good.reduce((a, b) => (Math.hypot(b.x - mx, b.y - my) < Math.hypot(a.x - mx, a.y - my) ? b : a));
  return [Math.round(x), Math.round(y - MIDDLE * size), Math.floor(size * 100) / 100];
}

/** Writes them in the maps' files, and which regions are too narrow. */
export async function placeBases(codes: readonly string[]) {
  const root = join(import.meta.dir, "../.."), file = join(root, "src/shared/near.ts"), narrow: Record<string, number[]> = {};
  for (const code of codes) {
    const at = join(root, `src/client/lands/${code}.json`), { w, h, regions }: { w: number; h: number; regions: { d: string; base?: number[] }[] } = await Bun.file(at).json(), onPhone = Math.min(358 / w, 430 / h);
    const placed = regions.map(({ d, base: _, ...rest }) => ({ ...rest, base: standIn(d), d }));
    await Bun.write(at, `{"w":${w},"h":${h},"regions":[\n${placed.map((r) => JSON.stringify(r)).join(",\n")}\n]}\n`);
    narrow[code] = placed.flatMap(({ base }, r) => (base[2] * WIDE * onPhone < LEAST_PX ? [r] : []));
  }
  const near = (await Bun.file(file).text()).replace(/\n\/\*\* Too narrow[^]*$/, "");
  await Bun.write(file, `${near}\n/** Too narrow for the towers of a base that one could see on a phone: made by scripts/make/stands.ts. */\nexport const NARROW: Partial<Record<string, number[]>> = {\n${codes.filter((code) => narrow[code]!.length).map((code) => `  ${code}: ${JSON.stringify(narrow[code])},`).join("\n")}\n};\n`);
}
if (import.meta.main) await placeBases(Object.keys((await import("../../src/shared/near")).NEAR));
