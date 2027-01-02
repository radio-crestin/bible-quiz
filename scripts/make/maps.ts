/**
 * Draws the maps that sides play for: src/client/lands, and which regions touch which, src/shared/near.ts. What is on them is said in lands.ts.
 * The borders are those of Natural Earth (naturalearthdata.com), in the public domain; it needs `unzip`, and fetches mapshaper by itself.
 *
 *   bun scripts/make/maps.ts          all of them
 *   bun scripts/make/maps.ts RO MD    just these
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LANDS, WORLD, type Land } from "./lands";
import { placeBases } from "./stands";

type P = [number, number];
type Feature = { type: "Feature"; geometry: any; properties: { r: string; c?: string } };
const root = join(import.meta.dir, "../.."), work = await mkdtemp(join(tmpdir(), "maps-"));
const LONGEST = 1000; // the longer side of a map
const FEWEST_KM2 = 100, WORLD_KM2 = 60_000; // islands smaller than this are not drawn

async function run(cmd: string[]) {
  const job = Bun.spawn(cmd, { stdout: "ignore", stderr: "pipe" }), said = await new Response(job.stderr).text();
  if (await job.exited) throw new Error(`${cmd.join(" ").slice(0, 200)}\n${said.slice(-600)}`);
}
const mapshaper = (...args: string[]) => run(["bunx", "mapshaper@0.8.41", ...args]);
async function natural(scale: string, file: string, fields: string): Promise<{ geometry: any; properties: Record<string, string> }[]> {
  const zip = join(work, `${file}.zip`), out = join(work, `${file}.json`);
  await Bun.write(zip, await fetch(`https://naciscdn.org/naturalearth/${scale}/cultural/${file}.zip`));
  await run(["unzip", "-qo", zip, "-d", work]);
  await mapshaper(join(work, `${file}.shp`), "-filter-fields", fields, "-o", out, "format=geojson");
  return (await Bun.file(out).json()).features;
}

const polygonsOf = (g: any): P[][][] => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : (g.geometries ?? []).flatMap(polygonsOf));
const area = (ring: P[]) => ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

/** The parts of a country, each with the region that it goes to. */
function partsOf(code: string, land: Land, all: Awaited<ReturnType<typeof natural>>): Feature[] {
  const wanted = Object.entries(land.regions).map(([r, how]) => ({ r, named: how.startsWith("="), of: new Set(how.startsWith("=") ? how.slice(1).split("|") : how.split(" ").map((c) => `${code}-${c}`)), found: new Set<string>() }));
  const parts = all.flatMap(({ geometry, properties: { iso_a2, iso_3166_2: iso, region } }): Feature[] => {
    const one = iso === land.without ? undefined : wanted.find((w) => (w.named ? iso_a2 === code && w.of.has(region!) : w.of.has(iso!)));
    if (!one) return [];
    const c = one.named ? region! : iso!;
    one.found.add(c);
    return [{ type: "Feature", geometry, properties: { r: one.r, c } }];
  });
  for (const { r, of, found } of wanted) if (found.size !== of.size) console.log(`${code} ${r}: not in the data: ${[...of].filter((c) => !found.has(c))}`);
  return parts;
}

function partsOfWorld(all: Awaited<ReturnType<typeof natural>>): Feature[] {
  const regions = new Map(Object.entries(WORLD).flatMap(([r, countries]) => countries.split(" ").map((c) => [c, r] as const)));
  return all.flatMap(({ geometry, properties }) => polygonsOf(geometry).flatMap((polygon): Feature[] => {
    const [x, y] = polygon[0]!.reduce(([a, b], p) => [a + p[0] / polygon[0]!.length, b + p[1] / polygon[0]!.length], [0, 0]);
    let country = properties.ADM0_A3!;
    if (country === "RUS" && x > 32 && x < 37 && y > 44 && y < 46.5) country = "UKR"; // Crimea, which this data gives to who holds it
    if (country === "FRA" && x < -40) country = "GUY"; // French Guiana lies among its neighbours
    const r = regions.get(country);
    return r ? [{ type: "Feature", geometry: { type: "Polygon", coordinates: polygon }, properties: { r } }] : [];
  }));
}

