/** The sparks of fireworks: where each flies, by a formula of time alone. The website paints them (fireworks.ts), the app moves them (fireworks.native.ts). */

export interface Spark { x: number; y: number; vx: number; vy: number; g: number; drag: number; life: number; tail: number; size: number; color: string; late?: string; wink?: number }
/** Where a spark is `t` seconds after it flew off: it slows in the air, and falls. */
export function where({ x, y, vx, vy, g, drag }: Spark, t: number): [number, number] {
  const slowed = (1 - Math.exp(-drag * t)) / drag;
  return [x + vx * slowed, y + vy * slowed + (g / drag) * (t - slowed)];
}

export type Kind = "peony" | "ring" | "willow";
export interface Shell { kind?: Kind; color?: string; late?: string; size?: number; onBoom?: () => void }

export const GOLD = "#ffc21a", LILAC = "#b4cbfb", TURN = Math.PI * 2;

/** The sparks of one firework that opens at x, y. `u`: a hundredth of the sky's width. */
export function open(kind: Kind, x: number, y: number, u: number, { color = GOLD, late = "#fff", size = 1 }: Shell = {}): Spark[] {
  const spark = (angle: number, speed: number, more: Partial<Spark> = {}): Spark => ({
    x, y, vx: Math.cos(angle) * speed * size * u, vy: Math.sin(angle) * speed * size * u,
    g: 9 * u, drag: 1.9, life: 1.5 + Math.random() * 0.5, tail: 0.17, size: 0.42 * u * size, color, late, wink: 1 + Math.random() * 9, ...more,
  });
  const many = (n: number, one: (i: number) => Spark) => Array.from({ length: n }, (_, i) => one(i));
  if (kind === "willow") return many(60, () => spark(Math.random() * TURN, 12 + Math.sqrt(Math.random()) * 22, { life: 2.3 + Math.random() * 0.7, tail: 0.42, g: 13 * u, drag: 1.5, size: 0.32 * u * size }));
  if (kind === "ring") return [...many(40, (i) => spark((i / 40) * TURN, 30)), ...many(22, () => spark(Math.random() * TURN, Math.random() * 13, { color: late, late: undefined, life: 1 }))];
  return [...many(54, (i) => spark((i / 54) * TURN + Math.random() * 0.05, 33 + Math.random() * 5)), ...many(30, (i) => spark((i / 30) * TURN + Math.random() * 0.1, 17 + Math.random() * 4, { color: late, late: color, life: 1.2 + Math.random() * 0.3 }))];
}

/** Sparks that fly off all along the edge of a box: the right answer's tile. */
export function edge(box: { x: number; y: number; width: number; height: number }, u: number, size = 1, n = 46): Spark[] {
  const { x, y, width, height } = box, colors = ["#fff", GOLD, "#fff", LILAC];
  return Array.from({ length: n }, (_, i) => {
    let along = ((i + Math.random() * 0.6) / n) * 2 * (width + height), px: number, py: number;
    if (along < width) [px, py] = [along, 0];
    else if ((along -= width) < height) [px, py] = [width, along];
    else if ((along -= height) < width) [px, py] = [width - along, height];
    else [px, py] = [0, height - (along - width)];
    const out = Math.atan2((py / height - 0.5) * 1.1 + (py === 0 ? -0.6 : py === height ? 0.6 : 0), (px / width - 0.5) * 1.1 + (px === 0 ? -0.6 : px === width ? 0.6 : 0));
    const speed = (16 + Math.random() * 26) * size * u;
    return { x: x + px, y: y + py, vx: Math.cos(out) * speed, vy: Math.sin(out) * speed - 7 * u * size, g: 34 * u * size, drag: 2.6, life: 0.65 + Math.random() * 0.5, tail: 0.09, size: (0.42 + Math.random() * 0.3) * u * size, color: colors[i % 4]! };
  });
}
