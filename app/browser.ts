/**
 * What the website's own code asks of a browser, said by the phone: an address and a way back, a place to keep things, the news that somebody looks at the app again.
 * It is no browser: nothing here draws, and no page is loaded. It comes before all else in app/index.tsx.
 */
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { uuid } from "expo";
import { AccessibilityInfo, AppState, Dimensions, Image, Platform, Share, Vibration } from "react-native";
import { Film } from "./film";
import { Made, type Matrix, page as drawn } from "./handle";
import { APP_NAME, SITE } from "./site";
import { type Stroke, strokesOf } from "./strokes";

type Told = (event: any) => void;
/** Something that tells of what happens, as a page's window and its document do. */
function teller() {
  const all = new Map<string, Set<Told>>();
  return {
    addEventListener: (name: string, then: Told) => void (all.get(name) ?? all.set(name, new Set()).get(name)!).add(then),
    removeEventListener: (name: string, then: Told) => void all.get(name)?.delete(then),
    dispatchEvent: (event: { type: string }) => (all.get(event.type)?.forEach((then) => then(event)), true),
  };
}
// A few newer words of the language itself, which the phone's engine may not know yet.
const word = (on: object, all: Record<string, (this: any, ...given: any[]) => unknown>) => { for (const name in all) if (!(name in on)) Object.defineProperty(on, name, { value: all[name], writable: true, configurable: true }); };
word(Array.prototype, {
  toSorted(by) { return [...this].sort(by); }, toReversed() { return [...this].reverse(); }, toSpliced(...given) { const all = [...this]; (all.splice as (...given: unknown[]) => unknown)(...given); return all; }, with(at, one) { const all = [...this]; all[at < 0 ? all.length + at : at] = one; return all; },
  findLast(is) { for (let i = this.length - 1; i >= 0; i--) if (is(this[i], i, this)) return this[i]; }, findLastIndex(is) { for (let i = this.length - 1; i >= 0; i--) if (is(this[i], i, this)) return i; return -1; },
});
word(Set.prototype, { union(other) { return new Set([...this, ...other]); } });
const world = globalThis as any, page = teller(), window = teller();

// What the app keeps, in one small file: written a moment after it changes, and whole when the app goes to the back.
const file = new File(Paths.document, "kept.json");
const kept: Record<string, string> = (() => { try { return file.exists ? JSON.parse(file.textSync()) : {}; } catch { return {}; } })();
let writing: ReturnType<typeof setTimeout> | undefined;
const write = () => { clearTimeout(writing); writing = undefined; try { file.write(JSON.stringify(kept)); } catch (error) { console.warn("Not kept:", error); } };
const storage = (all: Record<string, string>, changed = () => {}) => new Proxy({
  getItem: (key: string) => all[key] ?? null, setItem: (key: string, value: unknown) => { all[key] = String(value); changed(); }, removeItem: (key: string) => { delete all[key]; changed(); }, clear: () => { for (const key in all) delete all[key]; changed(); },
}, { ownKeys: () => Object.keys(all), getOwnPropertyDescriptor: (_, key) => (key in all ? { enumerable: true, configurable: true, value: all[key as string] } : undefined) });
world.localStorage = storage(kept, () => { writing ??= setTimeout(write, 50); });
world.sessionStorage = storage({});