/** What mapshaper wrote: each region's polygons, and which regions share a border. */
function read(topology: any) {
  const { scale: [kx, ky], translate: [tx, ty] } = topology.transform, geometries = (Object.values(topology.objects)[0] as any).geometries as any[];
  const arcs: P[][] = topology.arcs.map((arc: P[]) => { let x = 0, y = 0; return arc.map(([dx, dy]) => [(x += dx) * kx + tx, (y += dy) * ky + ty] as P); });
  const ringOf = (some: number[]) => some.flatMap((n, i) => (n < 0 ? arcs[~n]!.toReversed() : arcs[n]!).slice(i ? 1 : 0));
  const owners = new Map<number, Set<number>>(), near = geometries.map(() => new Set<number>());
  const shapes = geometries.map((g, region) => {
    const polygons: number[][][] = g.type === "Polygon" ? [g.arcs] : g.arcs;
    for (const n of polygons.flat(2)) owners.set(n < 0 ? ~n : n, (owners.get(n < 0 ? ~n : n) ?? new Set()).add(region));
    return { name: g.properties.r as string, polygons: polygons.map((rings) => rings.map(ringOf)) };
  });
  for (const some of owners.values()) for (const a of some) for (const b of some) if (a !== b) near[a]!.add(b);
  return { shapes, near };
}

const apart = (a: P[], b: P[]) => { let least = Infinity; for (const p of a) for (const q of b) least = Math.min(least, Math.hypot(p[0] - q[0], p[1] - q[1])); return least; };
/** Over the sea: whatever stays apart is joined to the closest region, until all can be reached. */
function bridge(shapes: { polygons: P[][][] }[], near: Set<number>[]) {
  const gap = shapes.map((a, i) => shapes.map((b, j) => (j <= i ? Infinity : Math.min(...a.polygons.flatMap((p) => b.polygons.map((q) => apart(p[0]!, q[0]!)))))));
  for (;;) {
    const reached = new Set([0]);
    for (const at of reached) for (const next of near[at]!) reached.add(next);
    if (reached.size === shapes.length) return;
    let best = { i: 0, j: 0, far: Infinity };
    gap.forEach((row, i) => row.forEach((far, j) => { if (reached.has(i) !== reached.has(j) && far < best.far) best = { i, j, far }; }));
    near[best.i]!.add(best.j);
    near[best.j]!.add(best.i);
  }
}

/** The point of a region that is farthest from its border, for what stands on it, and how far that is. */
function middle(polygons: P[][][]): { at: P; room: number } {
  const ring = polygons.map((p) => p[0]!).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0]!, xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  let best = { at: [xs[0]!, ys[0]!] as P, room: -1 };
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 5) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 5) {
    let inside = false, room = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      room = Math.min(room, Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)));
    }
    if (inside && room > best.room) best = { at: [x, y], room };
  }
  return { at: best.at, room: Math.round(best.room) };
}

