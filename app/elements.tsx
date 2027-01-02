/** @jsxImportSource react */
/** Each element of the website's screens as a part of the phone itself: a box, words, a key to press, a picture. What it looks like is in app/look.ts. */
import { Fragment, cloneElement, type ReactElement, type ReactNode, createContext, isValidElement, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { Image, Keyboard, type LayoutChangeEvent, Platform, Pressable, ScrollView, Text, TextInput, type TextInputInstance, View } from "react-native";
import Animated, { cubicBezier, steps } from "react-native-reanimated";
import Svg, { Path, Polygon } from "react-native-svg";
import { lang } from "../src/client/words";
import { leaves, windows } from "./browser";
import { Drawing } from "./drawing";
import { flat, isWord, nothingIn } from "./flat";
import { htmlOf } from "./html";
import { Handle, type Made, type Moving, page } from "./handle";
import { evenly } from "./measure";
import { type Look, type Node, type Play, type Way, type World, inRowOf, meets, nodeOf, playOf } from "./look";
import { Moves, steadyOf } from "./moves";
import { localPicture } from "./pictures";
import { Rays } from "./rays";
import { Sky } from "./sky";

type Props = Record<string, any>;
export interface Around { node: Node | null; inWords: boolean; in: Handle | null }
/** What an element is in. */
export const Where = createContext<Around>({ node: null, inWords: false, in: null });
export const Worlds = createContext<World>(null!);

/** What lies over the page, wherever it was written: a window, a line at the top. */
interface Shade { colour: string; act?: () => void }
export const Over = createContext<{ put(key: string, what: ReactNode): void; shade(one: Shade | null): void }>({ put: () => {}, shade: () => {} });
const Shaded = createContext<Shade | null>(null);
export function OverHost({ children }: { children: ReactNode }) {
  const [all, setAll] = useState<[string, ReactNode][]>([]), [shaded, shade] = useState<Shade | null>(null);
  const host = useMemo(() => ({ shade, put: (key: string, what: ReactNode) => setAll((was) => { const at = was.findIndex(([one]) => one === key); return what === null ? was.filter(([one]) => one !== key) : at < 0 ? [...was, [key, what]] : was.with(at, [key, what]); }) }), []);
  return <Over.Provider value={host}>{children}<Shaded.Provider value={shaded}>{all.map(([key, what]) => <Fragment key={key}>{what}</Fragment>)}</Shaded.Provider></Over.Provider>;
}
/** Draws `what` over the page instead of here. */
export function useOver(what: ReactNode) {
  const { put } = useContext(Over), key = useId();
  useLayoutEffect(() => put(key, what));
  useLayoutEffect(() => () => put(key, null), []);
}

const curves = new Map<string, any>();
/** A curve as CSS writes it, as Reanimated takes it. */
export function curve(ease: string): any {
  let is = curves.get(ease);
  if (is === undefined) {
    const n = ease.match(/-?(?:\d+\.?\d*|\.\d+)/g)?.map(Number) ?? [];
    curves.set(ease, (is = ease.startsWith("cubic") ? cubicBezier(n[0]!, n[1]!, n[2]!, n[3]!) : ease.startsWith("steps") ? steps(n[0]!) : ease));
  }
  return is;
}
const dressed = new WeakMap<object, Props>();
/** The style of a box for the phone, with its movements as Reanimated takes them. */
export function boxOf({ box }: Look): Props {
  let is = dressed.get(box);
  if (!is) {
    const { ways, goes, gridAlign: _, ...style } = box as Props & { ways?: Way[]; goes?: { name: string; ms: number; ease: string }[] };
    if (ringOf(box)) for (const name of ["outlineWidth", "outlineStyle", "outlineColor", "outlineOffset", ...(box.outlineWidth ? [] : ["boxShadow"])]) delete style[name]; // Frame draws it
    is = {
      ...style,
      ...(ways && { animationName: ways.map((w) => w.frames), animationDuration: ways.map((w) => w.ms), animationDelay: ways.map((w) => w.wait), animationTimingFunction: ways.map((w) => curve(w.ease)), animationIterationCount: ways.map((w) => w.times), animationDirection: ways.map((w) => (w.turns ? "alternate" : "normal")), animationFillMode: ways.map((w) => w.fill) }),
      ...(goes && { transitionProperty: goes.map((g) => g.name), transitionDuration: goes.map((g) => g.ms), transitionTimingFunction: goes.map((g) => curve(g.ease)) }),
    };
    dressed.set(box, is);
  }
  return is;
}
/** A movement that code began (app/handle.ts), as the phone's own. */
function playing(moving: Moving, node: Pick<Node, "env" | "world" | "up">): Props {
  const { frames, ms, wait, ease, fill, paused } = (moving.drawn ??= playOf(moving, node)) as Play;
  return { animationName: frames, animationDuration: ms, animationDelay: wait, animationTimingFunction: curve(ease), animationFillMode: fill, animationIterationCount: 1, animationDirection: "normal", animationPlayState: paused ? "paused" : "running" };
}
/** Where a line of words lies is said to the words themselves, when nothing is drawn around them. */
const DRAWN = ["backgroundColor", "boxShadow", "borderWidth", "borderTopWidth", "borderBottomWidth", "outlineWidth", "ways", "goes", "height", "minHeight", "experimental_backgroundImage", "transform", "opacity", "overflow", "aspectRatio"];
const isDrawn = ({ box, before, after }: Look) => Boolean(before || after) || box.position !== "static" || DRAWN.some((name) => box[name] !== undefined && box[name] !== 0);

const INLINE = new Set(["b", "strong", "em", "i", "span", "small", "a", "code", "sup", "br", "output", "cite", "label", "time"]);
/** The tag of an element of ours: app/jsx-runtime.ts gives each its own. */
export const tagOf = (one: ReactNode): string | null => (isValidElement<Props>(one) ? one.props.tag ?? null : null);
const goesWithWords = (one: ReactNode, node: Node) => isWord(one) || (isValidElement<Props>(one) && (tagOf(one) === null || (INLINE.has(tagOf(one)!) && !ownLines(one, node)) || isLink(one)));
/** A button that is only words, among others: "The other players see your name. Change". */
const isLink = ({ props }: ReactElement<Props>) => props.tag === "button" && props.class === "link";
/** An element of words that the style sheets give lines of its own. */
function ownLines({ props }: ReactElement<Props>, node: Node): boolean {
  const { world } = node, named: string = props.class ?? props.className ?? "";
  return (world.apart.has(props.tag) || named.split(" ").some((name) => world.apart.has(`.${name}`))) && Boolean(nodeOf(node, world, props.tag, named, attrsOf(props.tag, props, undefined, "", world), props.style).look.apart);
}

/** The same element, known by where it was written. */
const keyedAs = (one: ReactNode, i: number) => (isValidElement(one) ? <Fragment key={one.key ?? i}>{one}</Fragment> : one);
const keyed = (all: ReactNode[]) => all.map(keyedAs);

/** What an iPhone's lines were broken into, by what they look like: it has no word for lines that are about as long, as Android and browsers do. */
const evened = new WeakMap<Look, Map<string, string>>();
/** Words in lines that break as in a browser: after the last word that has room, or so that all of them are about as long. An iPhone says first how wide each line is, and then they are broken anew, in as many lines: so nothing around them moves. */
function Letters({ look, where, children, ...props }: Props) {
  const [, again] = useReducer((n: number) => n + 1, 0), all = children as ReactNode[], words = Platform.OS === "ios" && look.even && !look.lines && all.length === 1 && typeof all[0] === "string" ? all[0] : null;
  // It may look another way without being another: as a window opens or closes, what a page has in it changes. Then its lines stay as they are.
  const { screen } = useContext(Worlds), last = useRef<[as: string, even: string]>(null), as = `${screen.width} ${look.text.fontSize} ${words}`;
  let known = evened.get(look);
  if (words !== null && !known) evened.set(look, (known = new Map(last.current?.[0] === as ? [[words, last.current[1]]] : [])));
  const now = words === null ? undefined : known!.get(words);
  useLayoutEffect(() => { if (now !== undefined) last.current = [as, now]; });
  return (
    <Text {...props} numberOfLines={look.lines} textBreakStrategy={look.even ? "balanced" : "simple"} lineBreakStrategyIOS={look.even ? "push-out" : "none"}
      onTextLayout={words === null || now !== undefined ? undefined : ({ nativeEvent: { lines } }) => { const even = evenly(lines) ?? words; known!.set(words, even); if (even !== words) again(); }}>
      {/* A line that begins with a sign and not with a letter would stand at the left on an iPhone, wherever its words are told to. */}
      {Platform.OS === "ios" && !isWord(all[0]) && "\u200b"}<Where.Provider value={where}>{now ?? keyed(all)}</Where.Provider>
    </Text>
  );
}
/** A line around a box, or just inside of it. An iPhone would draw it over what is in the box, and so over the sign at a corner of an answer: there it is a part of its own. */
function ringOf(box: Props): { wide: number; colour: string; far: number } | null {
  if (Platform.OS !== "ios") return null;
  if (box.outlineWidth) return { wide: box.outlineWidth, colour: box.outlineColor, far: (Number(box.outlineOffset) || 0) + Number(box.outlineWidth) };
  const [, wide, colour] = /^inset 0px 0px 0px ([\d.]+)px (#\w+)$/.exec(box.boxShadow ?? "") ?? [];
  return wide ? { wide: Number(wide), colour: colour!, far: 0 } : null;
}
function Frame({ box, ring: { wide, colour, far } }: { box: Props; ring: NonNullable<ReturnType<typeof ringOf>> }) {
  const edges: Props = {};
  for (const corner of ["TopLeft", "TopRight", "BottomRight", "BottomLeft"]) { const its = box[`border${corner}Radius`]; edges[`border${corner}Radius`] = typeof its === "number" && its ? its + far : its; }
  return <View pointerEvents="none" style={{ position: "absolute", top: -far, right: -far, bottom: -far, left: -far, borderWidth: wide, borderColor: colour, ...edges }} />;
}
const roomy = [new WeakMap<Look, Props>(), new WeakMap<Look, Props>()] as const;
/** The letters of a line, and with `box` what is around them. Android cuts letters off at the edge of their lines, the foot of a "g" where lines are as low as the letters: so these have some room more, which nothing around them is moved by. */
function lettersOf(look: Look, box = false): Props {
  const kept = roomy[box ? 1 : 0], known = kept.get(look);
  if (known) return known;
  const { text } = look, its = box ? boxOf(look) : {}, more = Platform.OS === "android" ? Math.max(0, Math.ceil((text.fontSize * 1.35 - text.lineHeight) / 2)) : 0, style: Props = { ...text, ...its };
  if (more && style.height === undefined) for (const edge of ["Top", "Bottom"]) { const at = (name: string) => Number(style[`${name}${edge}`]) || 0; if (style[`margin${edge}`] === "auto") continue; (style[`padding${edge}`] = at("padding") + more), (style[`margin${edge}`] = at("margin") - more); }
  kept.set(look, style);
  return style;
}
/** Words, and what stands among them, in one line that breaks where it must. */
const Line = ({ node, me, children }: { node: Node; me: Handle; children: ReactNode[] }) => {
  const where = useMemo(() => ({ node, inWords: true, in: me }), [node]);
  return <Letters look={node.look} where={where} style={lettersOf(node.look)}>{children}</Letters>;
};
const isBlank = (all: ReactNode[]) => all.every((one) => typeof one === "string" && !one.trim());

/** A child that is no element itself, but something that draws one: what stands beside it is for that one, which says in turn what it is. */
interface Slot { me: Handle; beside: Props; named?: string; order?: number; asks: boolean; /** The same, in each row of a grid. */ rows?: Slot[]; tell(named: string | undefined, order?: number, asks?: boolean): void }
const Slots = createContext<Slot | null>(null);
/** Tells each child what stands beside it, where the style sheets ask: "li + li", ":first-child". */
function besides(all: ReactNode[], { world, tag, classes, look: { numbered } }: Node, me: Handle) {
  const { beside, lined } = world, each = numbered || lined.has(tag) || classes.some((name) => lined.has(`.${name}`));
  const kids = all.map((one, i) => {
    if (!isValidElement<Props>(one)) return null;
    const its = tagOf(one), named: string[] = its ? [its, ...(one.props.class ?? one.props.className ?? "").split(" ").filter(Boolean)] : [], key = one.key ?? i, slot: Slot | undefined = its ? undefined : me.slots.get(key);
    return { one, i, key, slot, its, name: its ? named.join(".") : slot?.named, asks: each || named.some((name, n) => beside.has(n ? `.${name}` : name)) };
  }).filter((kid) => kid !== null), asks = kids.some((kid) => kid.asks), there = kids.filter(({ name }) => name);
  for (const { one, i, key, slot, its, name, asks: wants } of kids) {
    const n = there.findIndex((kid) => kid.i >= i), at = n < 0 ? there.length : n, before = there[at - 1]?.name;
    const around: Props = { ...(at === 0 && { ":first-child": "" }), ...(at >= there.length - (name ? 1 : 0) && { ":last-child": "" }), [`:nth-child(${at + 1})`]: "", ...(before && { ":after": before }) };
    if (its) { if (wants) all[i] = cloneElement(one, { beside: around }); continue; }
    const is: Slot = slot && slot.asks === asks && JSON.stringify(slot.beside) === JSON.stringify(around) ? slot : { me, beside: around, named: slot?.named, order: slot?.order, asks, tell(named, order, itself) {
      const was: Slot = me.slots.get(key), news = was.named !== named && (was.asks || itself), moved = (was.order ?? 0) !== (order ?? 0);
      (was.named = named), (was.order = order);
      if (news || moved) me.draw();
    } };
    me.slots.set(key, is);
    all[i] = <Slots.Provider key={key} value={is}>{one}</Slots.Provider>;
  }
}
/** Where one of a box's children stands among the others, if the style sheets say so. */
function placeOf(one: ReactNode, node: Node): { order: number; whole: boolean; over: boolean } | null {
  const tag = tagOf(one), { world } = node;
  if (!tag) { const order = isValidElement<Props>(one) && one.type === Slots.Provider ? (one.props.value as Slot).order : undefined; return order === undefined ? null : { order, whole: false, over: false }; }
  const props = (one as ReactElement<Props>).props, named: string = props.class ?? props.className ?? "";
  if (!world.placed.has(tag) && !named.split(" ").some((name) => world.placed.has(`.${name}`))) return null;
  const { order = 0, whole = false, hidden, box } = nodeOf(node, world, tag, named, attrsOf(tag, props, undefined, "", world), props.style).look;
  const over = hidden === true || box.position === "absolute"; // it has no cell of its own
  return { order, whole: whole || over, over };
}
/** One of a grid's children in its row: an element is told which it is, and looks it up itself (app/look.ts). So does what a component draws. */
function inRow(one: ReactNode, row: number, rows: NonNullable<Look["rows"]>): ReactNode {
  if (!rows[row]) return one;
  const its = { ":row": String(row) };
  if (tagOf(one)) return cloneElement(one as ReactElement<Props>, { beside: { ...(one as ReactElement<Props>).props.beside, ...its } });
  if (!isValidElement<Props>(one) || one.type !== Slots.Provider) return <View key={(one as ReactElement | null)?.key ?? undefined} style={{ position: "static", ...inRowOf(rows[row]) }}>{one}</View>;
  const slot: Slot = one.props.value;
  return cloneElement(one, { value: ((slot.rows ??= [])[row] ??= { ...slot, beside: { ...slot.beside, ...its } }) });
}
const rooms = new WeakMap<Node, Around>();
const roomIn = (node: Node, me: Handle): Around => { const known = rooms.get(node); if (known?.in === me) return known; const now = { node, inWords: false, in: me }; rooms.set(node, now); return now; };
/** What is in an element without a box of its own ("display: contents") stands among the children of the one around it, also in their order. */
const opened = (all: ReactNode[], node: Node, me: Handle): ReactNode[] => all.flatMap((one, i): ReactNode[] => {
  const tag = tagOf(one), { class: named, children, ref, ...props } = tag ? (one as ReactElement<Props>).props : ({} as Props);
  if (!tag || !named || ref) return [one];
  const its = nodeOf(node, node.world, tag, named, attrsOf(tag, props, undefined, "", node.world), props.style);
  return its.look.mode !== "contents" || its.look.hidden ? [one] : flat(children).map((kid, n) => (isWord(kid) ? kid : <Where.Provider key={`${(one as ReactElement).key ?? i}/${(kid as ReactElement).key ?? n}`} value={roomIn(its, me)}>{kid}</Where.Provider>));
});
/** What is in a box, each at its place: words that lie bare in it get a line of their own. */
function inside(node: Node, me: Handle, children: ReactNode): ReactNode {
  const { look } = node, lays = look.mode === "flex" || look.mode === "grid", all = lays ? opened(flat(children), node, me) : flat(children), out: ReactNode[] = [];
  if (lays) for (const one of all) { if (!isWord(one)) out.push(one); else if (String(one).trim()) out.push(<Line key={`w${out.length}`} node={node} me={me}>{[one]}</Line>); }
  else for (let i = 0; i < all.length; ) {
    let to = i;
    while (to < all.length && goesWithWords(all[to], node)) to++;
    const run = all.slice(i, to);
    if (run.some(isWord) && !isBlank(run.filter(isWord))) (out.push(<Line key={`w${i}`} node={node} me={me}>{run}</Line>), (i = to));
    else if (to > i) (out.push(...run.filter((one) => !isWord(one))), (i = to));
    else out.push(all[i++]);
  }
  besides(out, node, me);
  const { before, after, columns } = look;
  let kids = out.map((one, i) => ({ one, i, place: lays ? placeOf(one, node) : null }));
  if (kids.some(({ place }) => place?.order)) kids = kids.toSorted((a, b) => (a.place?.order ?? 0) - (b.place?.order ?? 0));
  if (look.rows) { let row = 0; kids = kids.map((kid) => (kid.place?.over ? kid : { ...kid, one: inRow(kid.one, row++, look.rows!) })); }
  kids = kids.map((kid) => ({ ...kid, one: keyedAs(kid.one, kid.i) }));
  let placed = kids.map(({ one }) => one);
  if (columns && out.length) {
    placed = [];
    for (let i = 0; i < kids.length; ) {
      if (kids[i]!.place?.whole) { placed.push(kids[i++]!.one); continue; }
      const from = i;
      while (i < kids.length && i - from < columns.length && !kids[i]!.place?.whole) i++;
      placed.push(
        <View key={`r${from}`} style={{ position: "static", flexDirection: "row", columnGap: look.box.columnGap, alignItems: look.box.gridAlign, ...(look.stand && { justifyContent: look.stand as "center" }), ...(look.shares && { flex: 1, minHeight: 0 }) }}>
          {columns.map(({ flex, width, grow }, n) => <View key={n} style={{ position: "static", ...(flex ? { flex, minWidth: 0 } : { width, flexShrink: 1, ...(grow && { flexGrow: 1 }) }), alignItems: (look.across ?? "stretch") as "stretch" }}>{from + n < i ? kids[from + n]!.one : null}</View>)}
        </View>,
      );
    }
  }
  const nth = node.up?.look.numbered ? Object.keys(node.attrs).find((name) => name.startsWith(":nth")) : undefined;
  if (nth) placed.unshift(<Text key="nth" style={[look.text, { position: "absolute", right: "100%", marginRight: 6, fontWeight: "800", opacity: 0.7 }]}>{/\d+/.exec(nth)![0]}.</Text>);
  return <>{me.made.filter((one) => one.view).map((one) => <Thrown key={one.key} one={one} up={node} />)}{before && <Extra key="before" look={before} />}{placed}{after && <Extra key="after" look={after} />}{me.made.filter((one) => !one.view).map((one) => <Thrown key={one.key} one={one} up={node} />)}</>;
}
/** What a style sheet adds before or after what is in an element. */
const Light = ({ look: { box, rays } }: { look: Look }) => <View pointerEvents="none" style={[box, { overflow: "hidden" }]}><Rays size={rays!} /></View>;
const Extra = ({ look }: { look: Look }) => (look.rays ? <Light look={look} /> : look.box.ways || look.box.goes ? <Animated.View style={boxOf(look)}>{look.content ? <Text style={look.text}>{look.content}</Text> : null}</Animated.View> : <Plain look={look} />);
function Plain({ look }: { look: Look }) { const ring = ringOf(look.box); return <View style={boxOf(look)}>{look.content ? <Text style={look.text}>{look.content}</Text> : null}{ring && <Frame box={look.box} ring={ring} />}</View>; }

/** One colour in a shape of its own, also where that reaches out of its box. */
function Shape({ look }: { look: Look }) {
  const { backgroundColor, ...box } = boxOf(look), [xs, ys] = [0, 1].map((n) => look.shape!.map((one) => one[n]!)) as [number[], number[]], [left, top] = [Math.min(...xs), Math.min(...ys)], [wide, high] = [Math.max(...xs) - left, Math.max(...ys) - top];
  return (
    <Animated.View pointerEvents="none" style={box.position === "static" ? { ...box, position: "relative" } : box}>{/* else the shape is as large as what its box stands in */}
      <Svg style={{ position: "absolute", left: `${left}%`, top: `${top}%` }} width={`${wide}%`} height={`${high}%`} viewBox={`${left} ${top} ${wide} ${high}`} preserveAspectRatio="none"><Polygon points={look.shape!.map((one) => one.join(",")).join(" ")} fill={backgroundColor} /></Svg>
    </Animated.View>
  );
}
/** A colour that spreads from a point over the whole of its place, as a verdict does over the screen: first the plain colour as a growing disc, then its own shades in it. */
function Spread({ look: { box, opens } }: { look: Look }) {
  const { screen } = useContext(Worlds), { x, y, ms, ease, colour } = opens!, r = Math.hypot(Math.max(x, 1 - x) * screen.width, Math.max(y, 1 - y) * screen.height), { backgroundColor, experimental_backgroundImage, ...place } = box;
  return (
    <View pointerEvents="none" style={{ ...place, overflow: "hidden" }}>
      <Animated.View style={{ position: "absolute", left: x * screen.width - r, top: y * screen.height - r, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: colour, animationName: { from: { transform: [{ scale: 0 }] } }, animationDuration: ms, animationTimingFunction: curve(ease) }} />
      <Animated.View style={{ position: "absolute", inset: 0, backgroundColor, experimental_backgroundImage, animationName: { from: { opacity: 0 } }, animationDelay: ms / 2, animationDuration: ms / 2, animationFillMode: "backwards" }} />
    </View>
  );
}
/** What is cut off at lines of its own, which may lie outside of the box: a column comes up from under the ground, and its number stands out at the top. */
const Cut = ({ edges: [top, right, bottom, left], children }: { edges: [number, number, number, number]; children: ReactNode }) => <View pointerEvents="box-none" style={{ position: "absolute", top, right, bottom, left, overflow: "hidden" }}><View pointerEvents="box-none" style={{ position: "absolute", top: -top, right: -right, bottom: -bottom, left: -left }}>{children}</View></View>;
/** What code itself put here, on its way: app/handle.ts. */
function Thrown({ one, up }: { one: Made; up: Node }) {
  if (one.view) return one.view() as ReactNode;
  const node = nodeOf(up, up.world, "span", one.className);
  return <Animated.View pointerEvents="none" style={[boxOf(node.look), one.play && playing(one.play, node)]}>{one.textContent ? <Text style={node.look.text} numberOfLines={1}>{one.textContent}</Text> : null}</Animated.View>;
}

const ROLES: Record<string, string> = { button: "button", a: "link", h1: "heading", h2: "heading", h3: "heading", nav: "navigation", ul: "list", ol: "list", li: "listitem", main: "main", header: "banner", footer: "contentinfo", form: "form", dialog: "dialog" };
/** What is said to whoever hears the screen instead of seeing it. */
export function heard(tag: string, props: Props): Props {
  const out: Props = {}, role = props.role ?? ROLES[tag];
  if (role) out.role = role === "timer" || role === "status" ? undefined : role;
  if (role === "status" || props["aria-live"]) out["aria-live"] = props["aria-live"] ?? "polite";
  for (const name of ["aria-label", "aria-hidden", "aria-expanded", "aria-checked", "aria-busy", "aria-disabled", "aria-modal"]) if (props[name] !== undefined) out[name] = props[name] === "true" ? true : props[name] === "false" ? false : props[name];
  const selected = props["aria-pressed"] ?? props["aria-current"] ?? props["aria-selected"];
  if (selected !== undefined) out["aria-selected"] = selected === true || (typeof selected === "string" && selected !== "false");
  if (props.disabled) out["aria-disabled"] = true;
  return out;
}
/** What the rules of the style sheets ask about an element. */
export function attrsOf(tag: string, props: Props, state: string | undefined, has: string, world: World, wide = 0, empty = false): Record<string, string> | undefined {
  let out: Record<string, string> | undefined = props.beside && { ...props.beside };
  for (const name in props) if (world.attrs.has(name) && props[name] !== undefined && props[name] !== false && typeof props[name] !== "object" && typeof props[name] !== "function") (out ??= {})[name] = String(props[name]);
  for (const name of world.attrs) if (name.startsWith("aria-") && props[name] === false) (out ??= {})[name] = "false";
  if (props.disabled) (out ??= {})[":disabled"] = "";
  if (state) (out ??= {})[state] = "";
  if (has) (out ??= {})[":has"] = has;
  if (wide) (out ??= {})[":wide"] = String(wide);
  if (tag === "p" && nothingIn(props.children, empty)) (out ??= {})[":empty"] = "";
  return out;
}
const keysOf = ({ tag, classes }: Pick<Node, "tag" | "classes">) => [tag, ...classes.map((name) => `.${name}`)];
/** Which of the things that style sheets ask about what is in this element are so: ":has(> .btn)". */
export function hasIn(me: Handle, node: Node): string {
  const { askers, asks } = node.world, names = new Set([...keysOf(node), `#${node.id}`].flatMap((key) => [...(askers.get(key) ?? [])]));
  if (!names.size) return "";
  const any = (one: Handle, is: (kid: Node) => boolean, deep: boolean): boolean => { for (const kid of one.kids) if ((kid.node && is(kid.node)) || (deep && any(kid, is, deep))) return true; return false; };
  let all = "";
  for (const name of names) { const parts = asks[name]!; if (any(me, (kid) => meets(kid, parts), !(parts.length === 1 && parts[0]!.up === ">"))) all += `|${name}|`; }
  return all;
}
/** Everyone around hears that what is in them is another now. */
const tellAround = (me: Handle) => { for (let one = me.up; one; one = one.up) one.does.look?.(); };

/** An element's place among the others, and its look there. */
export function useNode(tag: string, props: Props, state?: string): { node: Node; up: Around; me: Handle } {
  const world = useContext(Worlds), up = useContext(Where), [, draw] = useReducer((n: number) => n + 1, 0), kept = useRef<Handle>(null), has = useRef(""), wide = useRef(0), empty = useRef(false);
  const within = useContext(Slots), slot = within && within.me === up.in && !props.beside ? within : null;
  const me = (kept.current ??= new Handle(up.in, draw)), attrs = attrsOf(tag, slot ? { ...props, beside: slot.beside } : props, state, has.current, world, wide.current, empty.current);
  const node = nodeOf(up.node, world, tag, props.class ?? props.className ?? "", attrs, Object.keys(me.own).length ? { ...props.style, ...me.own } : props.style);
  const was = me.node;
  me.node = node;
  me.does.wide = ({ nativeEvent: { layout: { width } } }: LayoutChangeEvent) => { const now = Math.round(width); if (now && now !== wide.current) (wide.current = now), draw(); };
  me.does.look = () => {
    // What was put in it may have drawn nothing at all: a question without a verse.
    if (tag === "p") { const none = !me.kids.size && !me.does.said?.(); if (none !== empty.current) (empty.current = none), draw(); }
    if (!me.kids.size && has.current && keysOf(me.node!).some((key) => world.lifted.has(key))) return;
    const now = hasIn(me, me.node!);
    if (now !== has.current) (has.current = now), draw();
  };
  useLayoutEffect(() => {
    up.in?.kids.add(me);
    // What is in something that is lifted over the page is put there anew: until it is, nobody hears that it is gone, or the one that is lifted for what it holds (":has(> .go)") would be let down for it.
    const moves = up.node && keysOf(up.node).some((key) => world.lifted.has(key));
    return () => { up.in?.kids.delete(me); if (moves) setTimeout(tellAround, 80, me); else tellAround(me); };
  }, []);
  const { hidden, order } = node.look, keys = keysOf(node), named = keys.join("");
  useLayoutEffect(() => { if (!slot) return; slot.tell(hidden ? undefined : named, order, keys.some((key) => world.beside.has(key))); }, [slot?.tell, named, hidden, order]);
  useLayoutEffect(() => () => slot?.tell(undefined, order, true), [slot?.me]);
  useLayoutEffect(() => {
    me.does.look();
    if (was !== node && [was, node].some((one) => one && (keysOf(one).some((key) => world.wanted.has(key)) || Object.keys(one.attrs).some((name) => world.wanted.has(name))))) tellAround(me);
  }, [node]);
  return { node, up, me };
}

/** What a page's code hears of a press: it may say that this was all of it. */
export const happened = (target: unknown) => { const event = { defaultPrevented: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() {}, target, currentTarget: target, button: 0, detail: 1 }; return event; };
const Forms = createContext<{ send(): void; fields: Map<string, string>; /** Where something is written, from the top down. */ writers(): Handle[]; all: Set<Handle> } | null>(null);
/** What a press on a label does: the thing in it that is chosen. */
const Labels = createContext<{ act: (() => void) | null } | null>(null);

const SCROLLS = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "rowGap", "columnGap", "flexDirection", "alignItems", "justifyContent", "flexWrap", "alignContent"];
/** A place that is read by moving it: what is around it, and what lies in it. */
function apart(style: Props): [outer: Props, inner: Props] {
  const outer: Props = {}, inner: Props = {};
  for (const name in style) (SCROLLS.includes(name) ? inner : outer)[name] = style[name];
  return [outer, inner];
}
const MovingKey = Animated.createAnimatedComponent(Pressable);

/** The letters of a word among others: how high its line is, says what it is in. Android would else make all lines as high as the last that says so. */
const among = ({ text: { lineHeight: _, ...text } }: Look) => text;
/** A shape among words. The phone leaves it no room beside it: a box around both does. */
export const spacedIn = (up: Around, { box }: Look, what: ReactElement) => (up.inWords && (Number(box.marginLeft) > 0 || Number(box.marginRight) > 0) ? <View>{what}</View> : what);
/** Any element that has no part of its own below. */
export function Part({ tag, children: written, dangerouslySetInnerHTML: html, ref, ...props }: Props) {
  const children = html ? (htmlOf(html.__html) as ReactNode) : written;
  const [pressed, press] = useState(false), form = useContext(Forms), label = useRef<{ act: (() => void) | null }>({ act: null });
  const { node, up, me } = useNode(tag, { ...props, children }, pressed ? ":active" : undefined), { look } = node, { world } = node;
  useImperativeHandle(ref, () => me, []);
  const boxed = useMemo<Around>(() => ({ node, inWords: false, in: me }), [node]), worded = useMemo<Around>(() => ({ node, inWords: true, in: me }), [node]);
  const sends = tag === "button" && props.type === "submit", acts = Boolean(props.onClick || props.href || sends || tag === "label");
  const act = (me.does.click = () => {
    if (props.disabled) return;
    const event = happened(me);
    props.onClick?.(event);
    if (event.defaultPrevented) return;
    if (props.href) typeof props.download === "string" ? leaves.keep(props.href, props.download) : leaves.to(props.href);
    if (sends) form?.send();
    if (tag === "label") label.current.act?.();
  });
  me.does.words = () => { const all = (one: Handle): string => [one.does.said?.() ?? "", ...[...one.kids].map(all)].join(""); return all(me); };
  me.does.said = () => flat(children).filter(isWord).join("");
  const spoken = heard(tag, props), id = props.id ?? props.class, native = (one: any) => { me.native = one; };
  const lift = (what: ReactNode) => (look.sticks !== undefined && what ? <Stuck look={look}><Where.Provider value={up}>{what}</Where.Provider></Stuck> : look.fixed && what ? <Lifted><Where.Provider value={up}>{what}</Where.Provider></Lifted> : what);
  // What is hidden for what is in it (":has(p:empty)") still has that, unseen, and as the same part: without it, it would come back at once, and go again, without end.
  const unseen = Boolean(look.hidden && node.attrs[":has"]);
  if (look.hidden && !unseen) return null;
  if (look.fixed && !written && [look.box.top, look.box.right, look.box.bottom, look.box.left].every((edge) => edge === 0) && look.box.backgroundColor) return <Screen look={look} act={acts ? act : undefined} />;
  if (look.shape) return <Shape look={look} />;
  if (look.rays) return <Light look={look} />;
  if (look.opens) return <Spread key={`${look.opens.x} ${look.opens.y}`} look={look} />;
  if (tag === "br") return <Text>{"\n"}</Text>;
  if (look.mode === "contents") return <Where.Provider value={boxed}>{inside(node, me, children)}</Where.Provider>;
  const boxy = look.mode !== "block" || (look.box.width !== undefined && look.box.height !== undefined) || look.box.position === "absolute";
  if (up.inWords && tag === "button" && props.class === "link") return <Text ref={native} {...spoken} style={among(look)} onPress={act}>{" "}<Where.Provider value={worded}>{children}</Where.Provider></Text>;
  if (up.inWords && !boxy) return <Text ref={native} testID={id} {...spoken} style={among(look)} onPress={acts ? act : undefined}><Where.Provider value={worded}>{children}</Where.Provider></Text>;
  const all = flat(children), line = look.mode === "block" && all.some(isWord) && !isBlank(all.filter(isWord)) && all.every((one) => goesWithWords(one, node));
  const moves = Boolean(ref) || world.moving.has(tag) || node.classes.some((name) => world.moving.has(`.${name}`));
  if (line && !isDrawn(look) && !acts && !moves) return lift(<Letters ref={native} testID={id} {...spoken} look={look} where={worded} style={unseen ? { display: "none" } : lettersOf(look, true)}>{all}</Letters>);
  const ring = ringOf(look.box), framed = ring && <Frame key="frame" box={look.box} ring={ring} />;
  const what = <Where.Provider value={boxed}>{framed}<Labels.Provider value={tag === "label" ? label.current : null}>{look.cuts ? <Cut edges={look.cuts}>{inside(node, me, children)}</Cut> : line ? <Line node={node} me={me}>{all}</Line> : inside(node, me, children)}</Labels.Provider></Where.Provider>;
  const steady = me.play && !acts ? steadyOf((me.play.drawn ??= playOf(me.play, node))) : null;
  if (steady) { const { ways: _, goes: __, ...still } = look.box; return lift(<Moves ref={native} style={still} {...steady}>{what}</Moves>); }
  const style: Props = { ...(unseen ? { display: "none" } : boxOf(look)), ...(framed && look.box.position === "static" && { position: "relative" }), ...(me.play && playing(me.play, node)), ...(look.sticks !== undefined && { width: "100%", maxWidth: "100%", margin: 0, marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0, alignSelf: "auto" }) };
  if (acts) {
    const keys = { ref: native, testID: id, ...spoken, disabled: props.disabled, onPress: act, onPressIn: () => press(true), onPressOut: () => press(false), hitSlop: 4, style };
    return lift(moves ? <MovingKey {...keys}>{what}</MovingKey> : <Pressable {...keys}>{what}</Pressable>);
  }
  if (look.scroll) {
    const [outer, inner] = apart(style);
    return lift(
      <ScrollView ref={(one: any) => { me.native = one?.getNativeScrollRef?.() ?? one; me.does.scrollTo = (y: number) => { one?.scrollTo({ y, animated: false }); requestAnimationFrame(() => one?.scrollTo({ y, animated: false })); /* just drawn, it has nothing to move yet */ }; }} testID={id} {...spoken} horizontal={look.scroll === "x"} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" nestedScrollEnabled style={outer} contentContainerStyle={inner}
        onScroll={({ nativeEvent }) => { me.does.scrollTop = () => nativeEvent.contentOffset.y; props.onScroll?.(happened(me)); }} scrollEventThrottle={100} onContentSizeChange={(_, high) => { me.does.scrollHeight = () => high; }}>{what}</ScrollView>,
    );
  }
  if (look.sized) { const [outer, inner] = apart(style); return lift(<View ref={native} testID={id} {...spoken} style={{ ...outer, ...(outer.position === "static" && { position: "relative" }) }}><View pointerEvents="box-none" style={{ position: "absolute", inset: 0, ...inner }}>{what}</View></View>); }
  const measured = look.holds ? me.does.wide : undefined;
  return lift(spacedIn(up, look, moves ? <Animated.View ref={native} testID={id} {...spoken} onLayout={measured} style={style}>{what}</Animated.View> : <View ref={native} testID={id} {...spoken} onLayout={measured} style={style}>{what}</View>));
}
/** Something that darkens all of the page behind what is written after it: it reaches far over every edge, and darkens what was lifted over the page, too. */
const FAR = -3000;
function Screen({ look: { box }, act }: { look: Look; act?: () => void }) {
  const { shade } = useContext(Over), colour = box.backgroundColor as string;
  useLayoutEffect(() => (shade({ colour, act }), () => shade(null)), [colour]);
  return <Pressable onPress={act} style={{ ...box, top: FAR, right: FAR, bottom: FAR, left: FAR }} />;
}
function Shadow() {
  const is = useContext(Shaded);
  return is && <Pressable onPress={is.act} style={{ position: "absolute", zIndex: 9, top: 0, left: -40, right: -40, bottom: -60, backgroundColor: is.colour }} />;
}
function Lifted({ children }: { children: ReactNode }) {
  useOver(children);
  return null;
}

/** Something that stays in reach at the lower edge, however long the page is: while its own place is further down, it lies over the page, and an empty place keeps its room. So too at the upper edge, if the style sheet says so, once the page is moved past it. */
function Stuck({ look: { box, sticks = 0, sticksUp }, children }: { look: Look; children: ReactNode }) {
  const [{ x, w, h, at }, set] = useState({ x: 0, w: 0, h: 0, at: "" }), room = useRef<any>(null), { width, maxWidth, alignSelf, marginTop, marginRight, marginBottom, marginLeft, zIndex = 1 } = box, { screen } = useContext(Worlds);
  const look = () => {
    const its = room.current?.getBoundingClientRect(), high = its?.height || h;
    if (its?.width) set((was) => { const now = { x: its.x, w: its.width, h: high, at: its.y + high > screen.height - sticks + 1 ? "low" : sticksUp !== undefined && its.y < sticksUp ? "high" : "" }; return Math.abs(now.x - was.x) + Math.abs(now.w - was.w) + Math.abs(now.h - was.h) < 1 && now.at === was.at ? was : now; });
  };
  useLayoutEffect(() => { look(); page.moved.add(look); return () => { page.moved.delete(look); }; }, []);
  useOver(at ? <View pointerEvents="box-none" style={{ position: "absolute", left: x, width: w, ...(at === "low" ? { bottom: sticks } : { top: sticksUp }), zIndex }} onLayout={({ nativeEvent: { layout } }) => { if (Math.abs(layout.height - h) > 0.5) set((was) => ({ ...was, h: layout.height })); }}>{children}<Shadow /></View> : null);
  return <View ref={room} pointerEvents={at ? "none" : "box-none"} style={{ width, maxWidth, alignSelf, marginTop, marginRight, marginBottom, marginLeft, ...(at && { height: h }) }} onLayout={look}>{at ? null : children}</View>;
}

export function Picture({ tag: _, src, alt, ref, ...props }: Props) {
  const { node: { look, up } } = useNode("img", props), [ratio, setRatio] = useState<number>(), source = useMemo(() => localPicture(src), [src]), box = boxOf(look);
  if (look.hidden || !src) return null;
  const known = props.width && props.height ? Number(props.width) / Number(props.height) : ratio;
  const { grey = 0, dark = 0 } = look.faded ?? {}, fades = { position: "absolute", inset: 0 } as const, { shows } = look;
  // Its height is its own, by its width, unless it takes what the others in a column leave.
  const own = box.height === undefined && box.aspectRatio === undefined && !(box.flexGrow > 0 && up && !up.look.row);
  // As wide as its place and as high as it then is; its part at so many hundredths lies at as many of its place. One that is too low for its place fills it.
  const moved = shows !== undefined && known && { position: "absolute", width: "100%", minHeight: "100%", aspectRatio: known, top: `${shows}%`, transform: [{ translateY: `${-shows}%` }] } as const, framed = Boolean(look.faded || moved);
  const picture = <Image ref={ref} source={source} alt={alt || undefined} aria-hidden={alt ? undefined : true} resizeMode={look.fit ?? "contain"} resizeMethod="resize" fadeDuration={0} onLoad={({ nativeEvent: { source: { width, height } } }) => setRatio(width / height)} style={moved || (framed ? [fades, { width: "100%", height: "100%" }] : [own && { aspectRatio: known }, box])} />;
  // An iPhone has no such filter for a picture of ours: what lies over it takes its colours and its light.
  return !framed ? picture : <View style={[box, { overflow: "hidden", isolation: "isolate" }]}>{picture}{grey > 0 && <View style={[fades, { backgroundColor: "#808080", mixBlendMode: "saturation", opacity: grey }]} />}{dark > 0 && <View style={[fades, { backgroundColor: "#000", opacity: dark }]} />}</View>;
}

const KEYBOARD: Record<string, string> = { email: "email-address", number: "number-pad", tel: "phone-pad", url: "url", search: "web-search" };
/** One that is chosen or not: a press on the label around it does it. */
function Chosen({ tag, ref, ...props }: Props) {
  const label = useContext(Labels), { node: { look }, me } = useNode(tag, props, props.checked ? ":checked" : undefined);
  const act = () => { if (props.disabled) return; const target = { value: props.value, checked: props.type === "radio" ? true : !props.checked }; props.onChange?.({ ...happened(target) }); props.onInput?.({ ...happened(target) }); };
  useImperativeHandle(ref, () => me, []);
  useLayoutEffect(() => { if (label) label.act = act; });
  if (look.hidden) return null;
  const size = Number(look.box.width) || 22, on = Boolean(props.checked), round = props.type === "radio", plain = look.bare ? null : { width: size, height: size, flexGrow: 0, flexShrink: 0, borderRadius: round ? size / 2 : 5, borderWidth: 2, borderColor: on ? "#2432bd" : "#7e8ba6", backgroundColor: on && !round ? "#2432bd" : "#fff", opacity: props.disabled ? 0.5 : 1 };
  if (plain) return <Pressable ref={(one) => { me.native = one; }} role={props.type} aria-checked={on} aria-label={props["aria-label"]} disabled={props.disabled} hitSlop={10} onPress={act} style={[{ alignItems: "center", justifyContent: "center" }, plain]}>{on && (round ? <View style={{ width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: "#2432bd" }} /> : <Svg viewBox="0 0 20 20" width={size - 6} height={size - 6}><Path d="M3 10.5l4.500 4.500L17 5" stroke="#fff" strokeWidth={3} fill="none" /></Svg>)}</Pressable>;
  return <Pressable ref={(one) => { me.native = one; }} role={props.type} aria-checked={Boolean(props.checked)} aria-label={props["aria-label"]} disabled={props.disabled} onPress={act} style={[{ alignItems: "center", justifyContent: "center" }, boxOf(look)]}>{look.before && <Extra look={look.before} />}</Pressable>;
}
/** How much of something: a knob on its track. */
function Slider({ tag, ref: _, ...props }: Props) {
  const { node: { look }, me } = useNode(tag, props), [wide, setWide] = useState(0), [min, max] = [Number(props.min ?? 0), Number(props.max ?? 100)], part = Math.max(0, Math.min(1, (Number(props.value ?? min) - min) / (max - min))), room = Math.max(1, wide - 28);
  const at = (x: number) => { if (props.disabled) return; const step = Number(props.step ?? 1), value = String(Math.round((min + Math.max(0, Math.min(1, (x - 14) / room)) * (max - min)) / step) * step), target = { value }; if (value !== String(props.value)) (props.onInput?.({ ...happened(target) }), props.onChange?.({ ...happened(target) })); };
  if (look.hidden) return null;
  return (
    <View ref={(one) => { me.native = one; }} role="slider" aria-label={props["aria-label"]} aria-valuenow={Number(props.value)} aria-valuemin={min} aria-valuemax={max} onLayout={({ nativeEvent: { layout } }) => setWide(layout.width)} style={{ height: 34, justifyContent: "center", alignSelf: "stretch", opacity: props.disabled ? 0.5 : 1 }}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={({ nativeEvent }) => at(nativeEvent.locationX)} onResponderMove={({ nativeEvent }) => at(nativeEvent.locationX)}>
      <View pointerEvents="none" style={{ height: 10, borderRadius: 99, backgroundColor: "#dfeaff" }}><View style={{ width: 14 + room * part, height: 10, borderRadius: 99, backgroundColor: "#2432bd" }} /></View>
      <View pointerEvents="none" style={{ position: "absolute", left: room * part, width: 28, height: 28, borderRadius: 14, borderWidth: 4, borderColor: "#2432bd", backgroundColor: "#fff" }} />
    </View>
  );
}
export const Field = (props: Props) => (props.type === "radio" || props.type === "checkbox" ? <Chosen {...props} /> : props.type === "range" ? <Slider {...props} /> : props.type === "file" ? null : <Writing {...props} />);

/** Where somebody writes. */
function Writing({ tag, ref, ...props }: Props) {
  const [text, setText] = useState(String(props.value ?? props.defaultValue ?? "")), [near, setNear] = useState<"next" | "go" | null>(null), [wrong, setWrong] = useState(""), form = useContext(Forms), input = useRef<TextInputInstance>(null);
  const { node: { look }, me } = useNode(tag, props), value = props.value === undefined ? text : String(props.value), now = useRef(value), target = me as any;
  now.current = value;
  Object.assign(me.does, { typed: (next: string) => { now.current = next; setText(next); if (wrong) setWrong(""); props.onInput?.({ currentTarget: target, target }); props.onChange?.({ currentTarget: target, target }); }, value: () => now.current, select: () => input.current?.setSelection(0, now.current.length), focus: () => input.current?.focus(), blur: () => input.current?.blur() });
  useImperativeHandle(ref, () => me, []);
  useEffect(() => { form?.all.add(me); return () => { form?.all.delete(me); if (page.near === me) page.near = null; }; }, []);
  // What a browser asks for by itself before it sends a form.
  me.does.lacks = () => { const is = now.current, says = props.disabled ? "" : props.required && !is.trim() ? NEEDS.some() : is && props.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(is.trim()) ? NEEDS.email() : is && props.minLength && is.length < props.minLength ? NEEDS.more(props.minLength) : ""; setWrong(says); return Boolean(says); };
  if (props.name && form) form.fields.set(props.name, value);
  if (look.hidden) return null;
  // An iPhone makes a field higher as more lines are written in it, but not always: there its words lie unseen behind it, and it is as high as they are.
  const grows = Platform.OS === "ios" && tag === "textarea", { paddingTop = 0, paddingRight = 0, paddingBottom = 0, paddingLeft = 0, maxHeight, minHeight = 0, borderWidth = 0 } = look.box;
  // A line of it is as high as the style sheet says, and not only as its letters are: said as its least height, as a line of its own would push the letters up.
  const least = tag === "input" && look.box.height === undefined && { minHeight: Math.max(minHeight, look.text.lineHeight + paddingTop + paddingBottom + 2 * borderWidth) };
  const box = [boxOf(look), least, /* code that makes a field as high as its words needs not here, where it grows by itself */ me.own.height !== undefined && { height: undefined }, wrong ? { borderColor: "#b3132b" } : null, near && { borderColor: "#2758ec", boxShadow: "0 0 0 3px #2758ec40" }];
  // Only to be read, as a link that is shared: it begins at its beginning, and ends where the room does.
  if (props.readOnly) return <View ref={(one) => { me.native = one; }} testID={props.id ?? props.class} style={[boxOf(look), { justifyContent: "center" }]}><Text aria-label={props["aria-label"]} numberOfLines={1} style={[look.text, { lineHeight: undefined }]}>{value}</Text></View>;
  const field = <TextInput ref={(one) => { input.current = one; if (!grows) me.native = one; }} testID={props.id ?? props.name ?? props.class} aria-label={props["aria-label"]} style={[look.text, { lineHeight: undefined, letterSpacing: look.text.letterSpacing ?? 0 /* an iPhone gives a new field what the last one had */, textAlignVertical: tag === "textarea" ? "top" : "center" }, grows ? { position: "absolute", inset: 0, paddingTop, paddingBottom } : box, /* Android has its own at the "start", which counts before "left" */ { paddingStart: paddingLeft, paddingEnd: paddingRight }]} /* As in a browser: what a window asks for first has the cursor. A page does not bring the keys up by itself. */ autoFocus={Boolean(props.autoFocus) && windows.open > 0} value={value} editable={!props.disabled} multiline={tag === "textarea"} {...(grows && { scrollEnabled: maxHeight !== undefined })}
    placeholder={props.placeholder} placeholderTextColor={look.hint} maxLength={props.maxLength} secureTextEntry={props.type === "password"} keyboardType={(props.inputMode === "numeric" ? "number-pad" : props.inputMode === "decimal" ? "decimal-pad" : KEYBOARD[props.type] ?? "default") as "default"} autoCapitalize={props.type === "email" || props.type === "password" ? "none" : props.autoCapitalize ?? "sentences"} autoCorrect={props.type === "email" || props.spellcheck === false ? false : undefined} autoComplete={props.autoComplete === "nickname" ? "off" : props.autoComplete} returnKeyType={near === "next" ? "next" : props.enterKeyHint ?? (form ? "go" : undefined)} submitBehavior={tag === "textarea" ? undefined : near === "next" ? "submit" : "blurAndSubmit"}
    onChangeText={me.does.typed}
    onFocus={() => { page.near = me; page.sees(); setNear(form && form.writers().at(-1) !== me ? "next" : "go"); props.onFocus?.({ currentTarget: target, target }); }} onBlur={() => { setNear(null); props.onBlur?.({ currentTarget: target, target }); }}
    onSubmitEditing={() => { props.onKeyDown?.({ ...happened(target), key: "Enter" }); const all = form?.writers() ?? [], next = all[all.indexOf(me) + 1]; if (next) next.focus(); else form?.send(); }} />;
  const whole = !grows ? field : <View ref={(one) => { me.native = one; }} style={[box, { overflow: "hidden" }, look.box.position === "static" && { position: "relative" }]}><Text aria-hidden style={[look.text, { lineHeight: undefined, opacity: 0 }]}>{value ? `${value}${value.endsWith("\n") ? " " : ""}` : props.placeholder || " "}</Text>{field}</View>;
  return wrong ? <>{whole}<Text role="alert" style={{ color: "#b3132b", fontFamily: "Calm", fontWeight: "700", fontSize: 15, lineHeight: 20 }}>{wrong}</Text></> : whole;
}
const NEEDS = { some: () => says("Completează aici.", "Fill this in."), email: () => says("Scrie adresa de email întreagă.", "Write the whole email address."), more: (n: number) => says(`Cel puțin ${n} caractere.`, `At least ${n} characters.`) };
const says = (ro: string, en: string) => (lang.value === "ro" ? ro : en);

/** What is filled in and sent together. */
export function Form({ children, onSubmit, ref, ...props }: Props) {
  const fields = useRef(new Map<string, string>()).current, send = useRef(() => {}), own = useRef<Handle>(null);
  useImperativeHandle(ref, () => own.current, []);
  send.current = () => { const lacks = its.writers().filter((one) => one.does.lacks?.())[0]; if (lacks) return lacks.focus(); Keyboard.dismiss(); if (own.current) own.current.does.fields = fields; onSubmit?.(happened(own.current)); };
  const its = useMemo(() => { const all = new Set<Handle>(); return { send: () => send.current(), fields, all, writers: () => [...all].map((one) => ({ one, at: one.getBoundingClientRect() })).sort((a, b) => a.at.top - b.at.top || a.at.left - b.at.left).map(({ one }) => one) }; }, []);
  return <Forms.Provider value={its}><Part {...props} ref={own}>{children}</Part></Forms.Provider>;
}

/** One of several, chosen from a list that opens over the page. */
export function Choice({ tag, children, ref, ...props }: Props) {
  const { node } = useNode(tag, props), [open, setOpen] = useState(false), world = node.world;
  const options = flat(children).filter((one) => tagOf(one) === "option").map((one) => (one as ReactElement<Props>).props), chosen = options.find((one) => String(one.value) === String(props.value)) ?? options[0];
  const target = { value: "", blur() {}, focus() {} };
  const pick = (value: unknown) => { setOpen(false); target.value = String(value); props.onChange?.({ currentTarget: target, target }); };
  const list = open && (
      <Pressable style={{ position: "absolute", inset: 0, zIndex: 21, backgroundColor: "#121735b8", justifyContent: "flex-end" }} onPress={() => setOpen(false)}>
        <Animated.View style={{ backgroundColor: "#fff", borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "70%", paddingBottom: world.screen.bottom + 8, animationName: { from: { transform: [{ translateY: 300 }] } }, animationDuration: 220 }}>
          <ScrollView contentContainerStyle={{ padding: 10 }}>
            {options.map((one, i) => <Pressable key={i} role="radio" aria-checked={one === chosen} onPress={() => pick(one.value)} style={{ minHeight: 52, justifyContent: "center", paddingHorizontal: 16, borderRadius: 12, backgroundColor: one === chosen ? "#dfeaff" : undefined }}><Text style={{ fontFamily: "Calm", fontWeight: "700", fontSize: 18, color: "#121735" }}>{flat(one.children).join("")}</Text></Pressable>)}
          </ScrollView>
        </Animated.View>
      </Pressable>
  );
  useOver(list || null);
  if (node.look.hidden) return null;
  return <Pressable role="combobox" aria-label={props["aria-label"]} disabled={props.disabled} onPress={() => setOpen(true)} style={[boxOf(node.look), { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }]}><Text numberOfLines={1} style={[node.look.text, { flexShrink: 1 }]}>{chosen ? flat(chosen.children).join("") : ""}</Text><Svg viewBox="0 0 12 12" width={12} height={12}><Path d="M2 4l4 4 4-4" fill="none" stroke={node.look.text.color as string} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></Svg></Pressable>;
}

/** A window over the page: src/client/ui.tsx opens and closes it as in a browser. */
export function Window({ tag, children, ref, onClose, onCancel: _, onClick: __, ...props }: Props) {
  const [open, setOpen] = useState(false), { node, me } = useNode(tag, { ...props, ...(open && { open: true }) }), { screen } = node.world, { box } = node.look, [keys, setKeys] = useState(0), is = useRef(false), where = useMemo<Around>(() => ({ node, inWords: false, in: me }), [node]);
  const set = (on: boolean) => { is.current = on; windows.open += on ? 1 : -1; setOpen(on); };
  const close = () => { if (!is.current) return; set(false); onClose?.(happened(me)); }, last = useRef(close);
  last.current = close;
  useImperativeHandle(ref, () => Object.defineProperty(Object.assign(me, { showModal: () => { if (!is.current) set(true); }, close: () => last.current() }), "open", { get: () => is.current, configurable: true }), []);
  useEffect(() => {
    const [up, down] = [Keyboard.addListener("keyboardDidShow", (e) => setKeys(e.endCoordinates.height)), Keyboard.addListener("keyboardDidHide", () => setKeys(0))];
    return () => { up.remove(); down.remove(); if (is.current) windows.open--; };
  }, []);
  const whole = typeof box.height === "number", low = box.marginTop === "auto" && box.marginBottom === 0, high = typeof box.marginTop === "number" && box.marginBottom === "auto" ? box.marginTop : undefined;
  useOver(open ? (
    <View style={{ position: "absolute", inset: 0, zIndex: 20, paddingBottom: keys }}>
      <Animated.View style={{ position: "absolute", inset: 0, backgroundColor: "#121735b8", animationName: { from: { opacity: 0 } }, animationDuration: 200 }}><Pressable aria-hidden style={{ flex: 1 }} onPress={close} /></Animated.View>
      <View pointerEvents="box-none" style={{ flex: 1, justifyContent: low ? "flex-end" : high === undefined ? "center" : "flex-start", alignItems: "center", ...(!whole && { paddingTop: Math.max(screen.top + 8, high ?? 0), paddingBottom: screen.bottom + 8 }) }}>
        <Animated.View role="dialog" aria-modal aria-label={props["aria-label"]} style={{ width: box.width ?? "100%", maxWidth: box.maxWidth, ...(whole ? { height: box.height, maxHeight: "100%" } : { maxHeight: "100%" }), animationName: low || whole ? { from: { transform: [{ translateY: screen.height / 2 }], opacity: 0 } } : { from: { opacity: 0, transform: [{ translateY: 26 }, { scale: 0.94 }] } }, animationDuration: 300, animationTimingFunction: curve(low || whole ? "cubic-bezier(.2, .8, .3, 1)" : "cubic-bezier(.3, 1.4, .5, 1)") }}><Where.Provider value={where}>{children}</Where.Provider></Animated.View>
      </View>
    </View>
  ) : null);
  return null;
}
/** What unfolds at a press on its first line, which has a small arrow before it, as in a browser. */
export function Unfold({ tag, children, ...props }: Props) {
  const [open, setOpen] = useState(false), all = flat(children);
  return <Part {...props} tag={tag}>{all.map((one, i) => (tagOf(one) === "summary" ? <Fold key={i} open={open} press={() => setOpen(!open)}>{one as ReactElement<Props>}</Fold> : open ? <Fragment key={i}>{one}</Fragment> : null))}</Part>;
}
function Fold({ open, press, children }: { open: boolean; press: () => void; children: ReactElement<Props> }) {
  const { node } = useContext(Where), { text, box, mode } = nodeOf(node, node!.world, "summary", children.props.class).look, size = text.fontSize * 0.6, middle = box.marginLeft === "auto" && box.marginRight === "auto";
  return (
    <Pressable role="button" aria-expanded={open} hitSlop={6} onPress={press} style={{ flexDirection: "row", alignItems: "center", alignSelf: middle ? "center" : "flex-start", columnGap: size * 0.7 }}>
      {mode === "block" && !box.display && <Svg viewBox="0 0 10 10" width={size} height={size} style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}><Path d="M1 0L10 5L1 10Z" fill={text.color} /></Svg>}
      {children}
    </Pressable>
  );
}

export const Nothing = () => null;
export const PARTS: Record<string, (props: Props) => ReactNode> = { svg: Drawing, img: Picture, input: Field, textarea: Field, select: Choice, form: Form, dialog: Window, details: Unfold, canvas: Sky, option: Nothing };
