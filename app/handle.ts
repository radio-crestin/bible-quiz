/**
 * What the website's code holds of an element it has drawn: where it is, what is in it, and how to move it. A few words of a browser's own, no more than the code uses.
 * The parts know each other by this, so what a style sheet asks of what is in an element (`:has()`) is answered from here as well.
 */
import { type Part, partsOf, split } from "./css";
import { type Node, type Play, meets } from "./look";

const known = new Map<string, Part[][]>();
const asked = (selector: string) => known.get(selector) ?? known.set(selector, split(selector.replace(/\[open\]/g, ""), /,/).map(partsOf)).get(selector)!;

/** From one measure to another: so many times as large, and moved. */
export class Matrix {
  constructor(readonly a: number, readonly e: number, readonly f: number) {}
  inverse() { return new Matrix(1 / this.a, -this.e / this.a, -this.f / this.a); }
  of(x: number, y: number) { return { x: this.a * x + this.e, y: this.a * y + this.f }; }
}

export class Handle {
  readonly kids = new Set<Handle>();
  /** The part of the phone itself, once it is there. */
  native: any = null;
  node: Node | null = null;
  text = "";
  /** What code says about its look, after all style sheets. */
  readonly own: Record<string, string> = {};
  play: Moving | null = null;
  /** Things that code put into it: the coins that fly to the points. */
  made: Made[] = [];
  /** What its children that are no elements themselves turned out to be (app/elements.tsx). */
  readonly slots = new Map<string | number, any>();
  /** Another way to do something, where the part has one: a field's own focus. */
  does: Record<string, any> = {};
  constructor(readonly up: Handle | null, readonly draw: () => void) {}

  get tagName() { return this.node?.tag.toUpperCase() ?? ""; }
  get isConnected() { return this.native !== null; }
  get parentElement() { return this.up; }
  get children() { return [...this.kids]; }
  get firstElementChild(): Handle | null { return this.children[0] ?? null; }
  get classList() { return { contains: (name: string) => this.node?.classes.includes(name) ?? false, add() {}, remove() {}, toggle() {} }; }
  get value() { return this.does.value?.() ?? ""; }
  set value(_: string) {}
  matches(selector: string) { return this.node !== null && asked(selector).some((parts) => meets(this.node!, parts)); }
  closest(selector: string): Handle | null { for (let one: Handle | null = this; one; one = one.up) if (one.matches(selector)) return one; return null; }
  contains(other: Handle | null): boolean { for (let one = other; one; one = one.up) if (one === this) return true; return false; }
  querySelectorAll(selector: string): Handle[] {
    const found: Handle[] = [], parts = asked(selector), look = (one: Handle) => { for (const kid of one.kids) { if (kid.node && parts.some((all) => meets(kid.node!, all))) found.push(kid); look(kid); } };
    look(this);
    return found;
  }
  querySelector(selector: string): Handle | null { return this.querySelectorAll(selector)[0] ?? null; }

  getBoundingClientRect() { return this.native?.getBoundingClientRect?.() ?? { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }; }
  /** Of a drawing: from its own units to where it is on the screen. */
  getScreenCTM(): Matrix | null { return this.does.matrix?.() ?? null; }
  // Its own size, as in a browser: whatever makes it larger or smaller for a moment counts only above.
  get offsetWidth(): number { return this.native?.offsetWidth ?? 0; }
  get offsetHeight(): number { return this.native?.offsetHeight ?? 0; }
  get clientWidth(): number { return this.offsetWidth; }
  get clientHeight(): number { return this.offsetHeight; }
  get offsetTop(): number { return this.getBoundingClientRect().top - (this.up?.getBoundingClientRect().top ?? 0); }
  get scrollHeight(): number { return this.does.scrollHeight?.() ?? this.offsetHeight; }
  get scrollTop(): number { return this.does.scrollTop?.() ?? 0; }
  set scrollTop(y: number) { this.does.scrollTo?.(y); }
  scrollTo(_: number, y: number) { this.scrollTop = y; }
  scrollIntoView({ block = "start" }: { block?: "start" | "center" | "end" | "nearest" } = {}) { let top: Handle = this; while (top.up) top = top.up; top.does.show?.(this, block); }
  focus() { this.does.focus?.(); }
  blur() { this.does.blur?.(); }
  select() { this.does.select?.(); }
  click() { this.does.click?.(); }
  readonly style: any = new Proxy({ setProperty: (name: string, value: string) => this.say(name, value) } as Record<string, unknown>, {
    get: (it, name: string) => it[name] ?? this.own[name] ?? "",
    set: (_, name: string, value: unknown) => (this.say(name, String(value)), true),
  });
  private say(name: string, value: string) {
    if ((this.own[name] ?? "") === value) return;
    if (value === "") delete this.own[name];
    else this.own[name] = value;
    this.draw();
  }
  animate(frames: Record<string, unknown>[], how: number | { duration: number; delay?: number; easing?: string; fill?: string }): Moving {
    this.play = new Moving(frames, typeof how === "number" ? { duration: how } : how, () => this.draw(), () => { if (this.play && !this.play.stays) (this.play = null), this.draw(); });
    this.draw();
    return this.play;
  }
  appendChild(what: Made) {
    const one = what;
    one.goes = (gone) => { this.made = gone ? this.made.filter((other) => other !== one) : [...this.made, one]; this.draw(); };
    return one;
  }
  /** A video, first of all that is in it. */
  prepend(film: { shownIn(view: Made): void; drawn(): unknown }) {
    const one = new Made();
    one.view = () => film.drawn();
    this.appendChild(one).goes();
    film.shownIn(one);
  }
  replaceChildren() { if (this.made.length) (this.made = []), this.draw(); }
}

