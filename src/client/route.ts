import { store } from "./store";

const here = () => location.pathname.replace(/\/+$/, "") || "/";
export const path = store(here());

export function go(to: string, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"](null, "", to);
  path.set(here());
  scrollTo(0, 0);
}

addEventListener("popstate", () => path.set(here()));
// Links to this site's own pages change the page without loading it again.
document.addEventListener("click", (e) => {
  const link = (e.target as Element).closest?.("a");
  if (!link || link.target || link.origin !== location.origin || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (link.hasAttribute("download") || link.pathname.startsWith("/api/")) return;
  e.preventDefault();
  go(link.pathname + link.search);
});
