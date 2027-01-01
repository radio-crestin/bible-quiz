/** Flat fireworks: every spark is a stroke that thins out, placed by a formula of time alone. */

export interface Spark { x: number; y: number; vx: number; vy: number; g: number; drag: number; life: number; tail: number; size: number; color: string; late?: string; wink?: number }
/** Where a spark is `t` seconds after it flew off: it slows in the air, and falls. */
export function where({ x, y, vx, vy, g, drag }: Spark, t: number): [number, number] {
  const slowed = (1 - Math.exp(-drag * t)) / drag;
  return [x + vx * slowed, y + vy * slowed + (g / drag) * (t - slowed)];
}

export type Kind = "peony" | "ring" | "willow";
export interface Shell { kind?: Kind; color?: string; late?: string; size?: number; onBoom?: () => void }
interface Show { at: number; life: number; draw: (seconds: number) => void }

const RISE = 0.75; // seconds from the ground to where it opens
const GOLD = "#ffc21a", LILAC = "#b4cbfb", TURN = Math.PI * 2;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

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

function stroke(paint: CanvasRenderingContext2D, spark: Spark, t: number) {
  const { life, tail, color, late, wink } = spark, part = t / life;
  if (part > 1 || (wink && part > 0.7 && Math.sin(t * 46 + wink) > 0.35)) return; // gone, or it glitters out
  const thin = part < 0.45 ? 1 : 1 - ((part - 0.45) / 0.55) ** 1.6, long = Math.min(t, tail);
  paint.strokeStyle = (part > 0.5 && late) || color;
  let from = where(spark, t);
  for (let i = 1; i <= 4; i++) {
    const to = where(spark, t - (long * i) / 4);
    paint.lineWidth = Math.max(0.2, spark.size * thin * (1 - ((i - 1) / 4) * 0.85));
    paint.beginPath();
    paint.moveTo(...from);
    paint.lineTo(...to);
    paint.stroke();
    from = to;
  }
}

/** The sky over a canvas. It draws only while something is in it; whoever asked for less motion sees one still picture of open fireworks, and no sparks. */
export function sky(canvas: HTMLCanvasElement) {
  const paint = canvas.getContext("2d")!, shows: Show[] = [], waits = new Set<ReturnType<typeof setTimeout>>();
  let frame = 0, w = 0, h = 0, u = 1;
  const measure = () => {
    const sharp = Math.min(devicePixelRatio || 1, 2);
    [w, h] = [canvas.clientWidth, canvas.clientHeight];
    u = Math.min(w, h * 1.78) / 100;
    if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) [canvas.width, canvas.height] = [Math.round(w * sharp), Math.round(h * sharp)];
    paint.setTransform(sharp, 0, 0, sharp, 0, 0);
    paint.lineCap = "round";
  };
  const step = (now: number) => {
    paint.clearRect(0, 0, w, h);
    for (let i = shows.length; i--; ) if (now - shows[i]!.at > shows[i]!.life * 1000) shows.splice(i, 1);
    for (const { at, draw } of shows) if (now >= at) draw((now - at) / 1000);
    frame = shows.length ? requestAnimationFrame(step) : 0;
    if (!frame) canvas.width = canvas.height = 0; // as large as the screen, it takes megabytes of the graphics chip's memory: only while there is something in it
  };
  const show = (life: number, draw: Show["draw"]) => {
    shows.push({ at: performance.now(), life, draw });
    frame ||= requestAnimationFrame(step);
  };
  return {
    /** One shell rises and opens at x, y, both in hundredths of the canvas. */
    shell(x: number, y: number, { kind = "peony", onBoom, ...look }: Shell = {}) {
      if (calm()) return;
      measure();
      const { color = GOLD, size = 1 } = look, X = (x / 100) * w, Y = (y / 100) * h, from = X + (Math.random() - 0.5) * 12 * u, ground = h + 2 * u;
      const sparks = open(kind, X, Y, u, look), climb = (part: number) => 1 - (1 - Math.max(0, part)) ** 2.2;
      const on = (k: number): [number, number] => [from + (X - from) * k, ground + (Y - ground) * k];
      if (onBoom) {
        const boom = setTimeout(() => (waits.delete(boom), onBoom()), RISE * 1000);
        waits.add(boom);
      }
      show(RISE + 3, (t) => {
        if (t < RISE) {
          paint.strokeStyle = "#ffe9ae";
          paint.lineWidth = 0.34 * u * (1 - (t / RISE) * 0.6);
          paint.beginPath();
          paint.moveTo(...on(climb(t / RISE)));
          paint.lineTo(...on(climb(t / RISE - 0.16)));
          paint.stroke();
          return;
        }
        const since = t - RISE;
        if (since < 0.26) {
          paint.globalAlpha = 0.22 * (1 - since / 0.26);
          paint.fillStyle = color;
          paint.beginPath();
          paint.arc(X, Y, (4 + since * 52) * u * size, 0, TURN);
          paint.fill();
          paint.globalAlpha = 1;
        }
        for (const spark of sparks) stroke(paint, spark, since);
      });
    },
    /** Sparks from the edge of something on the page. */
    burst(from: Element, size = 1) {
      if (calm()) return;
      measure();
      const box = from.getBoundingClientRect(), mine = canvas.getBoundingClientRect(), sparks = edge({ x: box.x - mine.x, y: box.y - mine.y, width: box.width, height: box.height }, u, size);
      show(1.2, (t) => sparks.forEach((spark) => stroke(paint, spark, t)));
    },
    /** For whoever asked for less motion: fireworks already open, and still. */
    still(all: [x: number, y: number, look?: Shell][]) {
      measure();
      paint.clearRect(0, 0, w, h);
      for (const [x, y, look] of all) for (const spark of open(look?.kind ?? "peony", (x / 100) * w, (y / 100) * h, u, look)) stroke(paint, spark, 0.55);
    },
    stop() {
      cancelAnimationFrame(frame);
      waits.forEach(clearTimeout);
      waits.clear();
      shows.length = frame = 0;
      canvas.width = canvas.height = 0;
    },
  };
}
export type Sky = ReturnType<typeof sky>;
