/** The few things that the website takes from Preact itself, and not from its hooks: in the app these are React's. */
import type { ReactNode } from "react";
export { Fragment, createContext, createElement as h } from "react";
/** Where Preact lets a page look at each element as it is made: route.ts writes links in the page's language there. Here app/follow.ts does. */
export const options: Record<string, unknown> = {};
/** What a press draws beside the page, as the window for a code (src/client/code.tsx): each in the place that was made for it. app/index.tsx has them. */
export const beside = { all: new Map<object, ReactNode>(), news: () => {} };
export function render(what: unknown, place: object) {
  if (what === null) beside.all.delete(place);
  else beside.all.set(place, what as ReactNode);
  beside.news();
}
