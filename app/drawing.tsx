/** @jsxImportSource react */
/** Drawings: an icon, a sign, a QR code; and a map, whose parts have looks of their own in the style sheets, move, and are pressed. */
import { type ReactElement, type ReactNode, memo, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, { Easing, useAnimatedProps, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, G, Path, Rect, Text } from "react-native-svg";
import { Where, attrsOf, boxOf, curve, happened, heard, spacedIn, tagOf, useNode } from "./elements";
import { flat } from "./flat";
import { aboutFoot } from "./foot";
import { type Handle, Matrix } from "./handle";
import { type Look, type Node, type Paint, type Way, nodeOf } from "./look";
import { holds, middleOf } from "./outline";

type Props = Record<string, any>;
const LINES: Record<string, any> = { path: Path, rect: Rect, circle: Circle, g: G, text: Text };
const camel = (props: Props) => Object.fromEntries(Object.entries(props).filter(([name]) => !/^(class|shape-rendering|aria-|data-|role|tag|children|style|tabIndex|on[A-Z])/.test(name)).map(([name, value]) => [name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), value]));
/** What an icon is made of: no style sheet says anything about it. `colour`: what "currentColor" is there, where the drawing around it does not say. */
const lines = (all: ReactNode, colour?: string): ReactNode => flat(all).map((one, i) => { const its = tagOf(one), Line = its && LINES[its]; if (!Line) return null; const { props } = one as ReactElement<Props>; return <Line key={i} {...camel(props)} {...(colour && props.fill === "currentColor" && { fill: colour })}>{props.children ? lines(props.children, colour) : null}</Line>; });

export function Drawing({ tag: _, children, ref, ...props }: Props) {
  const up = useContext(Where), { node, me } = useNode("svg", props), { look } = node, { viewBox } = props, { width: across, height: down, ...box } = look.box;
  const [left = 0, top = 0, wide = 1, high = 1] = String(viewBox ?? "0 0 1 1").split(/[\s,]+/).map(Number), ratio = Number(box.aspectRatio) || wide / high;
  // From the drawing's own units to the screen's points: as large as there is room for, in the middle of it.
  me.does.matrix = () => { const its = me.getBoundingClientRect(), by = Math.min(its.width / wide, its.height / high); return new Matrix(by, its.x + (its.width - wide * by) / 2 - left * by, its.y + (its.height - high * by) / 2 - top * by); };
  useImperativeHandle(ref, () => me, []);
  const width = across ?? (typeof down === "number" ? down * ratio : props.width), height = down ?? (typeof across === "number" ? across / ratio : props.height);
  if (look.hidden) return null;
  const parts = flat(children) as ReactElement<Props>[], fill = look.paint?.fill ?? (props.fill === "currentColor" ? (look.text.color as string) : props.fill);
  if (parts.some((one) => one.props.class)) {
    // Where its height is not known it has its own, and not a part of what is left.
    const own = down === undefined && !node.up?.look.firm ? { flexGrow: 0, flexBasis: "auto", aspectRatio: ratio } : {};
    return <Painted parts={parts} node={node} viewBox={viewBox} style={{ ...boxOf(look), ...own, ...(look.box.position === "static" && { position: "relative" }) }} native={(one) => (me.native = one)} me={me} {...props} />;
  }
  // Inside its own edges, as a browser draws it.
  const edge = (a: string, b: string) => (Number(look.box[a]) || 0) + (Number(look.box[b]) || 0), [x, y] = [edge("paddingLeft", "paddingRight"), edge("paddingTop", "paddingBottom")];
  if (x || y) return <View style={{ ...boxOf(look), alignItems: "center", justifyContent: "center" }} aria-hidden={props["aria-hidden"] ? true : undefined}><Svg viewBox={viewBox} width={Number(width ?? 24) - x} height={Number(height ?? 24) - y} color={look.text.color as string} fill={fill}>{lines(children)}</Svg></View>;
  return spacedIn(up, look, <Svg viewBox={viewBox} width={width ?? 24} height={height ?? 24} color={look.text.color as string} fill={fill} style={box as object} aria-hidden={props["aria-hidden"] ? true : undefined} aria-label={props["aria-label"]}>{lines(children)}</Svg>);
}