// The address of the page that is open, and the steps back from it.
interface Step { url: URL; state: unknown }
const steps: Step[] = [{ url: new URL(SITE), state: null }];
let at = 0;
const here = () => steps[at]!.url;
const move = (state: unknown, to: string | undefined, anew: boolean) => {
  const step = { url: to === undefined ? here() : new URL(to, here().href), state };
  if (anew) steps.splice(++at, steps.length, step);
  else steps[at] = step;
};
const go = (by: number) => {
  const to = Math.max(0, Math.min(steps.length - 1, at + by));
  if (to !== at) setTimeout(() => { at = to; window.dispatchEvent({ type: "popstate" }); }, 0);
};
world.history = { get state() { return steps[at]!.state; }, get length() { return steps.length; }, pushState: (state: unknown, _: string, to?: string) => move(state, to, true), replaceState: (state: unknown, _: string, to?: string) => move(state, to, false), back: () => go(-1), go };
/** So many windows are open over the page. */
export const windows = { open: 0 };
/** Whether there is a page before this one. */
export const canGoBack = () => at > 0;
world.location = Object.defineProperties({}, Object.fromEntries(["origin", "host", "hostname", "protocol", "pathname", "search", "hash", "href"].map((name) => [name, { get: () => here()[name as "href"] }])));
Object.assign(world.location, { assign: (to: string) => leaves.to(to), replace: (to: string) => leaves.to(to), reload: () => {} });
/** Where a link leads: app/follow.ts. */
export const leaves = { to: (_: string) => {}, keep: (_href: string, _name: string) => {} };

// Whether somebody looks at the app.
let looks = AppState.currentState !== "background";
AppState.addEventListener("change", (now) => {
  const were = looks;
  looks = now === "active";
  if (now === "background" && writing) write();
  if (were === looks) return;
  page.dispatchEvent({ type: "visibilitychange" });
  if (looks) window.dispatchEvent({ type: "focus" });
});
let calm = false;
void AccessibilityInfo.isReduceMotionEnabled().then((is) => (calm = is), () => {});
AccessibilityInfo.addEventListener("reduceMotionChanged", (is) => (calm = is));

/** The page's own look, which says what is under everything: "stage" or "page". */
export const ground = { ...teller(), look: "stage" };
world.document = {
  ...page, get visibilityState() { return looks ? "visible" : "hidden"; }, title: "", activeElement: null,
  documentElement: { lang: "ro", dataset: { name: APP_NAME } },
  querySelector: (what: string) => (what === "dialog[open]" ? (windows.open ? {} : null) : drawn.top?.querySelector(what) ?? null), querySelectorAll: (what: string) => drawn.top?.querySelectorAll(what) ?? [], getElementById: () => null, createElement: (what: string) => (what === "video" ? new Film() : new Made()),
  body: { appendChild: <T,>(one: T) => one, get className() { return ground.look; }, set className(look: string) { if (look === ground.look) return; ground.look = look; ground.dispatchEvent({ type: "look" }); } },
};
Object.assign(world, window);
const size = () => { const { width, height } = Dimensions.get("window"); Object.assign(world, { innerWidth: width, innerHeight: height, scrollY: 0 }); };
size();
Dimensions.addEventListener("change", size);
/** Asked by app/index.tsx, which knows the style sheets' own conditions. */
export const media = { meets: (_: string): boolean => false };
world.matchMedia = (query: string) => ({ get matches() { return /reduced-motion/.test(query) ? calm : /hover: hover|pointer: fine|standalone/.test(query) ? false : media.meets(query); }, addEventListener() {}, removeEventListener() {} });
/** How far the page is moved: app/index.tsx has it. */
export const scrolls = { to: (_: number) => {} };
world.scrollTo = (_: number, y: number) => scrolls.to(y);
world.Image = class { set src(to: string) { void Image.prefetch(to.startsWith("/") ? SITE + to : to).catch(() => {}); } };
/** Of what the style sheets' own words can't say, a page asks itself: a field on a phone is as high as what is written in it. */
world.CSS ??= { supports: (what: string, how?: string) => /field-sizing/.test(`${what} ${how}`) };
// Chance, from the phone's own source of it: of each name only the 12 bytes that hold nothing else.
world.crypto ??= { randomUUID: () => uuid.v4(), getRandomValues: (all: Uint8Array) => { for (let i = 0; i < all.length; i += 12) { const hex = uuid.v4().replace(/-/g, ""); for (let j = 0; j < 12 && i + j < all.length; j++) all[i + j] = parseInt((hex.slice(0, 12) + hex.slice(20)).slice(j * 2, j * 2 + 2), 16); } return all; } };
world.DOMException ??= class extends Error { constructor(text = "", name = "Error") { super(text); this.name = name; } };
world.DOMPoint ??= class { constructor(readonly x = 0, readonly y = 0) {} matrixTransform(by: Matrix) { return by.of(this.x, this.y); } };
for (const name of ["IntersectionObserver", "ResizeObserver"]) world[name] ??= class { observe() {} disconnect() {} };
world.requestIdleCallback ??= (then: () => void) => setTimeout(then, 1);

