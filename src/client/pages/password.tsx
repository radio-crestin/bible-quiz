import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Failed, call, loadMe, wordsOf } from "../api";
import { store } from "../store";
import { TopBar } from "../ui";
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
  const [sent, setSent] = useState("");
  const { busy, failed, send } = useSend({ invalid: t.badEmail });
  if (sent) return (
    <Sheet key="sent" title={t.forgotSent}>
      <div role="status"><p>{t.forgotSentTo}</p><p class="sent">{sent}</p></div>
      <p>{t.forgotSentHint}</p>
      <a class="btn emerald big" href="/login">{t.signIn}</a>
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
      <a class="link forgot" href="/login">{t.signIn}</a>
    </Sheet>
  );
}

/** Where the email's link leads. Its key is after the #, so that no server's log and no other site sees it. */
export function NewPassword() {
  const [state, setState] = useState<"asks" | "done" | "over">(location.hash.length > 1 ? "asks" : "over");
  const { busy, failed, send } = useSend({});
  const save = (newPassword: string) => send(async () => {
    try {
      await call("POST", "/api/auth/reset-password", { newPassword, token: location.hash.slice(1) });
    } catch (e) {
      if (!(e instanceof Failed) || !["INVALID_TOKEN", "USER_NOT_FOUND"].includes(e.fault)) throw e;
      return setState("over");
    }
    setState("done");
    await loadMe(); // this browser is signed out as well
  });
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
