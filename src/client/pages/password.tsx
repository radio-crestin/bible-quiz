import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Failed, call, loadMe, wordsOf } from "../api";
import { store } from "../store";
import { Loading, TopBar } from "../ui";
import { lang, t } from "../words";

/** The email typed on one of these pages or at sign-in, so that nobody types it twice. */
export const typed = store("");

/** What happens after a press: one at a time, and what went wrong in words. */
function useSend(words: Record<string, string>) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const send = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setFailed("");
    await what().catch((e) => setFailed((e instanceof Failed && words[e.fault]) || wordsOf(e)));
    setBusy(false);
  };
  return { busy, failed, send };
}

const Sheet = ({ title, children, onSend }: { title: string; children: ComponentChildren; onSend?: (form: FormData) => void }) => (
  <>
    <TopBar account={false} />
    <main class="notice">
      <form class="card account pop" onSubmit={(e) => (e.preventDefault(), onSend?.(new FormData(e.currentTarget)))}><h1>{title}</h1>{children}</form>
    </main>
  </>
);

/** Asks for an email with a link. It never says whether the address has an account: the server doesn't tell. */
export function Forgot() {
  const [signIn] = useState(`/login${location.search}`); // whom an assistant sent to sign in goes back to its request
  const [sent, setSent] = useState("");
  const { busy, failed, send } = useSend({ invalid: t.badEmail });
  if (sent) return (
    <Sheet key="sent" title={t.forgotSent}>
      <div role="status"><p>{t.forgotSentTo}</p><p class="sent">{sent}</p></div>
      <p>{t.forgotSentHint}</p>
      {signIn !== "/login" && <p>{t.forgotThenBack}</p>}
      <a class="btn emerald big" href={signIn}>{t.signIn}</a>
      <button type="button" class="link" onClick={() => setSent("")}>{t.forgotOther}</button>
    </Sheet>
  );
  return (
    <Sheet key="ask" title={t.forgotTitle} onSend={(form) => {
      const email = String(form.get("email")).trim();
      typed.set(email);
      void send(() => call("POST", "/api/forgot", { email, lang: lang.value }).then(() => setSent(email)));
    }}>
      <p>{t.forgotWhy}</p>
      <label>{t.email}<input name="email" type="email" autoComplete="email" required autoFocus defaultValue={typed.value} /></label>
      <p class="error" role="alert">{failed}</p>
      <button type="submit" class="btn emerald big" disabled={busy}>{t.forgotSend}</button>
      <a class="link forgot" href={signIn}>{t.signIn}</a>
    </Sheet>
  );
}

/** Where the email's link leads. Its key is after the #, so that no server's log and no other site sees it. */
export function NewPassword() {
  const [key, setKey] = useState(location.hash.slice(1));
  useEffect(() => { // a newer link opened in the same tab changes only what is after the #
    const changed = () => setKey(location.hash.slice(1));
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  return <Choose key={key} token={key} />;
}

function Choose({ token }: { token: string }) {
  const [state, setState] = useState<"opens" | "asks" | "done" | "over">(token ? "opens" : "over");
  useEffect(() => { // no answer, no matter: the server looks again when the password is sent
    if (token) call<{ works: boolean }>("POST", "/api/forgot/link", { token }).then(({ works }) => setState(works ? "asks" : "over"), () => setState("asks"));
  }, []);
  const { busy, failed, send } = useSend({});
  const save = (newPassword: string) => send(async () => {
    try {
      await call("POST", "/api/auth/reset-password", { newPassword, token });
    } catch (e) {
      if (!(e instanceof Failed) || !["INVALID_TOKEN", "USER_NOT_FOUND"].includes(e.fault)) throw e;
      return setState("over");
    }
    setState("done");
    await loadMe(); // this browser is signed out as well
  });
  if (state === "opens") return <><TopBar account={false} /><Loading /></>;
  if (state === "over") return <Sheet key="over" title={t.linkOver}><p>{t.linkOverWhy}</p><a class="btn emerald big" href="/forgot">{t.linkAgain}</a></Sheet>;
  if (state === "done") return <Sheet key="done" title={t.newPasswordDone}><p role="status">{t.newPasswordNow}</p><a class="btn emerald big" href="/login">{t.signIn}</a></Sheet>;
  return (
    <Sheet key="asks" title={t.forgotTitle} onSend={(form) => void save(String(form.get("password")))}>
      <label>{t.newPassword}<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} autoFocus /><small>{t.passwordHint}</small></label>
      <p class="fine">{t.newPasswordWhy}</p>
      <p class="error" role="alert">{failed}</p>
      <button type="submit" class="btn emerald big" disabled={busy}>{t.newPasswordSave}</button>
    </Sheet>
  );
}
