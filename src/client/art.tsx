import type { ComponentChildren } from "preact";
import { pictureOf } from "./pictures";
import { store, useStore } from "./store";
import { t } from "./words";

/** Solid shapes on a 24×24 grid: a sign for each of the four answers. */
const SHAPES = {
  flame: "M12.500 1c.8 4 5.900 6.400 5.900 12.700A6.300 6.300 0 0 1 12 20.500a6.300 6.300 0 0 1-6.400-6.700c0-3.200 2.200-4.600 2.300-7.500 1.800.9 2.900 2.200 3.100 4 1.300-2.400 2-5.700 1.500-9.300z",
  fish: "M1.200 12C5 6.200 12.300 5 17.200 10.500L22.500 6.700v10.600l-5.300-3.800C12.300 19 5 17.800 1.200 12zM7 9.600a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z",
  star: "M12 1.200l3.200 6.900 7.500.9-5.500 5.200 1.400 7.500L12 18l-6.600 3.700 1.400-7.500L1.300 9l7.500-.9z",
  leaf: "M3 21.500C2.500 9.500 9 3 21.500 2.500 22 14.500 16 20 7.300 17.800L15 9.500 5.600 16.300C4.700 17.800 4.200 19.500 4.200 21.500z",
} as const;
type ShapeName = keyof typeof SHAPES;

const Shape = ({ name }: { name: ShapeName }) => (
  <svg class="symbol" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" fill-rule="evenodd" d={SHAPES[name]} />
  </svg>
);

/** The four answers, always in this order: a colour each, and an icon where the quiz asks for them. */
export const TILES = [
  { name: "pink", symbol: "flame" },
  { name: "orange", symbol: "fish" },
  { name: "mint", symbol: "star" },
  { name: "purple", symbol: "leaf" },
] as const satisfies { name: string; symbol: ShapeName }[];

/** Whether the open quiz wants an icon on each option. No quiz does by itself. */
export const icons = store(false);
/** The icon of the option with this number, if there is to be one: every option on every screen takes it from here. */
export const OptionIcon = ({ n }: { n: number }) => (useStore(icons) ? <Shape name={TILES[n]!.symbol} /> : null);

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

/** A quiz's cover: two flat shapes in a colour that stays the same everywhere. What it holds is the quiz's name, in large letters. */
export function Cover({ seed, children }: { seed: string; children?: ComponentChildren }) {
  const roll = dice(seed);
  return <span class={`face c${Math.floor(roll() * 6)} p${Math.floor(roll() * 4)}`} aria-hidden={children ? undefined : "true"}>{children}</span>;
}
/** What a ready quiz is about, drawn. It says nothing that the quiz's name beside it doesn't. */
export const Picture = ({ src }: { src: string }) => <img class="picture" src={src} alt="" width="768" height="512" loading="lazy" decoding="async" />;
/** A quiz's picture, or else its cover without a name: small, beside its name. */
export function Window({ seed }: { seed: string; wide?: boolean }) {
  const src = pictureOf(seed);
  return <span class="window">{src ? <Picture src={src} /> : <Cover seed={seed} />}</span>;
}

export const Logo = () => <span class="logo"><img src="/logo.svg" alt="" width="40" height="40" /><span>{t.appName}</span></span>;
