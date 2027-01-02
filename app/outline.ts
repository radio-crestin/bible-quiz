import { type Ring, ringsOf } from "../src/client/outline";

export { ringsOf };
/** Whether a point lies inside. */
export function holds(path: string, x: number, y: number): boolean {
  let inside = false;
  for (const ring of ringsOf(path)) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
/** The middle of its largest ring. */
export function middleOf(path: string): [x: number, y: number] {
  const ring = ringsOf(path).reduce((a, b) => (b.length > a.length ? b : a), [[0, 0]] as Ring), xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}
