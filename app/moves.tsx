/** @jsxImportSource react */
/** Movements that go on for long, evenly: the light that turns behind the stage, the bar of the time. The phone carries them on by itself (modules/moves), and the app does nothing for their frames. */
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";
import type { Play } from "./look";

type Place = [part: number, points: number];
/** `turn`: degrees, again and again; or `from` where `to` where, in parts of its own width and points. `gone`: how long ago it began. */
export interface Steady { turn?: number; from?: Place; to?: Place; ms: number; gone?: number; still?: boolean }
export const Moves = requireNativeView<ViewProps & Steady>("Moves") as ComponentType<ViewProps & Steady & { ref?: unknown }>;

const placeOf = (frame: Play | undefined): Place | null => {
  const all = (frame?.transform ?? []) as Record<string, number | string>[], place: Place = [0, 0];
  if (!frame || Object.keys(frame).some((name) => name !== "transform")) return null;
  for (const one of all) for (const [name, by] of Object.entries(one)) { if (name !== "translateX") return null; if (typeof by === "string") place[0] += parseFloat(by) / 100; else place[1] += by; }
  return place;
};
/** A movement that the phone can carry by itself: sideways, evenly, for a second or longer. Null: another one. */
export function steadyOf({ frames, ms, wait, ease, fill, paused }: Play): Steady | null {
  if (ease !== "linear" || ms < 1000 || fill !== "both" || Object.keys(frames).length !== 2) return null;
  const from = placeOf(frames["0%"]), to = placeOf(frames["100%"]);
  return from && to && { from, to, ms, gone: -wait, still: paused };
}
