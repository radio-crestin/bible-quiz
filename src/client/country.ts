import { type Country, countryFor } from "../shared/battle";
import { call } from "./api";
import { store, useStore } from "./store";
import { lang, t } from "./words";

/** The country whose map a battle begins with, and the one they chose last, kept in this browser. */
const KEPT = "bq:country";
const kept = store<string | null>(null), where = store<string | null | undefined>(undefined);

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
