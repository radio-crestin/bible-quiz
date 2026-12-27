import { useEffect, useState } from "preact/hooks";
import { Failed, call, loadMe, wordsOf } from "../api";
import { Logo } from "../art";
import { go } from "../route";
import { TopBar } from "../ui";
import { t } from "../words";

/** Sign-in and sign-up. Claude sends people here too: then `location.search` is its signed request, given back as it came. */
export function Login({ stay = false }: { stay?: boolean }) {
  const asked = !stay && new URLSearchParams(location.search).has("sig") ? location.search.slice(1) : undefined;
  const [isNew, setNew] = useState(false);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (form: HTMLFormElement) => {
    const { name, email, password } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setFailed("");
    try {
      const body = { email, password, ...(isNew && { name }), ...(asked && { oauth_query: asked }) };
      const answer = await call<{ url?: string }>("POST", isNew ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email", body);
      if (asked && answer.url) return void location.assign(answer.url);
      await loadMe();
      setBusy(false);
      if (!stay) go("/panel", { replace: true });
    } catch (e) {
      const fault = e instanceof Failed ? e.fault : "";
      setFailed(fault === "INVALID_EMAIL_OR_PASSWORD" ? t.badSignIn : fault.startsWith("USER_ALREADY_EXISTS") ? t.emailTaken : wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar account={false} />
      <main class="notice">
        <form class="card account pop" key={String(isNew)} onSubmit={(e) => (e.preventDefault(), void send(e.currentTarget))}>
          <h1>{isNew ? t.signUp : t.signIn}</h1>
          <p class="fine">{t.accountWhy}</p>
          {isNew && <label>{t.name}<input name="name" autoComplete="name" required maxLength={60} autoFocus /></label>}
          <label>{t.email}<input name="email" type="email" autoComplete="email" required autoFocus={!isNew} /></label>
          <label>{t.password}<input name="password" type="password" autoComplete={isNew ? "new-password" : "current-password"} required minLength={8} maxLength={128} />{isNew && <small>{t.passwordHint}</small>}</label>
          <p class="error" role="alert">{failed}</p>
          <button type="submit" class="btn emerald big" disabled={busy}>{isNew ? t.signUp : t.signIn}</button>
          <button type="button" class="link" onClick={() => (setNew(!isNew), setFailed(""))}>{isNew ? t.haveAccount : t.noAccount}</button>
        </form>
      </main>
    </>
  );
}

/** Claude, or another assistant, asks to work on this person's quizzes. */
export function Consent() {
  const query = new URLSearchParams(location.search);
  const id = query.get("client_id") ?? "";
  const [name, setName] = useState("");
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  let to = "";
  try {
    to = new URL(query.get("redirect_uri") ?? "").host;
  } catch {
    // Left empty: the server refuses such a request anyway.
  }
  useEffect(() => {
    call<{ client_name?: string }>("GET", `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(id)}`).then((c) => setName(c.client_name || id), (e) => setFailed(wordsOf(e)));
  }, [id]);
  const answer = async (accept: boolean) => {
    setBusy(true);
    try {
      const { url } = await call<{ url: string }>("POST", "/api/auth/oauth2/consent", { accept, oauth_query: location.search.slice(1) });
      location.assign(url);
    } catch (e) {
      setFailed(wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <main class="notice">
      <div class="card account pop">
        <Logo />
        <h1>{t.consentTitle}</h1>
        <p><strong>{name}</strong> {t.consentBody}</p>
        <p class="fine">{t.consentGoes} <strong>{to}</strong></p>
        <p class="fine">{t.consentCare}</p>
        <p class="error" role="alert">{failed}</p>
        <div class="row">
          <button type="button" class="btn quiet" disabled={busy || !name} onClick={() => answer(false)}>{t.deny}</button>
          <button type="button" class="btn emerald" disabled={busy || !name} onClick={() => answer(true)}>{t.allow}</button>
        </div>
      </div>
    </main>
  );
}