/** An element that code makes itself, puts somewhere and moves: it is drawn from its first movement on. */
export class Made {
  className = "";
  textContent = "";
  static count = 0;
  readonly key = `made${++Made.count}`;
  play: Moving | null = null;
  /** What it is, where it is no words. */
  view: (() => unknown) | null = null;
  goes: (gone?: boolean) => void = () => {};
  animate(frames: Record<string, unknown>[], how: { duration: number; delay?: number; easing?: string }): Moving {
    this.play = new Moving(frames, how, () => {}, () => {});
    this.goes();
    return this.play;
  }
  remove() { this.goes(true); }
}

/** A movement that code began. The phone's drawing thread carries it on by itself; here it is only told when it began, and that it waits. */
export class Moving {
  onfinish: (() => void) | null = null;
  private began = performance.now();
  private stands: number | null = null;
  private over = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** What app/look.ts makes of it, until something changes. */
  drawn: Play | null = null;
  constructor(readonly frames: Record<string, unknown>[], readonly how: { duration: number; delay?: number; easing?: string; fill?: string }, private draw: () => void, private done: () => void) { this.ends(); }
  get stays() { return this.how.fill === "both" || this.how.fill === "forwards"; }
  /** So long it is still to wait; or, below zero, so long it has been going. */
  get wait() { return this.stands !== null ? -this.stands : (this.how.delay ?? 0) + this.began - performance.now(); }
  get paused() { return this.stands !== null; }
  get playState() { return this.over ? "finished" : this.paused ? "paused" : "running"; }
  get startTime() { return this.stands === null ? this.began : null; }
  set startTime(at: number | null) { if (at === null) return; [this.began, this.stands, this.drawn] = [at, null, null]; this.ends(); this.draw(); }
  get currentTime() { return this.stands ?? performance.now() - this.began; }
  set currentTime(at: number | null) { if (this.stands === null) (this.began = performance.now() - (at ?? 0)), this.ends(); else this.stands = at ?? 0; this.drawn = null; this.draw(); }
  pause() { if (this.stands !== null) return; this.stands = this.currentTime; this.drawn = null; clearTimeout(this.timer); this.draw(); }
  cancel() { clearTimeout(this.timer); this.over = true; this.onfinish = null; }
  private ends() {
    clearTimeout(this.timer);
    this.over = false;
    this.timer = setTimeout(() => { this.over = true; this.onfinish?.(); this.done(); }, Math.max(0, this.how.duration + (this.how.delay ?? 0) + this.began - performance.now()));
  }
}

/** The whole page, once it is drawn: `document.querySelector` looks from here. */
export const page: { top: Handle | null; /** Where somebody writes now, which must stay in sight over the keyboard: `sees` moves the page so. */ near: Handle | null; sees(): void; /** What it shows is another now. */ news(): void; /** Who wants to know that it is longer now, or shorter, or moved. */ readonly moved: Set<() => void> } = { top: null, near: null, sees: () => {}, news: () => {}, moved: new Set() };