/** One part of a drawing with the look that the style sheets give it. */
interface Piece { key: string; tag: string; props: Props; node: Node; /** Of a group that only has a place: the one in it, which the style sheets dress and move about that place. */ inner?: { node: Node; children: ReactNode }; /** What it is cut off by. */ clip?: string[] }
/** Parts that are drawn together; where they move, all in the same way: then the phone moves the layer, and draws nothing anew. */
interface Layer { sign: string; what: ReactNode[]; moves?: Props; foot?: { x: number; y: number; by: number; way: Way; rests: number }; grows?: Piece }

const shown = ({ key, tag, props, node }: Piece, paint: Paint = {}, opacity = Number(node.look.box.opacity ?? 1)): ReactNode => {
  const Line = LINES[tag];
  const { fontFamily, fontWeight } = node.look.text, words = Line === Text; // on a map: what a region is worth, in the letters that the style sheets ask for
  return Line && <Line key={key} {...camel(props)} {...node.look.paint} {...paint} {...(words && { fontFamily, fontWeight })} opacity={opacity}>{words ? String(props.children) : props.children ? lines(props.children) : null}</Line>;
};
const signOf = ({ key, props, node }: Piece, more: unknown = "") => `${key} ${JSON.stringify(node.look.paint)} ${node.look.box.opacity ?? ""} ${props.transform ?? ""} ${props.d?.length ?? `${props.x} ${props.children}`} ${JSON.stringify(more)}`;
/** How much a movement has of something at a moment of it, between what it has at some: in even steps. */
const between = (all: [at: number, is: number][], at: number) => { const after = all.findIndex(([one]) => one >= at), [b, y] = all[after < 0 ? all.length - 1 : after]!, [a, x] = all[Math.max(0, after - 1)]!; return b === a ? y : x + ((y - x) * (at - a)) / (b - a); };
const STEPS = [0, 0.25, 0.5, 0.75, 1];
/** `rests`: what it has before and after. */
const moving = ({ ms, wait, ease, times, turns, fill }: Way, rests: number, has: (at: number) => number): Props => ({ opacity: rests, animationName: Object.fromEntries(STEPS.map((at) => [`${at * 100}%`, { opacity: has(at) }])), animationDuration: ms, animationDelay: wait, animationTimingFunction: curve(ease), animationIterationCount: times, animationDirection: turns ? "alternate" : "normal", animationFillMode: fill });

