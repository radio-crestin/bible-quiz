import type { MiddlewareHandler } from "hono";

/**
 * At the site where versions are tried (TRIAL_OF in src/settings.ts): nothing it answers may be listed by a search, and each page knows what it is a trial of, which the browser shows (base.css, trial.tsx).
 * A search has to read a page to learn that it may not list it, so robots.txt keeps none out.
 */
export const onTrial: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  await next();
  const { TRIAL_OF } = c.env;
  if (!TRIAL_OF) return;
  c.res.headers.set("x-robots-tag", "noindex, nofollow");
  if (c.res.headers.get("content-type")?.startsWith("text/html")) c.res = new HTMLRewriter().on("html", { element: (e) => void e.setAttribute("data-trial", TRIAL_OF) }).transform(c.res);
};
