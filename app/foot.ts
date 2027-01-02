import type { Way } from "./look";

type Style = Record<string, any>;
/**
 * The movement of a part of a drawing about a point of its own, as a layer over the whole drawing makes it. Each moment says the same things in the same order, as else the phone cannot go from one to the next,
 * also the first and the last one; and its steps are as long as the drawing is large. `rests`: how much of it is seen before and after.
 */
export function aboutFoot({ frames, ...way }: Way, by: number, rests: number): Way {
  const all = new Map(Object.entries(frames).map(([at, has]) => [parseFloat(at), has] as const)), fades = [...all.values()].some((has) => has.opacity !== undefined);
  for (const at of [0, 100]) if (!all.has(at)) all.set(at, {});
  const whole = ([at, has]: readonly [number, Style]): [string, Style] => {
    let [x, y, turn, wide, high] = [0, 0, "0deg", 1, 1];
    for (const one of (has.transform ?? []) as Style[]) for (const [name, is] of Object.entries(one)) {
      if (name === "translateX") x = is; else if (name === "translateY") y = is; else if (name === "rotate") turn = is; else if (name === "scale") wide = high = is; else if (name === "scaleX") wide = is; else if (name === "scaleY") high = is;
    }
    const seen = has.opacity ?? (at === 0 || at === 100 ? rests : undefined);
    return [`${at}%`, { ...(fades && seen !== undefined && { opacity: seen }), transform: [{ translateX: x * by }, { translateY: y * by }, { rotate: turn }, { scaleX: wide }, { scaleY: high }] }];
  };
  return { ...way, frames: Object.fromEntries([...all].toSorted(([a], [b]) => a - b).map(whole)) };
}