// What a form holds, for whoever asks for it by the form: `new FormData(form)`. Any other is the phone's own.
const Data = globalThis.FormData;
world.FormData = function (form?: { does?: { fields?: Map<string, string> } }) { const fields = form?.does?.fields; return fields ? { get: (name: string) => fields.get(name) ?? null, [Symbol.iterator]: () => fields[Symbol.iterator]() } : new Data(); };

// The phone's engine knows no names of countries: those of the maps are in the app, in both languages. Of a language's tag only the country is asked.
const COUNTRIES = require("./.made/countries.json") as Record<string, Record<string, string>>;
word(Intl, {
  DisplayNames: class { private all: Record<string, string>; constructor([lang]: string[]) { this.all = COUNTRIES[lang!] ?? {}; } of(code: string) { return this.all[code] ?? code; } } as never,
  Locale: class { region: string | undefined; constructor(tag: string) { this.region = /-([A-Z]{2})\b/.exec(tag)?.[1]; } maximize() { return this; } } as never,
});

const HOW = { light: Haptics.ImpactFeedbackStyle.Light, medium: Haptics.ImpactFeedbackStyle.Medium, heavy: Haptics.ImpactFeedbackStyle.Heavy }, stroke = (how: Stroke["how"]) => void Haptics.impactAsync(HOW[how]).catch(() => {});
let strokes: ReturnType<typeof setTimeout>[] = [];
const beat = (ms: number | number[]) => {
  if (Array.isArray(ms) && Platform.OS === "android") return Vibration.vibrate([0, ...ms]), true;
  for (const one of strokes.splice(0)) clearTimeout(one); // as in a browser, a new one takes the place of what still trembles
  if (Array.isArray(ms)) strokes = strokesOf(ms).map(({ at, how }) => setTimeout(stroke, at, how));
  else stroke(ms > 40 ? "medium" : "light");
  return true;
};
const words = Intl.DateTimeFormat().resolvedOptions().locale;
Object.defineProperty(world, "navigator", { configurable: true, value: {
  userAgent: `Mozilla/5.0 (${Platform.OS === "ios" ? `iPhone; CPU iPhone OS ${String(Platform.Version).replace(".", "_")} like Mac OS X` : `Linux; Android ${Platform.Version}`}) BibleQuizApp/2.0`, product: "ReactNative", languages: [words], language: words, onLine: true, maxTouchPoints: 5, vibrate: beat,
  clipboard: { writeText: (text: string) => Clipboard.setStringAsync(text) },
  share: ({ text, url, title }: { text?: string; url?: string; title?: string }) => Share.share({ message: [text, Platform.OS === "ios" ? undefined : url].filter(Boolean).join(" ") || url || "", ...(Platform.OS === "ios" && { url }), title }).then(({ action }) => { if (action === Share.dismissedAction) throw new DOMException("", "AbortError"); }),
  canShare: () => true,
  wakeLock: { request: async () => { await activateKeepAwakeAsync("game"); return { released: false, release: async () => deactivateKeepAwake("game") }; } },
} });

// What a page asks of its own site goes to our site, and says that it comes from there. The phone keeps the sign-in as a browser does.
const ask = globalThis.fetch;
world.fetch = (what: string | URL | Request, how: RequestInit = {}) => {
  const url = typeof what === "string" && what.startsWith("/") ? SITE + what : what;
  return typeof url === "string" && url.startsWith(SITE) ? ask(url, { ...how, headers: { ...(how.headers as Record<string, string>), origin: SITE, "user-agent": world.navigator.userAgent } }) : ask(url as string, how);
};
