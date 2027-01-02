import { options } from "preact";
import { useEffect } from "preact/hooks";
import { addressIn, pageOf } from "../shared/address";
import { FROM_APP } from "../shared/app";
import { store } from "./store";
import { lang } from "./words";

/** In the app from a store: app/. */
export const inStoreApp = FROM_APP.test(navigator.userAgent);
/** Opened as an app, from its own icon: there, no browser button goes back. */
export const inApp = inStoreApp || matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** The page that is open. The site knows its pages by this, without a language: "/panel" is also what is open at /en/panel. */
const here = () => pageOf(location.pathname).replace(/\/+$/, "") || "/";
/** A page's address in the language the site speaks now. */
export const address = (page: string) => addressIn(lang.value, page);
/** The page over this one: where Back goes for who came straight here. */
const above = (page: string) => (/^\/(panel|admin\/quizzes)\/./.test(page) ? page.slice(0, page.lastIndexOf("/")) : /^\/admin\/./.test(page) ? "/admin" : /^\/quizzes\/./.test(page) ? "/quizzes" : "/");
export const path = store(here());

/** The address says the language of the page: after another was chosen, and where a step back leads to a page that was open in the one before. The page stays as it is. */
function fit() {
  const to = address(location.pathname) + location.search.replace(/^\?app=\w+$/, ""); // how the installed app opens: words.ts
  if (to !== location.pathname + location.search) history.replaceState(history.state, "", to + location.hash);
}
fit();

// Every link to a page of the site is written without a language, and is drawn with the one the site speaks: also a new tab opens in it.
const before = options.vnode;
options.vnode = (node) => {
  const props = node.props as { href?: unknown };
  if (node.type === "a" && typeof props.href === "string" && /^\/(?![/.]|api\/|[^?#]*\.)/.test(props.href)) props.href = address(props.href);
  before?.(node);
};

/**
 * Where this entry of the browser's history stands. `depth`: how many of this site's pages are before it.
 * `held`: how many steps lie on top of the page itself, one for each open window, so that going back closes that first.
 */
interface Place { depth: number; held: number }
const place = (): Place => ({ depth: 0, held: 0, ...history.state });
/** Each open window: what a step back does to it. `over`: it has closed by itself, and its step is still to be taken off. */
interface Hold { then: () => void | false; over: boolean }
const holds: Hold[] = [];

// One step at a time: the browser goes back in its own time, and says when it has.
let turn: Promise<void> = Promise.resolve();
const inTurn = (step: () => void | Promise<void>) => void (turn = turn.then(step).catch(console.error));
let arrived: (() => void) | null = null;
const goBack = (steps: number) =>
  steps > 0 ? new Promise<void>((done) => {
    arrived = () => (fit(), done());
    history.go(-steps);
    setTimeout(done, 1000); // it always comes; but nothing may wait for ever
  }).finally(() => (arrived = null)) : Promise.resolve();

addEventListener("popstate", () => {
  if (arrived) return arrived();
  // The person went back, or forward: by the browser's button, the phone's, or a swipe.
  fit();
  const { held } = place();
  let missed = false;
  while (holds.length > held) {
    const { then, over } = holds.pop()!;
    missed = over || then() === false;
  }
  if (missed) return history.back(); // pressed just as a window closed: it took off that window's step, and the page is still to be left
  if (held > holds.length) inTurn(() => goBack(held - holds.length)); // forward, into a window that is closed
  path.set(here());
});

lang.watch(() => inTurn(fit));

/** How often somebody went to a page, also to the one they are on: what stood in its place is over then. */
export const went = store(0);
export function go(page: string, { replace = false } = {}) {
  inTurn(async () => {
    const { depth, held } = place(), left = scrollY;
    holds.length = 0;
    await goBack(held);
    const to = address(page);
    const same = to === location.pathname + location.search;
    if (!replace && !same) history.replaceState({ ...history.state, left }, "");
    history[replace || same ? "replaceState" : "pushState"]({ depth: replace || same ? depth : depth + 1, held: 0 }, "", to);
    path.set(here());
    went.set(went.value + 1);
    scrollTo(0, 0);
  });
}

/** Out of a game, to the first page. It takes the game's place, so that a step back does not lead into the game again. */
export const goHome = () => go("/", { replace: true });

/** To the page the person came from, or to the one above it: never out of the site. */
export function back() {
  inTurn(async () => {
    const { depth, held } = place();
    holds.length = 0;
    await goBack(held + (depth ? 1 : 0));
    if (!depth) history.replaceState({ depth: 0, held: 0 }, "", address(above(here())));
    path.set(here());
  });
}

/** Until it is let go, the next step back does this instead of leaving the page. `then` says false when there was nothing left to do. */
export function hold(then: () => void | false): () => void {
  const mine: Hold = { then, over: false };
  inTurn(() => {
    holds.push(mine);
    const { depth, held } = place();
    history.pushState({ depth, held: held + 1 }, "");
  });
  return () => {
    mine.over = true;
    inTurn(() => {
      const at = holds.indexOf(mine);
      if (at < 0) return; // gone back over, or the page was left
      holds.splice(at, 1);
      return goBack(1);
    });
  };
}
/** Does it once the browser has taken all the steps it was asked to: each one brings back how far the page was scrolled there. */
export const onceSettled = (then: () => void) => inTurn(() => void requestAnimationFrame(() => requestAnimationFrame(then)));
export const useHold = (on: boolean, then: () => void) => useEffect(() => (on ? hold(then) : undefined), [on]);

if (history.state === null && inApp && here() !== "/" && !here().startsWith("/screen/")) {
  // The app was opened by a link to one of its pages: the phone's own way back goes through the pages above it, too.
  const pages = [here()];
  while (pages[0] !== "/") pages.unshift(above(pages[0]!));
  const link = location.href;
  pages.forEach((page, depth) => history[depth ? "pushState" : "replaceState"]({ depth, held: 0 }, "", depth === pages.length - 1 ? link : address(page)));
}
inTurn(() => goBack(place().held)); // loaded again with a window open: the window is closed now

/** A long page that is asked for again is empty when the browser goes back to it, so it can't put the person where they were. The page does it itself, once it is drawn. */
export function toWhereLeft(): boolean {
  const { left, ...rest } = history.state ?? {};
  if (!left) return false;
  history.replaceState(rest, "");
  scrollTo(0, left);
  return true;
}
/** To a place in the page that is open: "#ip". Whoever goes on with the keyboard goes on from there. */
export function toPlace(hash: string) {
  const there = hash.length > 1 && document.getElementById(hash.slice(1));
  if (!there) return;
  there.scrollIntoView();
  there.focus({ preventScroll: true });
}

// Links to this site's own pages change the page without loading it again.
document.addEventListener("click", (e) => {
  const link = (e.target as Element).closest?.("a");
  if (!link || link.target || link.origin !== location.origin || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (link.hasAttribute("download") || link.pathname.startsWith("/api/")) return;
  e.preventDefault();
  if (link.hash && link.pathname + link.search === location.pathname + location.search) {
    history.replaceState(history.state, "", link.hash); // not a step of its own: the way back leaves the page
    return toPlace(link.hash);
  }
  go(link.pathname + link.search + link.hash); // the page that opens goes to its place itself, once it is drawn: toPlace
});
