/** What is drawn together in a map, and what moves by itself. Here nothing is drawn: app/drawing.tsx does that. */
import type { Node, Paint, Way } from "./look";

type Props = Record<string, any>;
/** One part of a drawing with the look that the style sheets give it. */
export interface Piece { key: string; tag: string; props: Props; node: Node; /** Of a group that only has a place: the one in it, which the style sheets dress and move about that place. */ inner?: { node: Node; children: unknown }; /** What it is cut off by. */ clip?: string[] }
/** Parts that are drawn together; where they move, all in the same way: then the phone moves the layer, and draws nothing anew. */
export interface Layer<One = unknown> { sign: string; what: One[]; moves?: Props; foot?: { x: number; y: number; by: number; way: Way; rests: number }; grows?: Piece }

const signOf = ({ key, props, node }: Piece, more: unknown = "") => `${key} ${JSON.stringify(node.look.paint)} ${node.look.box.opacity ?? ""} ${props.transform ?? ""} ${props.d?.length ?? `${props.x} ${props.children}`} ${JSON.stringify(more)}`;
/** How much a movement has of something at a moment of it, between what it has at some: in even steps. */
const between = (all: [at: number, is: number][], at: number) => { const after = all.findIndex(([one]) => one >= at), [b, y] = all[after < 0 ? all.length - 1 : after]!, [a, x] = all[Math.max(0, after - 1)]!; return b === a ? y : x + ((y - x) * (at - a)) / (b - a); };
export const STEPS = [0, 0.25, 0.5, 0.75, 1];

/** How each thing is drawn: a part, the one in a group that has its place, and what the phone is told of a movement (`rests`: what it has before and after). */
interface Draws<One> { shown(piece: Piece, paint?: Paint, opacity?: number): One; standing(key: string, transform: string, children: unknown, colour: string): One; moving(way: Way, rests: number, has: (at: number) => number): Props }
/** Puts the parts into layers, from below to above. A colour or a line that moves is another layer over the part, which comes and goes. */
export function layersOf<One>(all: Piece[], { shown, standing, moving }: Draws<One>): Layer<One>[] {
  const out: Layer<One>[] = [], over = new Map<string, Layer<One>>();
  const add = (piece: Piece, into: Layer<One>, paint?: Paint) => { into.what.push(shown(piece, paint, into.moves ? 1 : undefined)); into.sign += signOf(piece, paint); };
  /** The layer that stands still, on top of all so far: never one that moves, as what stands would go along with it. */
  const still = () => { const last = out.at(-1); if (last && !last.moves && !last.foot && !last.grows) return last; out.push({ sign: "", what: [] }); return out.at(-1)!; };
  const lay = () => { out.push(...over.values()); over.clear(); };
  const place = ({ key, props }: Piece, { node: { look, classes }, children }: NonNullable<Piece["inner"]>) => {
    const [x = 0, y = 0, by = 1] = String(props.transform).match(/-?[\d.]+/g)?.map(Number) ?? [], [way] = (look.box.ways as Way[] | undefined) ?? [], rests = Number(look.box.opacity ?? 1), colour = look.text.color as string;
    const what = standing(key, props.transform, children, colour);
    if (way) out.push({ sign: key, what: [what], foot: { x, y, by, way, rests } });
    else if (rests) { const last = still(); last.what.push(what); last.sign += `${key} ${classes.join(".")} ${colour} ${props.transform} `; }
  };
  all.forEach((piece, i) => {
    const { look, classes } = piece.node, way = (look.box.ways as Way[] | undefined)?.find((one) => one.paint), own = Number(look.box.opacity ?? 1);
    if (i && classes[0] !== all[i - 1]!.node.classes[0]) lay();
    if (piece.inner) return lay(), place(piece, piece.inner);
    if (way?.paint!.some(([, { r }]) => r !== undefined)) return lay(), void out.push({ sign: piece.key, what: [], grows: piece });
    if (!way) return add(piece, still());
    const frames = way.paint!, ends = <T,>(has: (one: Paint) => T | undefined, usual: T): [number, T][] => STEPS.map((at) => [at, has(frames.find(([one]) => one === at)?.[1] ?? {})] as const).filter(([at, is]) => is !== undefined || at === 0 || at === 1).map(([at, is]) => [at, is ?? usual]);
    const opacity = ends((one) => one.opacity, own), comes = opacity.some(([, is]) => is !== own), named = classes.join(".");
    const layer = (name: string, rests: number, has: (at: number) => number) => over.get(name) ?? over.set(name, { sign: name, what: [], moves: moving(way, rests, has) }).get(name)!;
    if (comes) add(piece, layer(`${named} itself`, own, (at) => between(opacity, at)));
    else add(piece, still());
    for (const [at, { opacity: _, ...paint }] of frames) if (Object.keys(paint).length) {
      const near = ends((one) => (one === frames.find(([when]) => when === at)![1] ? 1 : undefined), 0);
      add(piece, layer(`${named} ${at}`, 0, (when) => between(near, when) * between(opacity, when)), paint);
    }
  });
  lay();
  return out;
}
