import type { AdminSite } from "../worker/admin";
import { call, me } from "./api";
import { store } from "./store";

/**
 * Which domain the admin pages show, for the one who looks after them all; null: the one that is open. It stays for as long as this tab does, and is in the addresses of these pages,
 * so that a link opened in another tab shows the same. Nobody else has more than their own, whatever this tab or a link says: `shown`, and the server (src/worker/index.ts).
 */
const KEY = "bq:domain";
const named = () => (/\/admin(\/|$)/.test(location.pathname) ? new URLSearchParams(location.search).get("site") : null);
export const domain = store<string | null>(named() ?? sessionStorage.getItem(KEY));
if (domain.value) sessionStorage.setItem(KEY, domain.value);
export const shown = () => (me.value?.all ? domain.value : null);
/** Every domain, once it was asked for. */
export const domains = store<AdminSite[] | null>(null);

export function lookAt(site: AdminSite) {
  if (site.main) sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, site.site);
  const asked = new URLSearchParams(location.search);
  asked.delete("site");
  if (!site.main) asked.set("site", site.site);
  history.replaceState(history.state, "", `${location.pathname}${asked.size ? `?${asked}` : ""}`);
  domain.set(site.main ? null : site.site);
}
export async function loadDomains() {
  const all = await call<AdminSite[]>("GET", "/api/admin/sites");
  domains.set(all);
  const main = all.find((s) => s.main);
  if (domain.value && main && !all.some((s) => !s.main && s.site === domain.value)) lookAt(main); // it is not one of ours any more
}

/** What the admin pages ask for, and where they lead, about that domain. */
export const ofDomain = (path: string, site = shown()) => (site ? `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ site })}` : path);
/** A page of another domain, which only opens there. */
export const pageOn = (site: string, page: string) => `${location.protocol}//${site}${page}`;
