import { useEffect, useState } from "preact/hooks";
import { LIMITS } from "../../shared/limits";
import type { WarmUp as Kept } from "../../shared/warm-up";
import { Failed, call, wordsOf } from "../api";
import { ofDomain } from "../domain";
import { useStore } from "../store";
import { Loading, Switch } from "../ui";
import { WarmList } from "../warm-list";
import { lang } from "../words";
import { a } from "../words-admin";
import { fill } from "../words-look";

const PATH = "/api/admin/warm-up";

/** The domain's own warm-up questions, and whether they are used. Each change is kept at once. */
export function WarmUp() {
  useStore(lang);
  const [kept, setKept] = useState<Kept | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const load = () => call<Kept>("GET", ofDomain(PATH)).then(setKept, (e) => setFailed(wordsOf(e)));
  useEffect(() => void load(), []);
  if (!kept) return failed ? <p class="error" role="alert">{failed}</p> : <Loading />;
  /** Why it was not kept, or nothing. Changed in another window meanwhile: what is there now is shown instead. */
  const save = async (now: Partial<Kept>) => {
    if (busy) return "";
    setBusy(true);
    setFailed("");
    try {
      setKept(await call<Kept>("PUT", ofDomain(PATH), { ...kept, ...now }));
      return "";
    } catch (e) {
      const stale = e instanceof Failed && e.fault === "changed", why = stale ? a.warmUpMoved : wordsOf(e);
      if (stale) await load();
      return why;
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <section class="card warm-up-card">
        <h2>{a.warmUpTitle}</h2>
        <p>{fill(a.warmUpWhat, { n: LIMITS.warmUp })}</p>
        {kept.questions.length > 0 ? <Switch on={kept.on} title={a.warmUpOn} hint={kept.on ? a.warmUpIsOn : a.warmUpIsOff} onChange={(on) => void save({ on }).then(setFailed)} /> : <p class="quiet-note">{a.warmUpNone}</p>}
      </section>
      {failed && <p class="error" role="alert">{failed}</p>}
      <WarmList questions={kept.questions} most={LIMITS.warmUpSet} busy={busy} keep={(questions) => save({ questions })} />
    </>
  );
}
