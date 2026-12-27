import { GLASS } from "./art";

/** Shards of stained glass from both sides of the screen, for a few seconds. */
export function confetti(canvas: HTMLCanvasElement, seconds = 7): () => void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const paint = canvas.getContext("2d")!;
  const w = (canvas.width = canvas.clientWidth);
  const h = (canvas.height = canvas.clientHeight);
  const unit = Math.min(w, h * 1.8) / 100;
  const shards = Array.from({ length: 170 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      x: side < 0 ? -2 * unit : w + 2 * unit, y: h * (0.55 + Math.random() * 0.35), wait: Math.random() * 1.6,
      vx: -side * (20 + Math.random() * 55) * unit, vy: -(45 + Math.random() * 45) * unit,
      size: (0.8 + Math.random() * 1.3) * unit, angle: Math.random() * 7, spin: (Math.random() - 0.5) * 9, flip: Math.random() * 7,
      color: GLASS[i % GLASS.length]!, corners: 3 + (i % 3),
    };
  });
  let last = performance.now();
  const start = last;
  let frame = requestAnimationFrame(function step(at) {
    const dt = Math.min(0.04, (at - last) / 1000);
    const age = (at - start) / 1000;
    last = at;
    paint.clearRect(0, 0, w, h);
    paint.globalAlpha = Math.min(1, Math.max(0, seconds - age));
    for (const s of shards) {
      if (age < s.wait) continue;
      s.vy += 62 * unit * dt;
      s.vx *= 1 - 1.3 * dt;
      s.vy *= 1 - 1.1 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.spin * dt;
      paint.save();
      paint.translate(s.x, s.y);
      paint.rotate(s.angle);
      paint.scale(1, Math.cos(s.flip + age * 5));
      paint.beginPath();
      for (let c = 0; c < s.corners; c++) paint.lineTo(Math.cos((c / s.corners) * 6.283) * s.size, Math.sin((c / s.corners) * 6.283) * s.size);
      paint.closePath();
      paint.fillStyle = s.color;
      paint.fill();
      paint.restore();
    }
    if (age < seconds) frame = requestAnimationFrame(step);
    else paint.clearRect(0, 0, w, h);
  });
  return () => cancelAnimationFrame(frame);
}
