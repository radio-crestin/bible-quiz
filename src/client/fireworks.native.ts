/** The same fireworks in the app: the sparks of fireworks.ts, each a small view that the phone moves by itself (app/sky.tsx). */
import type { Flying, SkyHandle } from "../../app/sky";
import { type Shell, type Spark, edge, open, where } from "./fireworks-sparks";

export { type Kind, type Shell, type Spark, edge, open, where } from "./fireworks-sparks";
const RISE_MS = 750, STEPS = 8;
let thrown = 0;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The way of one spark, as frames: quick at first, then falling, and smaller towards its end. */
function flies(spark: Spark, wait: number): Flying {
  const frames: Flying["frames"] = {}, size = Math.max(3, spark.size * 2.4);
  for (let i = 0; i <= STEPS; i++) {
    const part = (i / STEPS) ** 1.6, [x, y] = where(spark, part * spark.life);
    frames[`${Math.round(part * 1000) / 10}%`] = { opacity: part < 0.7 ? 1 : Math.max(0, (1 - part) / 0.3), transform: [{ translateX: x }, { translateY: y }, { scale: 1 - part * 0.55 }], ...(spark.late && { backgroundColor: part < 0.45 ? spark.color : spark.late }) };
  }
  return { key: `s${++thrown}`, size, round: true, color: spark.color, frames, ms: spark.life * 1000, wait };
}

export function sky(canvas: HTMLCanvasElement) {
  const over = canvas as unknown as SkyHandle, waits = new Set<ReturnType<typeof setTimeout>>(), u = () => Math.min(over.clientWidth, over.clientHeight * 1.78) / 100;
  return {
    /** One shell rises and opens at x, y, both in hundredths of the sky. */
    shell(x: number, y: number, { kind = "peony", onBoom, ...look }: Shell = {}) {
      if (calm()) return;
      const w = over.clientWidth, h = over.clientHeight, [X, Y] = [(x / 100) * w, (y / 100) * h], from = X + (Math.random() - 0.5) * 12 * u(), sparks = open(kind, X, Y, u() * 1.6, look);
      if (onBoom) { const boom = setTimeout(() => (waits.delete(boom), onBoom()), RISE_MS); waits.add(boom); }
      const climbs: Flying = { key: `r${++thrown}`, size: 5, round: true, color: "#ffe9ae", ms: RISE_MS, wait: 0, frames: { "0%": { opacity: 1, transform: [{ translateX: from }, { translateY: h }] }, "60%": { opacity: 1, transform: [{ translateX: from + (X - from) * 0.87 }, { translateY: h + (Y - h) * 0.87 }] }, "100%": { opacity: 0.4, transform: [{ translateX: X }, { translateY: Y }] } } };
      over.throws([climbs, ...sparks.filter((_, i) => i % 2 === 0).map((spark) => flies(spark, RISE_MS))]);
    },
    /** Sparks from the edge of something on the screen. */
    burst(from: Element, size = 1) {
      if (calm()) return;
      const box = from.getBoundingClientRect(), mine = over.getBoundingClientRect();
      over.throws(edge({ x: box.x - mine.x, y: box.y - mine.y, width: box.width, height: box.height }, u(), size, 34).map((spark) => flies(spark, 0)));
    },
    still(_: [x: number, y: number, look?: Shell][]) {},
    stop() { waits.forEach(clearTimeout); waits.clear(); over.clear(); },
  };
}
export type Sky = ReturnType<typeof sky>;
