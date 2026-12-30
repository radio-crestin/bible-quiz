import { useEffect, useState } from "preact/hooks";
import type { AdminOwner, AdminSite } from "../../worker/admin";
import { call, wordsOf } from "../api";
import { domain, domains, loadDomains, lookAt, ofDomain, pageOn } from "../domain";
import { CopyLink, useAct } from "../online";
import { address, go } from "../route";
import { useStore } from "../store";
import { Ask, Icon, Loading } from "../ui";
import { counted, t } from "../words";
import { a } from "../words-admin";
import { fill } from "../words-look";

/** Which of the domains the other pages here show, and the way to all of them. `here`: that one is open. */
export function DomainChoice({ here }: { here: boolean }) {
  const all = useStore(domains), now = useStore(domain);
  useEffect(() => void loadDomains().catch(() => {}), []); // without it, the open one is shown, as for everybody else
  if (!all) return null;
  return (
    <div class="domain-choice">
      <label>
        <Icon name="globe" /><span class="spoken">{a.domain}</span>
        <select value={now ?? all.find((s) => s.main)?.site} onChange={(e) => (lookAt(all.find((s) => s.site === e.currentTarget.value)!), here && go("/admin"))}>
          {all.map((s) => <option key={s.site} value={s.site}>{s.site}{s.totals.waiting ? ` (${s.totals.waiting})` : ""}</option>)}
        </select>
      </label>
      <a href="/admin/domains" aria-current={here ? "page" : undefined}>{a.domains}</a>
    </div>
  );
}

/** Every domain, how it does, and who looks after it. Only for the one who has them all. */
export function Domains() {
  const all = useStore(domains);
  const [failed, setFailed] = useState("");
  const load = () => void loadDomains().then(() => setFailed(""), (e) => setFailed(wordsOf(e)));
  useEffect(load, []);
  const trouble = failed && <p class="error" role="alert">{failed} <button type="button" class="link" onClick={load}>{t.again}</button></p>;
  if (!all) return trouble || <Loading />;
  return <>{trouble}<p>{a.domainsHint}</p>{all.map((s) => <One key={s.site} site={s} />)}</>;
}

function One({ site: s }: { site: AdminSite }) {
  const { totals } = s;
  return (
    <section class="card domain" aria-labelledby={s.site}>
      <header>
        <h2 id={s.site}><a href={pageOn(s.site, address("/"))} target="_blank">{s.site}</a></h2>
        {s.main && <span class="state-tag public">{a.mainDomain}</span>}
      </header>
      <p class="fine">{[counted(totals.people, "account"), counted(totals.quizzes, "quiz"), counted(totals.games, "game")].join(" · ")}</p>
      <p class="fine">{s.sender ? <>{a.emailsFrom} <b class="email">{s.sender}</b></> : a.noEmails}</p>
      <div class="row">
        <button type="button" class="btn small quiet" onClick={() => (lookAt(s), go("/admin"))}>{a.lookAtIt}</button>
        {totals.waiting > 0 && <button type="button" class="btn small" onClick={() => (lookAt(s), go("/admin/quizzes?show=waiting"))}>{a.waiting} <b class="count">{totals.waiting}</b></button>}
      </div>
      <Owners site={s} />
    </section>
  );
}

const STATE = { proven: "ownerProven", unproven: "ownerUnproven", none: "ownerNone" } as const;
function Owners({ site: s }: { site: AdminSite }) {
  const { act, busy, failed } = useAct();
  const [email, setEmail] = useState("");
  const [leaves, setLeaves] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const send = (method: "POST" | "DELETE", who: string, words: string) => act(async () => {
    const owners = await call<AdminOwner[]>(method, ofDomain("/api/admin/owners", s.site), { email: who });
    domains.set(domains.value!.map((one) => (one.site === s.site ? { ...one, owners } : one)));
    if (method === "POST") setEmail("");
    setSaid(fill(words, { who }));
  });
  const waits = s.owners.some((o) => o.state !== "proven");
  return (
    <div class="owners">
      <h3>{a.owners}</h3>
      {s.owners.length ? (
        <ul class="ad-rows">
          {s.owners.map((o) => (
            <li key={o.email}>
              <span><strong>{o.name || o.email}</strong>{o.name && <small class="email">{o.email}</small>}<small class={o.state === "proven" ? "here" : ""}>{o.state === "proven" && <i />}{a[STATE[o.state]]}</small></span>
              <button type="button" class="round" disabled={busy} aria-label={fill(a.removeWho, { who: o.email })} title={a.remove} onClick={() => setLeaves(o.email)}><Icon name="trash" /></button>
            </li>
          ))}
        </ul>
      ) : <p class="quiet-note">{a.noOwners}</p>}
      <form class="add-owner" onSubmit={(e) => (e.preventDefault(), void send("POST", email.trim().toLowerCase(), a.ownerAdded))}>
        <label>{a.ownerEmail}<input type="email" required maxLength={254} autoComplete="off" inputMode="email" value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></label>
        <button type="submit" class="btn" disabled={busy}><Icon name="plus" />{a.addOwner}</button>
      </form>
      {failed && <p class="error" role="alert">{failed}</p>}
      <p class="fine" role="status">{said}</p>
      {waits && <p class="fine next-step">{a.ownerHow} <CopyLink text={pageOn(s.site, "/login")} label={t.copyLink} /></p>}
      {leaves && <Ask question={fill(a.removeAsk, { who: leaves, site: s.site })} yes={a.remove} onYes={() => void send("DELETE", leaves, a.ownerRemoved)} onClose={() => setLeaves(null)}><p>{a.removeHint}</p></Ask>}
    </div>
  );
}
