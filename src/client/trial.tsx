import { lang, t } from "./words";

/** On the home page of the site where versions are tried: what it is, and where the real one is. The server says so in the page (src/worker/trial.ts); every other page has only the label of base.css. */
export function TrialNote() {
  void lang.value;
  const real = document.documentElement.dataset.trial;
  return real ? <p class="trial-note">{t.trialSite} <a href={real}>{new URL(real).host}</a></p> : null;
}