/** Puts the parts into layers, from below to above. A colour or a line that moves is another layer over the part, which comes and goes. */
function layersOf(all: Piece[]): Layer[] {
  const out: Layer[] = [], over = new Map<string, Layer>();
  const add = (piece: Piece, into: Layer, paint?: Paint) => { into.what.push(shown(piece, paint, into.moves ? 1 : undefined)); into.sign += signOf(piece, paint); };
  const still = () => { const last = out.at(-1); if (last && !last.moves) return last; out.push({ sign: "", what: [] }); return out.at(-1)!; };
  const lay = () => { out.push(...over.values()); over.clear(); };
  const place = ({ key, props }: Piece, { node: { look, classes }, children }: NonNullable<Piece["inner"]>) => {
    const [x = 0, y = 0, by = 1] = String(props.transform).match(/-?[\d.]+/g)?.map(Number) ?? [], [way] = (look.box.ways as Way[] | undefined) ?? [], rests = Number(look.box.opacity ?? 1), colour = look.text.color as string;
    const what = <G key={key} transform={props.transform}>{lines(children, colour)}</G>;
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
/** As the browser does it ("xMidYMid meet"): where a point of the drawing is in a place of this size, and how large the drawing is there. */
const placed = (viewBox: string, [across, down]: readonly [number, number]) => { const [left = 0, top = 0, wide = 1, high = 1] = viewBox.split(/[\s,]+/).map(Number), by = Math.min(across / wide, down / high); return { by, at: (x: number, y: number): [number, number, number] => [(across - wide * by) / 2 + (x - left) * by, (down - high * by) / 2 + (y - top) * by, 0] }; };
const OVER = { position: "absolute", inset: 0 } as const;
/** A tower that rises or falls: the phone turns its layer about its foot, and draws nothing anew. */
function Footed({ viewBox, what, foot }: { viewBox: string; what: ReactNode[]; foot: NonNullable<Layer["foot"]> }) {
  const [size, setSize] = useState<readonly [number, number] | null>(null);
  const style = useMemo(() => { if (!size) return null; const { by, at } = placed(viewBox, size); return { ...boxOf({ box: { opacity: foot.rests, ways: [aboutFoot(foot.way, by * foot.by, foot.rests)] } } as unknown as Look), transformOrigin: at(foot.x, foot.y) }; }, [size, viewBox]);
  return <Animated.View pointerEvents="none" onLayout={({ nativeEvent: { layout } }) => size === null && setSize([layout.width, layout.height])} style={[OVER, style]}>{style && <Svg viewBox={viewBox} width="100%" height="100%">{what}</Svg>}</Animated.View>;
}
const Round = Animated.createAnimatedComponent(Circle);
/** A circle that grows within an outline: the colour that runs over what was won. */
function Growing({ viewBox, piece: { key, props, node, clip } }: { viewBox: string; piece: Piece }) {
  const { ms, wait, ease, paint } = (node.look.box.ways as Way[])[0]!, from = paint!.find(([, has]) => has.r !== undefined)![1].r!, to = Number(props.r), rests = Number(node.look.box.opacity ?? 1);
  const seen = [...paint!.flatMap(([at, has]) => (has.opacity === undefined ? [] : [[at, has.opacity]])), [1, rests]] as [number, number][], even = useSharedValue(0), eased = useSharedValue(0);
  useEffect(() => {
    const [a = 0.25, b = 0.1, c = 0.25, d = 1] = ease.match(/-?(?:\d+\.?\d*|\.\d+)/g)?.map(Number) ?? [];
    even.value = withDelay(wait, withTiming(1, { duration: ms, easing: Easing.linear }));
    eased.value = withDelay(wait, withTiming(1, { duration: ms, easing: Easing.bezier(a, b, c, d) }));
  }, []);
  const grown = useAnimatedProps(() => {
    let after = seen.findIndex(([at]) => at >= even.value);
    if (after < 0) after = seen.length - 1;
    const [b, y] = seen[after]!, [a, x] = seen[Math.max(0, after - 1)]!;
    return { r: from + (to - from) * eased.value, opacity: b === a ? y : x + ((y - x) * (even.value - a)) / (b - a) };
  });
  const { "clip-path": _, r: __, ...its } = props, id = `clip${key.replace(/\W/g, "")}`;
  return <View pointerEvents="none" style={OVER}><Svg viewBox={viewBox} width="100%" height="100%">{clip && <Defs><ClipPath id={id}>{clip.map((d, i) => <Path key={i} d={d} />)}</ClipPath></Defs>}<Round {...camel(its)} {...(node.look.paint as Props)} {...(clip && { clipPath: `url(#${id})` })} animatedProps={grown} /></Svg></View>;
}
const Laid = memo(({ viewBox, layer: { what, moves, foot, grows } }: { viewBox: string; layer: Layer }) => {
  if (foot) return <Footed viewBox={viewBox} what={what} foot={foot} />;
  if (grows) return <Growing viewBox={viewBox} piece={grows} />;
  const its = <Svg viewBox={viewBox} width="100%" height="100%">{what}</Svg>;
  return moves ? <Animated.View pointerEvents="none" style={[{ position: "absolute", inset: 0 }, moves]}>{its}</Animated.View> : <View pointerEvents="none" style={{ position: "absolute", inset: 0 }}>{its}</View>;
}, (a, b) => a.viewBox === b.viewBox && a.layer.sign === b.layer.sign);

/** A drawing whose parts the style sheets dress. */
function Painted({ parts, node, viewBox, style, native, me, ...props }: { parts: ReactElement<Props>[]; node: Node; viewBox: string; style: Props; native: (one: any) => void; me: Handle } & Props) {
  const clips = new Map(parts.filter((one) => tagOf(one) === "clipPath").map(({ props }) => [props.id as string, (flat(props.children) as ReactElement<Props>[]).map((one) => one.props.d as string)]));
  const all = parts.filter((one) => LINES[tagOf(one)!]).map((one, i): Piece => { const tag = tagOf(one)!, { props } = one; const its = nodeOf(node, node.world, tag, props.class, attrsOf(tag, props, undefined, "", node.world), props.style), [child] = tag === "g" ? (flat(props.children) as ReactElement<Props>[]) : [];
    return { key: String(one.key ?? i), tag, props, node: its, ...(child && tagOf(child) === "g" && child.props.class && { inner: { node: nodeOf(its, node.world, "g", child.props.class), children: child.props.children } }), ...(props["clip-path"] && { clip: clips.get(/#(.+)\)/.exec(props["clip-path"])![1]!) }) };
  });
  const found = all.filter(({ node: { look } }) => !look.hidden), fading = useFading(found), listens = useListener();
  const matrix = (): Matrix => me.does.matrix();
  const press = (me.does.press = (pageX: number, pageY: number) => {
    const { x, y } = matrix().inverse().of(pageX, pageY), on = found.findLast(({ props, node }) => props.d && !props.transform && node.look.box.pointerEvents !== "none" && holds(props.d, x, y));
    props.onClick?.({ ...happened({ getAttribute: (name: string) => on?.props[name] ?? null }), clientX: pageX, clientY: pageY });
  });
  const keys = listens ? found.filter(({ props }) => props.role === "button") : [];
  return (
    <Pressable ref={native} accessible={!keys.length} {...heard("svg", props)} disabled={!props.onClick} onPress={({ nativeEvent }) => press(nativeEvent.pageX, nativeEvent.pageY)} style={style}>
      {layersOf(found).map((layer, i) => <Laid key={layer.moves || layer.foot || layer.grows ? layer.sign : `still ${i}`} viewBox={viewBox} layer={layer} />)}
      {fading.map(({ n, ms, was }) => <Laid key={n} viewBox={viewBox} layer={{ sign: String(n), what: was.map(([piece, paint]) => shown(piece, paint)), moves: { opacity: 0, animationName: { from: { opacity: 1 }, to: { opacity: 0 } }, animationDuration: ms } }} />)}
      {keys.map(({ key, props }) => { const { x, y } = matrix().of(...middleOf(props.d)), its = matrix().of(0, 0), { x: left, y: top } = { x: x - its.x, y: y - its.y }; return <Pressable key={key} {...heard("path", props)} onPress={() => props.onKeyDown?.({ ...happened(null), key: "Enter" })} style={{ position: "absolute", left: left - 22, top: top - 22, width: 44, height: 44 }} />; })}
    </Pressable>
  );
}

/** What had another colour until now lies over the new one, and goes: "transition: fill". */
function useFading(all: Piece[]) {
  const before = useRef(new Map<string, Paint>()), count = useRef(0), [fading, set] = useState<{ n: number; ms: number; was: [Piece, Paint][] }[]>([]);
  const colours = all.map(({ node }) => node.look.paint?.fill).join();
  useEffect(() => {
    const was: [Piece, Paint][] = [], ms = all.flatMap(({ node }) => (node.look.box.goes as { name: string; ms: number }[] | undefined)?.filter(({ name }) => name === "fill") ?? [])[0]?.ms ?? 0;
    for (const piece of all) { const paint = piece.node.look.paint, old = before.current.get(piece.key); if (old && paint && old.fill !== paint.fill) was.push([piece, old]); if (paint) before.current.set(piece.key, paint); }
    if (!was.length || !ms) return;
    const n = ++count.current;
    set((now) => [...now, { n, ms, was }]);
    setTimeout(() => set((now) => now.filter((one) => one.n !== n)), ms);
  }, [colours]);
  return fading;
}
/** Whether somebody hears the screen: the parts that can be pressed are then told one by one. */
function useListener() {
  const [is, set] = useState(false);
  useEffect(() => { void AccessibilityInfo.isScreenReaderEnabled().then(set, () => {}); const on = AccessibilityInfo.addEventListener("screenReaderChanged", set); return () => on.remove(); }, []);
  return is;
}
