import { type Country, isCountry } from "../shared/battle";
import type { Lang } from "../shared/text";
import { call } from "./api";
import { store, useStore } from "./store";
import { lang, t } from "./words";

/** Whose map a battle begins with: the one they chose last in this browser; in Romanian, Romania, or Moldova for whoever is there; else where Cloudflare sees them, or what their browser says of its region. A country without a map: the world. */
const KEPT = "bq:country";
const kept = store<string | null>(null), where = store<string | null | undefined>(undefined);

/** `said`: by Cloudflare, null or undefined where it says nothing. `region`: the browser's own. */
export function countryFor(chosen: string | null, language: Lang, said: string | null | undefined, region: string | undefined): Country {
  if (isCountry(chosen)) return chosen;
  if (language === "ro") return said === "MD" ? "MD" : "RO";
  const there = said ?? region;
  return isCountry(there) ? there : "world";
}
const region = () => {
  try {
    return new Intl.Locale(navigator.language).maximize().region;
  } catch {
    return undefined;
  }
};

export function useCountry(): Country {
  const chosen = useStore(kept) ?? localStorage.getItem(KEPT), said = useStore(where);
  if (said === undefined) {
    where.set(null);
    call<{ country: string | null }>("GET", "/api/where").then(({ country }) => where.set(country), () => {});
  }
  return countryFor(chosen, useStore(lang), said, region());
}
export function chooseCountry(country: Country) {
  localStorage.setItem(KEPT, country);
  kept.set(country);
}

export const countryName = (country: Country) => (country === "world" ? t.world : new Intl.DisplayNames([lang.value], { type: "region" }).of(country)!);
