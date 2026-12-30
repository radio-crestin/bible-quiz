import { useEffect } from "preact/hooks";
import { store } from "./store";

/** Opened as an app, from its own icon: there, no browser button goes back. */
export const inApp = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const here = () => location.pathname.replace(/\/+$/, "") || "/";
/** The page over this one: where Back goes for who came straight here. */
const above = (page: string) => (/^\/(panel|admin\/quizzes)\/./.test(page) ? page.slice(0, page.lastIndexOf("/")) : /^\/admin\/./.test(page) ? "/admin" : "/");
export const path = store(here());

/**
 * Where this entry of the browser's history stands. `depth`: how many of this site's pages are before it.
 * `held`: how many steps lie on top of the page itself, one for each open window, so that going back closes that first.
 */
interface Place { depth: number; held: number }
const place = (): Place => ({ depth: 0, held: 0, ...history.state });
const holds: (() => void)[] = [];

// One step at a time: the browser goes back in its own time, and says when it has.
let turn: Promise<void> = Promise.resolve();
const inTurn = (step: () => void | Promise<void>) => void (turn = turn.then(step).catch(console.error));
let arrived: (() => void) | null = null;
const goBack = (steps: number) =>
  steps > 0 ? new Promise<void>((done) => {
    arrived = done;
    history.go(-steps);
    setTimeout(done, 1000); // it always comes; but nothing may wait for ever
  }).finally(() => (arrived = null)) : Promise.resolve();

addEventListener("popstate", () => {
  if (arrived) return arrived();
  // The person went back, or forward: by the browser's button, the phone's, or a swipe.
  const { held } = place();
  while (holds.length > held) holds.pop()!();
  if (held > holds.length) inTurn(() => goBack(held - holds.length)); // forward, into a window that is closed
  path.set(here());
});

export function go(to: string, { replace = false } = {}) {
  inTurn(async () => {
    const { depth, held } = place();
    holds.length = 0;
    await goBack(held);
    const same = to === location.pathname + location.search;
    history[replace || same ? "replaceState" : "pushState"]({ depth: replace || same ? depth : depth + 1, held: 0 }, "", to);
    path.set(here());
    scrollTo(0, 0);
  });
}

/** To the page the person came from, or to the one above it: never out of the site. */
export function back() {
  inTurn(async () => {
    const { depth, held } = place();
    holds.length = 0;
    await goBack(held + (depth ? 1 : 0));
    if (!depth) history.replaceState({ depth: 0, held: 0 }, "", above(here()));
    path.set(here());
  });
}

/** Until it is let go, the next step back does this instead of leaving the page. */
export function hold(then: () => void): () => void {
  const mine = () => then();
  inTurn(() => {
    holds.push(mine);
    const { depth, held } = place();
    history.pushState({ depth, held: held + 1 }, "");
  });
  return () => inTurn(() => {
    const at = holds.indexOf(mine);
    if (at < 0) return; // gone back over, or the page was left
    holds.splice(at, 1);
    return goBack(1);
  });
}
export const useHold = (on: boolean, then: () => void) => useEffect(() => (on ? hold(then) : undefined), [on]);

if (history.state === null && inApp && here() !== "/" && !here().startsWith("/screen/")) {
  // The app was opened by a link to one of its pages: the phone's own way back goes through the pages above it, too.
  const pages = [here()];
  while (pages[0] !== "/") pages.unshift(above(pages[0]!));
  const link = location.href;
  pages.forEach((page, depth) => history[depth ? "pushState" : "replaceState"]({ depth, held: 0 }, "", depth === pages.length - 1 ? link : page));
}
inTurn(() => goBack(place().held)); // loaded again with a window open: the window is closed now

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
  go(link.pathname + link.search);
});