async function draw(code: string, parts: Feature[], land: Partial<Land>): Promise<number[][]> {
  const world = code === "world", from = join(work, `${code}.in.json`), to = join(work, `${code}.topo.json`);
  await Bun.write(from, JSON.stringify({ type: "FeatureCollection", features: parts }));
  let [x0, y0, x1, y1] = [180, 90, -180, -90];
  for (const part of parts) if (!land.move?.[part.properties.c!]) for (const polygon of polygonsOf(part.geometry)) for (const [x, y] of polygon[0]!) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  const lon = { NZ: 172.5, US: -96 }[code] ?? (x0 + x1) / 2; // these two have islands beyond the line where the day changes
  const moves = Object.entries(land.move ?? {}).flatMap(([c, { by, scale }]) => ["-affine", `where=c == ${JSON.stringify(c)}`, `shift=${by}`, ...(scale ? [`scale=${scale}`] : [])]);
  await mapshaper(from, ...(code === "NZ" ? ["-clip", "bbox=166,-48,179,-34"] : []), "-clean", "-proj", world ? "+proj=robin +lon_0=11" : `+proj=laea +lat_0=${(y0 + y1) / 2} +lon_0=${lon}`, ...moves, "-dissolve", "r",
    "-simplify", "visvalingam", "weighted", `resolution=${world ? 700 : 300}`, "-filter-islands", `min-area=${land.islands ?? (world ? WORLD_KM2 : FEWEST_KM2)}km2`, "-clean", "-o", to, "format=topojson", "quantization=1200", "bbox");
  const topology = await Bun.file(to).json(), { shapes, near } = read(topology), [left, bottom, right, top] = topology.bbox, k = LONGEST / Math.max(right - left, top - bottom);
  const drawn = shapes.map(({ name, polygons }) => ({ name, polygons: polygons.map((rings) => rings.map((ring) => ring.map(([x, y]): P => [Math.round((x - left) * k), Math.round((top - y) * k)]).filter((p, i, all) => !i || p[0] !== all[i - 1]![0] || p[1] !== all[i - 1]![1]))) }));
  bridge(drawn, near);
  const regions = drawn.map(({ name, polygons }) => {
    const d = polygons.flat().filter((ring) => ring.length > 3).map((ring) => `M${ring[0]!.join(" ")}l${ring.slice(1, -1).map((p, i) => `${p[0] - ring[i]![0]} ${p[1] - ring[i]![1]}`).join(" ")}z`).join("");
    const [ro, en] = name.split("|");
    return { name: en ? { ro, en } : ro!, ...middle(polygons), d };
  });
  const w = Math.round((right - left) * k), h = Math.round((top - bottom) * k);
  await Bun.write(join(root, `src/client/lands/${code}.json`), `{"w":${w},"h":${h},"regions":[\n${regions.map((r) => JSON.stringify(r)).join(",\n")}\n]}\n`);
  const onPhone = Math.min(358 / w, 430 / h), small = regions.filter((r) => r.room * onPhone < 9).map((r) => (typeof r.name === "string" ? r.name : r.name.en));
  console.log(`${code}: ${regions.length} regions${small.length ? `, narrow on a phone: ${small.join(", ")}` : ""}`);
  return near.map((some) => [...some].sort((a, b) => a - b));
}

const only = process.argv.slice(2), codes = [...Object.keys(LANDS), "world"].filter((code) => !only.length || only.includes(code));
const file = join(root, "src/shared/near.ts"), before: Record<string, number[][]> = only.length ? (await import(file)).NEAR : {}, near = { ...before };
try {
  await mapshaper("-v"); // fetched once, before several want it at the same time
  const [states, countries] = await Promise.all([natural("10m", "ne_10m_admin_1_states_provinces", "iso_a2,iso_3166_2,region"), natural("110m", "ne_110m_admin_0_countries", "ADM0_A3")]);
  const queue = [...codes];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let code; (code = queue.shift()); ) near[code] = code === "world" ? await draw(code, partsOfWorld(countries), {}) : await draw(code, partsOf(code, LANDS[code]!, states), LANDS[code]!);
  }));
  const rows = [...Object.keys(LANDS), "world"].filter((code) => near[code]).map((code) => `  ${code}: ${JSON.stringify(near[code])},`);
  await Bun.write(file, `/** Which regions of each map touch, by land or over the sea: made by scripts/make/maps.ts, in the order of src/client/lands. */\nexport const NEAR = {\n${rows.join("\n")}\n} satisfies Record<string, number[][]>;\n`);
  await placeBases(Object.keys(near));
} finally {
  await rm(work, { recursive: true, force: true });
}
