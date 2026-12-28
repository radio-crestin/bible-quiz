import { useEffect, useState } from "preact/hooks";
import { Failed, type Viewer, call, me, signedOut, wordsOf } from "../api";
import { go } from "../route";
import { Dialog, Icon } from "../ui";
import { lang, t } from "../words";

const another = async (who: Viewer) => {
  const { name } = await call<{ name: string }>("POST", "/api/me/name", { lang: lang.value });
  me.set({ ...who, name });
};

/** Right after signing up: the site gives a nickname, so that nobody writes their own name. */
export function Nickname({ who, onDone }: { who: Viewer; onDone: () => void }) {
  const [failed, setFailed] = useState("");
  const roll = () => void (setFailed(""), another(who).catch((e) => setFailed(wordsOf(e))));
  useEffect(() => void (who.name || roll()), []);
  return (
    <main class="notice">
      <div class="card account pop">
        <h1>{t.nickname}</h1>
        <p>{t.nicknameWhy}</p>
        <p class="new-name" aria-live="polite"><strong key={who.name} class="pop">{who.name || "…"}</strong></p>
        <p class="error" role="alert">{failed}</p>
        <button type="button" class="btn quiet" onClick={roll}><Icon name="dice" />{t.otherName}</button>
        <button type="button" class="btn emerald big" disabled={!who.name} onClick={onDone}>{t.nicknameDone}</button>
      </div>
    </main>
  );
}

/** What the site knows about this person: to see, take away or delete. */
export function MyAccount({ who }: { who: Viewer }) {
  const [failed, setFailed] = useState("");
  const [leaving, setLeaving] = useState(false);
  return (
    <details class="card claude">
      <summary><Icon name="person" />{t.myAccount}</summary>
      <p>{t.email}: <b>{who.email}</b></p>
      <p class="my-name">{t.nickname2}: <b>{who.name}</b> <button type="button" class="btn small quiet" onClick={() => (setFailed(""), another(who).catch((e) => setFailed(wordsOf(e))))}><Icon name="dice" />{t.otherName}</button></p>
      {failed && <p class="error" role="alert">{failed}</p>}
      <div class="row">
        <a class="btn small quiet" href={`/api/me/data?of=${who.id}`} download={t.myDataFile}><Icon name="download" />{t.myData}</a>
        <button type="button" class="btn small quiet" onClick={() => setLeaving(true)}><Icon name="trash" />{t.deleteAccount}</button>
        <a class="link" href="/privacy">{t.privacy}</a>
      </div>
      {leaving && <DeleteAccount who={who} onClose={() => setLeaving(false)} />}
    </details>
  );
}

function DeleteAccount({ who, onClose }: { who: Viewer; onClose: () => void }) {
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (form: HTMLFormElement) => {
    setBusy(true);
    setFailed("");
    try {
      await call("POST", `/api/auth/delete-user?of=${who.id}`, Object.fromEntries(new FormData(form)));
      signedOut();
      go("/", { replace: true });
    } catch (e) {
      const fault = e instanceof Failed ? e.fault : "";
      setFailed(fault === "INVALID_PASSWORD" ? t.badPassword : fault === "SESSION_EXPIRED" ? t.signInAgain : fault === "OTHER_ACCOUNT" ? t.otherAccount : wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={onClose} label={t.deleteAccount}>
      <form class="account fields" onSubmit={(e) => (e.preventDefault(), void send(e.currentTarget))}>
        <h2>{t.deleteAccountAsk}</h2>
        <p>{t.deleteAccountWhat}</p>
        {who.password && <label>{t.password}<input name="password" type="password" autoComplete="current-password" required autoFocus /></label>}
        <p class="error" role="alert">{failed}</p>
        <div class="row end">
          <button type="button" class="btn quiet" onClick={onClose}>{t.cancel}</button>
          <button type="submit" class="btn ruby" disabled={busy}>{t.deleteForGood}</button>
        </div>
      </form>
    </Dialog>
  );
}
