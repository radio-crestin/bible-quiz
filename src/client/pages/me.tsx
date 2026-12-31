import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { isEbibliaSite } from "../../shared/limits";
import { nameOf } from "../../shared/names";
import { Failed, type Me, call, me, signedOut, wordsOf } from "../api";
import { setOnTop, useName, useOnTop } from "../mine";
import { useAct } from "../online";
import { go } from "../route";
import { Ask, Dialog, Icon, NameField, NameOnTop, Sheet, Switch } from "../ui";
import { t } from "../words";

/** The name of the account: right after signing up, and later for another one. */
function useNickname(who: Me, onDone: () => void) {
  const [typed, setTyped] = useName(who.name), top = useOnTop();
  const { act, busy, failed } = useAct();
  const name = nameOf(typed);
  const save = () => name && act(async () => {
    const { name: kept } = await call<{ name: string }>("POST", `/api/me/name?of=${who.id}`, { name, top }).catch((e) => { throw e instanceof Failed && e.fault === "changed" ? new Failed("account") : e; });
    me.set({ ...who, name: kept, ...(top && { topName: kept }) });
    onDone();
  });
  return { save, fields: <><NameField name={typed} onName={setTyped} wrong={failed} />{top && <NameOnTop />}<button type="submit" class="btn big" disabled={!name || busy}>{t.nicknameDone}</button></> };
}
export function Nickname({ who, onDone }: { who: Me; onDone: () => void }) {
  const { save, fields } = useNickname(who, onDone);
  return <Sheet title={<label for="name">{t.nickname}</label>} lead={t.nicknameWhy} onSend={save}>{fields}</Sheet>;
}
function Rename({ who, onClose }: { who: Me; onClose: () => void }) {
  const { save, fields } = useNickname(who, onClose);
  return <Dialog onClose={onClose} label={t.nickname}><form class="join" onSubmit={(e) => (e.preventDefault(), save())}><h1><label for="name">{t.nickname}</label></h1><p>{t.nicknameWhy}</p>{fields}</form></Dialog>;
}

/** Whether an account is on the leaderboards. Off, its results leave them at once, so that is asked first. */
export function OnTop({ onChange }: { onChange?: () => void }) {
  const onTop = useOnTop();
  const { act, busy, failed } = useAct(), [leaves, setLeaves] = useState(false);
  return (
    <>
      <Switch on={onTop === true} title={t.topSet} hint={onTop ? t.topSetOn : t.topSetOff} onChange={(on) => !busy && (on ? act(async () => (await setOnTop(true), onChange?.())) : setLeaves(true))} />
      {leaves && <Ask question={t.topOffAsk} yes={t.topOffYes} onClose={() => setLeaves(false)} onYes={() => act(async () => (await setOnTop(false), onChange?.()))} />}
      {failed && <p class="error" role="alert">{failed}</p>}
    </>
  );
}

const Row = ({ name, hint, children }: { name: ComponentChildren; hint?: ComponentChildren; children?: ComponentChildren }) => <li><span><strong>{name}</strong>{hint && <small>{hint}</small>}</span>{children}</li>;

/** What the site knows about this person: to set, take away or delete. */
export function MyAccount({ who, out }: { who: Me; /** The way out of the account. */ out: ComponentChildren }) {
  const [renaming, setRenaming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <section class="card my-account pop">
        <header><h1>{who.name || t.myAccount}</h1><p>{who.email}</p></header>
        <ul>
          <Row name={t.nickname2} hint={who.name}><button type="button" class="btn small quiet" onClick={() => setRenaming(true)}>{t.change}</button></Row>
          <li><OnTop /></li>
          <Row name={t.myResults}><a class="btn small quiet" href="/results">{t.see}</a></Row>
        </ul>
        {out}
      </section>
      <section class="card my-account pop">
        <h2>{t.yourData}</h2>
        <ul>
          <Row name={t.myData} hint={t.myDataHint}><a class="btn small quiet" href={`/api/me/data?of=${who.id}`} download={t.myDataFile} aria-label={t.myData}><Icon name="download" /></a></Row>
          <Row name={t.deleteAccount} hint={t.deleteAccountHint}><button type="button" class="btn small quiet" aria-label={t.deleteAccount} onClick={() => setLeaving(true)}><Icon name="trash" /></button></Row>
        </ul>
        <a class="link" href="/privacy">{t.privacy}</a>
        {isEbibliaSite(location.host) && <a class="link" href="/terms">{t.terms}</a>}
      </section>
      {renaming && <Rename who={who} onClose={() => setRenaming(false)} />}
      {leaving && <DeleteAccount who={who} onClose={() => setLeaving(false)} />}
    </>
  );
}

function DeleteAccount({ who, onClose }: { who: Me; onClose: () => void }) {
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
