import { afterEach, beforeEach, expect, test } from "bun:test";
import { edge, open, sky, where } from "../src/client/fireworks";

const kinds = ["peony", "ring", "willow"] as const;

test("a spark starts where it was put, slows in the air, and falls in the end", () => {
  for (const kind of kinds) for (const spark of open(kind, 300, 200, 10)) {
    expect(where(spark, 0)).toEqual([300, 200]);
    const speed = (t: number) => Math.hypot(...[0, 1].map((i) => where({ ...spark, g: 0 }, t + 0.01)[i]! - where({ ...spark, g: 0 }, t)[i]!));
    expect(speed(1)).toBeLessThan(speed(0) + 1e-9);
    expect(where(spark, 4)[1]).toBeGreaterThan(where({ ...spark, g: 0 }, 4)[1]);
    expect(spark.life).toBeLessThanOrEqual(3); // what the sky waits for
  }
});

test("the right answer's sparks start on its edge, on all four sides, and fly outwards", () => {
  const box = { x: 40, y: 60, width: 400, height: 90 }, sparks = edge(box, 10), middle = [240, 105];
  const sides = new Set<string>();
  for (const { x, y, vx, vy, g, life } of sparks) {
    const side = x === 40 ? "left" : x === 440 ? "right" : y === 60 ? "top" : y === 150 ? "bottom" : "inside";
    sides.add(side);
    expect([x >= 40 && x <= 440, y >= 60 && y <= 150]).toEqual([true, true]);
    if (side === "left" || side === "right") expect(Math.sign(vx)).toBe(Math.sign(x - middle[0]!));
    if (side === "top") expect(vy).toBeLessThan(0);
    expect(g).toBeGreaterThan(0);
    expect(life).toBeLessThanOrEqual(1.2);
  }
  expect([...sides].sort()).toEqual(["bottom", "left", "right", "top"]);
});

// A canvas that only counts, on a clock of its own.
let now = 0, frames: ((at: number) => void)[] = [], strokes = 0, less = false;
const real = { ...globalThis } as any, clock = performance.now;
beforeEach(() => {
  [now, frames, strokes, less] = [0, [], 0, false];
  performance.now = () => now;
  Object.assign(globalThis, { devicePixelRatio: 2, matchMedia: () => ({ matches: less }), requestAnimationFrame: (f: (at: number) => void) => frames.push(f), cancelAnimationFrame: () => void (frames = []) });
});
afterEach(() => {
  performance.now = clock;
  Object.assign(globalThis, { matchMedia: real.matchMedia, requestAnimationFrame: real.requestAnimationFrame, cancelAnimationFrame: real.cancelAnimationFrame, devicePixelRatio: real.devicePixelRatio });
});
const canvas = () => {
  const paint = new Proxy({}, { get: (_, what) => () => void (what === "stroke" && strokes++), set: () => true });
  return { width: 0, height: 0, clientWidth: 1280, clientHeight: 720, getContext: () => paint, getBoundingClientRect: () => ({ x: 0, y: 0 }) } as unknown as HTMLCanvasElement;
};
const run = (until: number) => { while (now < until) { now += 16; const due = frames; frames = []; due.forEach((f) => f(now)); } };

test("the sky draws while something flies, then rests until the next firework", () => {
  const over = sky(canvas());
  over.shell(50, 20);
  run(1500);
  expect(strokes).toBeGreaterThan(100);
  run(5000);
  expect(frames).toEqual([]);
  const before = strokes;
  over.shell(20, 30, { kind: "willow" });
  run(6500);
  expect(strokes).toBeGreaterThan(before);
  over.stop();
  expect(frames).toEqual([]);
});

test("whoever asked for less motion gets no moving sparks, only a still picture", () => {
  less = true;
  const over = sky(canvas());
  over.shell(50, 20);
  over.burst({ getBoundingClientRect: () => ({ x: 0, y: 0, width: 10, height: 10 }) } as Element);
  expect(frames).toEqual([]);
  expect(strokes).toBe(0);
  over.still([[30, 30], [70, 25, { kind: "ring" }]]);
  expect(strokes).toBeGreaterThan(100);
  expect(frames).toEqual([]);
});
