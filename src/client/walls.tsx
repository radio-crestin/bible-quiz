import type { View } from "../shared/protocol";
import { MAP_END_MS, PLACES_MS } from "./pace";
import { useHeld, useLeft } from "./live";

/** How far in they are, and how dark it is, with so many seconds left. */
const wallsAt = (left: number) => [6 - left, (6 - left) * 0.075] as const;

/**
 * The stage's two giant shapes, which feel what the room feels: they step in with each heartbeat of the last five seconds,
 * are closest while everyone waits for the answer, and swing open with it. `--k`: how far in, from 0 to 5.4.
 * `once`: on what a player holds they step in a single time, when those five seconds begin. Each step draws the whole page anew: five in a row kept the graphics chip of an iPad above 90%.
 */
export function Walls({ view, once }: { view: View; once?: boolean }) {
  const { phase } = view;
  const left = Math.ceil(useLeft(phase === "open" ? view.closesAt : phase === "podium" && view.screens ? view.since + (view.battle ? MAP_END_MS : PLACES_MS[0]) : 0) / 1000);
  const held = useHeld(view);
  const [k, dark] = held ? [5.4, 0.42] : phase === "open" && left > 0 && left <= 5 ? wallsAt(once ? 2 : left) : phase === "ready" ? [1.4, 0.12] : phase === "podium" && left > 0 && (view.teams ?? view.top)?.some((one) => one.score) ? [2, 0.3] : [0, 0];
  return <div class={`walls ${k ? "" : "open"}`} style={{ "--k": k, "--dark": dark }} aria-hidden="true"><i class="rays" /><i class="disc" /><i class="wedge" /><i class="dark" /></div>;
}
