import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { isEbibliaSite } from "../../shared/limits";
import { nameOf } from "../../shared/names";
import { pick } from "../../shared/text";
import { Failed, type Me, type QuizCard, call, me, quizzes, signedOut, wordsOf } from "../api";
import { Window } from "../art";
import { setOnTop, useName, useOnTop } from "../mine";
import { useAct } from "../online";
import { go } from "../route";
import { standing } from "../share";
import { StartDialog } from "../start";
import { Ask, Dialog, Icon, type IconName, Loading, NameField, NameOnTop, Page, Sheet, Switch } from "../ui";
import { counted, lang, num, t } from "../words";
import { MakeWays, create } from "./panel";
import { useLoad } from "./results";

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

/** One line of the account page: its picture, its name with a word of help, and what it does at the end. They all stand in the same three columns. */
function Line({ icon, name, hint, news, to, file, danger, onPress }: { icon: IconName; name: string; hint?: string; /** How many wait there. */ news?: number; to?: string; /** The name of what is downloaded. */ file?: string; danger?: boolean; onPress?: () => void }) {
  const inside = <><i class="line-pic"><Icon name={icon} /></i><span><strong>{name}</strong>{hint && <small>{hint}</small>}</span>{Boolean(news) && <b class="count">{news}</b>}<i class="line-end"><Icon name={file ? "download" : "next"} /></i></>;
  return <li class={danger ? "danger" : undefined}>{to ? <a class="line" href={to} download={file}>{inside}</a> : <button type="button" class="line" onClick={onPress}>{inside}</button>}</li>;
}

/** How many of their quizzes the account page shows; the others are a press away. */
const LATEST = 3;
/** The quizzes that the person changed last: to play, to open, and the way to all of them. */
function MyQuizzes({ who }: { who: Me }) {
  const { got, failed, load } = useLoad(() => quizzes.mine(), who.id);
  const { act, failed: notDone } = useAct(), [starting, setStarting] = useState<QuizCard | null>(null);
  const nameOf = (q: QuizCard) => pick(q.title, lang.value) || t.untitled, latest = got?.toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, LATEST);
  return (
    <section class="card" aria-labelledby="my-quizzes">
      <header><h2 id="my-quizzes">{t.panel}</h2>{Boolean(got?.length) && <a class="link" href="/panel">{t.seeAll} ({num(got!.length)})</a>}</header>
      {(failed || notDone) && <p class="error" role="alert">{failed || notDone} {failed && <button type="button" class="link" onClick={load}>{t.again}</button>}</p>}
      {!latest ? !failed && <Loading /> : !latest.length ? <p class="none-yet">{t.noQuizzes}</p> : (
        <ul>
          {latest.map((q) => (
            <li key={q.id}>
              <a class="line" href={`/panel/${q.id}`}><Window seed={q.id} /><span><strong>{nameOf(q)}</strong><small>{counted(q.questions, "question")}{q.shared && ` · ${standing(q.shared)}`}</small></span></a>
              <button type="button" class="round" title={t.start} aria-label={`${t.start}: ${nameOf(q)}`} onClick={() => setStarting(q)}><Icon name="play" /></button>
            </li>
          ))}
        </ul>
      )}
      <MakeWays onNew={() => void act(create)} />
      <ul>
        {!who.owner && who.reports > 0 && <Line icon="flag" name={t.reports} hint={t.reportsShort} news={who.reports} to="/panel" />}
        <Line icon="spark" name={t.withAssistant} hint={t.assistantBody} to="/assistants" />
      </ul>
      {starting && <StartDialog quiz={starting} onShared={load} onClose={() => setStarting(null)} onProblems={() => go(`/panel/${starting.id}?check`)} />}
    </section>
  );
}

/** A person's own place on the site: their quizzes, their games, and what the site knows about them, to set, take away or delete. */
export function MyAccount({ who, out }: { who: Me; /** The way out of the account. */ out: ComponentChildren }) {
  const [renaming, setRenaming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <Page title={who.name || t.myAccount} lead={who.email} look="my-account">
        <MyQuizzes who={who} />
        <div>
          <section class="card" aria-labelledby="my-games">
            <header><h2 id="my-games">{t.myGames}</h2></header>
            <ul>
              <Line icon="cup" name={t.myResults} hint={t.myResultsHint} to="/results" />
              <Line icon="person" name={t.nickname2} hint={who.name || t.nicknameNone} onPress={() => setRenaming(true)} />
              <li><div class="line"><i class="line-pic"><Icon name="bars" /></i><div><OnTop /></div></div></li>
            </ul>
          </section>
          <section class="card" aria-labelledby="my-data">
            <header><h2 id="my-data">{t.yourData}</h2></header>
            <ul>
              <Line icon="list" name={t.myData} hint={t.myDataHint} to={`/api/me/data?of=${who.id}`} file={t.myDataFile} />
              <Line icon="eye" name={t.privacy} to="/privacy" />
              {isEbibliaSite(location.host) && <Line icon="note" name={t.terms} to="/terms" />}
              <Line icon="trash" name={t.deleteAccount} hint={t.deleteAccountHint} danger onPress={() => setLeaving(true)} />
            </ul>
          </section>
          {out}
        </div>
      </Page>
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
