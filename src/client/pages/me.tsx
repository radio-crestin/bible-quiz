import { useEffect, useState } from "preact/hooks";
import { Failed, type Me, call, me, signedOut, wordsOf } from "../api";
import { go } from "../route";
import type { Names } from "../../shared/protocol";
import { Dialog, Icon, NamePick, Page } from "../ui";
import { lang, t } from "../words";

/** The site gives the nickname, so that nobody writes their own name: right after signing up, and later for another one. */
function NicknameForm({ who, onDone, named }: { who: Me; onDone: () => void; /** The page around it has said what it is. */ named?: boolean }) {
  const [names, setNames] = useState<Names | null>(null);
  const [kind, setKind] = useState<keyof Names | null>(null);
  const [failed, setFailed] = useState("");
  const roll = () => (setFailed(""), void call<Names>("GET", `/api/names?lang=${lang.value}`).then(setNames, (e) => setFailed(wordsOf(e))));
  useEffect(roll, []);
  const keep = async (name: string) => {
    setFailed("");
    try {
      await call("POST", `/api/me/name?of=${who.id}`, { name });
      me.set({ ...who, name });
      onDone();
    } catch (e) {
      setFailed(e instanceof Failed && e.fault === "changed" ? t.otherAccount : wordsOf(e));
    }
  };
  const name = kind && names?.[kind];
  return (
    <form class="join" onSubmit={(e) => (e.preventDefault(), name && void keep(name))}>
      {!named && <><h1>{t.nickname}</h1><p>{t.nicknameWhy}</p></>}
      <NamePick names={names} who={kind} onWho={setKind} onOther={roll} />
      <p class="error" role="alert">{failed}</p>
      <button type="submit" class="btn big" disabled={!name}>{t.nicknameDone}</button>
    </form>
  );
}
export const Nickname = (props: { who: Me; onDone: () => void }) => <Page title={t.nickname} lead={t.nicknameWhy}><div class="card sign-in pop"><NicknameForm {...props} named /></div></Page>;

/** What the site knows about this person: to see, take away or delete. */
export function MyAccount({ who }: { who: Me }) {
  const [renaming, setRenaming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  return (
    <section class="card my-account">
      <p>{t.email}: <b>{who.email}</b></p>
      <p class="my-name">{t.nickname2}: <b>{who.name}</b> <button type="button" class="btn small quiet" onClick={() => setRenaming(true)}><Icon name="dice" />{t.otherName}</button></p>
      <div class="row">
        <a class="btn small quiet" href={`/api/me/data?of=${who.id}`} download={t.myDataFile}><Icon name="download" />{t.myData}</a>
        <button type="button" class="btn small quiet" onClick={() => setLeaving(true)}><Icon name="trash" />{t.deleteAccount}</button>
        <a class="link" href="/privacy">{t.privacy}</a>
      </div>
      {renaming && <Dialog onClose={() => setRenaming(false)} label={t.nickname}><NicknameForm who={who} onDone={() => setRenaming(false)} /></Dialog>}
      {leaving && <DeleteAccount who={who} onClose={() => setLeaving(false)} />}
    </section>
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
