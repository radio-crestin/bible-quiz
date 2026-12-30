import type { AdminSite } from "../worker/admin";
import { call } from "./api";
import { store } from "./store";

/**
 * Which domain the admin pages show, for the one who looks after them all; null: the one that is open. It stays for as long as this tab does.
 * Nobody else has more than their own, and the server says so whatever is asked here: src/worker/index.ts.
 */
const KEY = "bq:domain";
export const domain = store<string | null>(sessionStorage.getItem(KEY));
/** Every domain, once it was asked for. */
export const domains = store<AdminSite[] | null>(null);

export function lookAt(site: AdminSite) {
  if (site.main) sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, site.site);
  domain.set(site.main ? null : site.site);
}
export async function loadDomains() {
  const all = await call<AdminSite[]>("GET", "/api/admin/sites");
  domains.set(all);
  const main = all.find((s) => s.main);
  if (domain.value && main && !all.some((s) => s.site === domain.value)) lookAt(main); // it is not one of ours any more
}

/** What the admin pages ask for, about that domain. */
export const ofDomain = (path: string, site = domain.value) => (site ? `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ site })}` : path);
/** A page of another domain, which only opens there. */
export const pageOn = (site: string, page: string) => `${location.protocol}//${site}${page}`;
