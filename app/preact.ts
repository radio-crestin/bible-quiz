/** The few things that the website takes from Preact itself, and not from its hooks: in the app these are React's. */
export { Fragment, createContext, createElement as h } from "react";
/** Where Preact lets a page look at each element as it is made: route.ts writes links in the page's language there. Here app/follow.ts does. */
export const options: Record<string, unknown> = {};
