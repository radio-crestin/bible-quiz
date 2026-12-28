import type { ComponentChildren } from "preact";
import { isRobot } from "../shared/protocol";
import { store, useStore } from "./store";
import { t } from "./words";

/** Solid shapes on a 24×24 grid: the four answers, the avatars and the windows' medallions. */
const SHAPES = {
  flame: "M12.500 1c.8 4 5.900 6.400 5.900 12.700A6.300 6.300 0 0 1 12 20.500a6.300 6.300 0 0 1-6.400-6.700c0-3.200 2.200-4.600 2.300-7.500 1.800.9 2.900 2.200 3.100 4 1.300-2.400 2-5.700 1.500-9.300z",
  fish: "M1.200 12C5 6.200 12.300 5 17.200 10.500L22.500 6.700v10.600l-5.300-3.800C12.300 19 5 17.800 1.200 12zM7 9.600a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z",
  star: "M12 1.200l3.200 6.900 7.500.9-5.500 5.200 1.400 7.500L12 18l-6.600 3.700 1.400-7.500L1.300 9l7.500-.9z",
  leaf: "M3 21.500C2.500 9.500 9 3 21.500 2.500 22 14.500 16 20 7.300 17.800L15 9.500 5.600 16.300C4.700 17.800 4.200 19.500 4.200 21.500z",
  crown: "M1.800 6.500l5 4L12 2.500l5.200 8 5-4L20 18H4zM4 19.500h16V22H4z",
  cross: "M9.800 1.500h4.400v6h6v4.400h-6v10.600H9.800V11.900h-6V7.500h6z",
  heart: "M12 21.500C4.800 15.800 1.500 12.500 1.500 8.200A5.400 5.400 0 0 1 12 6a5.400 5.400 0 0 1 10.500 2.200c0 4.300-3.300 7.600-10.500 13.300z",
  sun: "M12 6.800a5.200 5.200 0 1 1 0 10.400 5.200 5.200 0 0 1 0-10.400zM10.800 1h2.400l.5 4h-3.400zM10.800 23h2.400l.5-4h-3.400zM1 10.800v2.400l4 .5v-3.400zM23 10.800v2.400l-4 .5v-3.400zM3.400 5.100l1.700-1.700 3.200 2.500-2.400 2.400zM20.600 5.100l-1.700-1.700-3.200 2.500 2.400 2.400zM3.400 18.900l1.700 1.700 3.200-2.500-2.400-2.400zM20.600 18.900l-1.700 1.700-3.200-2.500 2.400-2.400z",
  ship: "M8.500 2.500h7v4h-7zM5 7.500h14v5H5zM1.500 13.500h21c-.5 4-3 7.500-6.500 7.500H8c-3.500 0-6-3.500-6.500-7.500z",
  book: "M1.500 4.500c3.800-1.300 7-.9 9.700 1v15.300c-2.700-1.800-5.900-2.200-9.700-1zM22.500 4.500c-3.800-1.300-7-.9-9.700 1v15.300c2.700-1.800 5.900-2.200 9.700-1z",
  dove: "M1 13.500c2.500.4 4.700-.2 6.500-1.800C7.200 7.500 9 3.500 13 1.500c.2 3 1 5.200 2.700 6.900 1-.9 2.300-1.300 3.700-.9l3.100 2.300-3 .9c-.2 5.800-4 9.800-9.700 9.800-2 0-3.700-.4-5.300-1.300 1.600-.2 2.900-.8 3.800-1.900C5 17 2.500 15.700 1 13.500z",
  anchor: "M12 1.500a3.200 3.200 0 0 1 1.500 6V9H17v3h-3.500v6.900c2.700-.4 4.600-1.800 5.300-4L16.500 14l5.500-2.500c0 6.500-4 11-10 11s-10-4.500-10-11L7.500 14l-2.300.9c.7 2.200 2.600 3.600 5.300 4V12H7V9h3.500V7.500a3.200 3.200 0 0 1 1.500-6z",
  robot: "M11 4.300a2 2 0 1 1 2 0V6h4.500A3.500 3.500 0 0 1 21 9.500v8a3.500 3.500 0 0 1-3.500 3.500h-11A3.500 3.500 0 0 1 3 17.500v-8A3.500 3.500 0 0 1 6.500 6H11zM8.300 9.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM15.700 9.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 16v1.900h8V16zM.500 11.500h1.500v4.500H.500zM22 11.500h1.500v4.500H22z",
} as const;
export type ShapeName = keyof typeof SHAPES;
const NAMES = (Object.keys(SHAPES) as ShapeName[]).filter((name) => name !== "robot"); // whoever has this face is one

export const Shape = ({ name }: { name: ShapeName }) => (
  <svg class="symbol" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" fill-rule="evenodd" d={SHAPES[name]} />
  </svg>
);

/** The four answers, always in this order: a colour each, and an icon where the quiz asks for them. */
export const TILES = [
  { name: "red", symbol: "flame" },
  { name: "blue", symbol: "fish" },
  { name: "yellow", symbol: "star" },
  { name: "green", symbol: "leaf" },
] as const satisfies { name: string; symbol: ShapeName }[];

/** Whether the open quiz wants an icon on each option. No quiz does by itself. */
export const icons = store(false);
/** The icon of the option with this number, if there is to be one: every option on every screen takes it from here. */
export const OptionIcon = ({ n }: { n: number }) => (useStore(icons) ? <Shape name={TILES[n]!.symbol} /> : null);

export const GLASS = ["#e0304e", "#1d74e4", "#f0a014", "#17a35b", "#7c4df0", "#2bb7e8", "#ef5da0", "#ffd34d"];

/** The same numbers every time for the same words. */
export function dice(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ids count up as people join, so the first 84 of a room all look different: 7 colours by 12 shapes. */
export function Avatar({ id }: { id: string }) {
  if (isRobot({ id })) return <span class="avatar" style={{ "--c": "#66739c" }}><Shape name="robot" /></span>;
  const n = parseInt(id) || 0;
  return <span class="avatar" style={{ "--c": GLASS[n % 7] }}><Shape name={NAMES[n % NAMES.length]!} /></span>;
}

/** A quiz's cover: two flat shapes in a colour that stays the same everywhere. What it holds is the quiz's name, in large letters. */
export function Cover({ seed, children }: { seed: string; children?: ComponentChildren }) {
  const roll = dice(seed);
  return <span class={`face c${Math.floor(roll() * 6)} p${Math.floor(roll() * 4)}`} aria-hidden={children ? undefined : "true"}>{children}</span>;
}
/** The same, small and without a name. */
export const Window = ({ seed }: { seed: string; wide?: boolean }) => <span class="window"><Cover seed={seed} /></span>;

export const Logo = () => <span class="logo"><img src="/logo.svg" alt="" width="40" height="40" /><span>{t.appName}</span></span>;
