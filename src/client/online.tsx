import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { OpenLobby } from "../shared/results";
import { Failed, type QuizCard, call, startGame, wordsOf } from "./api";
import { Avatar, Window } from "./art";
import { go } from "./route";
import { Icon, type IconName, Words, joinAddress } from "./ui";
import { counted, t } from "./words";

const EVERY_MS = 10_000;

/** The quizzes where people wait for others, asked again every few seconds while the page is looked at. */
export function useLobbies(on = true): OpenLobby[] {
  const [open, setOpen] = useState<OpenLobby[]>([]);
  useEffect(() => {
    if (!on) return setOpen([]);
    const ask = () => document.visibilityState === "visible" && void call<OpenLobby[]>("GET", "/api/online").then(setOpen, () => {});
    ask();
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => (clearInterval(timer), document.removeEventListener("visibilitychange", ask));
  }, [on]);
  return open;
}

/** To the lobby of this quiz where people wait now, or a new one. */
export async function playOnline(quizId: string, { replace = false, late = false } = {}) {
  const { code } = await call<{ code: string }>("POST", "/api/online", { quizId });
  if (late) lateFor = code;
  go(`/${code}`, { replace });
}

let lateFor = "";
/** In the lobby somebody was taken to because the game they opened had begun: why they are here, and not with whoever sent the link. */
export const Late = ({ code }: { code: string }) => (code === lateFor ? <p class="late">{t.cameLate}</p> : null);

/** Does what a button asks: one thing at a time, and says when it failed. */
export function useAct() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const act = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setFailed("");
    await what().catch((e) => setFailed(wordsOf(e)));
    setBusy(false);
  };
  return { act, busy, failed };
}

/** The first thing a quiz asks: where, and with whom. `onProblems`: its maker still has something to fill in. */
export function Ways({ quiz, onProblems }: { quiz: Pick<QuizCard, "id" | "public">; onProblems?: () => void }) {
  const { act, busy, failed } = useAct();
  const waiting = useLobbies(quiz.public).find((l) => l.quizId === quiz.id)?.waiting ?? 0;
  const way = (look: string, icon: IconName, title: string, hint: string, start: () => Promise<unknown>, more?: ComponentChildren) => (
    <button type="button" class={`btn way ${look}`} disabled={busy} onClick={() => act(() => start().catch((e) => { if (!onProblems || !(e instanceof Failed) || e.fault !== "problems") throw e; onProblems(); }))}>
      <Icon name={icon} /><span><b>{title}</b><small>{hint}</small>{more}</span>
    </button>
  );
  return (
    <section class="ways" aria-label={t.howToPlay}>
      <h3>{t.howToPlay}</h3>
      {way("emerald", "screen", t.wayHall, t.wayHallHint, () => startGame(quiz.id))}
      {way("sapphire", "phone", t.wayFriends, t.wayFriendsHint, () => startGame(quiz.id, { friends: true }))}
      {way("ruby", "person", t.wayAlone, t.wayAloneHint, () => startGame(quiz.id, { alone: true }))}
      {quiz.public && way("amber", "globe", t.wayOnline, t.wayOnlineHint, () => playOnline(quiz.id), waiting > 0 && <em class="live">{counted(waiting, "waiting")}</em>)}
      {failed && <p class="error" role="alert">{failed}</p>}
      {quiz.public && <a class="link" href={`/top/${quiz.id}`}>{t.seeLeaderboard}</a>}
    </section>
  );
}

/** Where people wait now, so that the few who are online find each other. `except`: the lobby this is in, which they leave for it. */
export function WaitingNow({ title, except }: { title: string; except?: string }) {
  const open = useLobbies().filter((l) => l.quizId !== except).slice(0, 3);
  const { act, busy, failed } = useAct();
  if (!open.length) return null;
  return (
    <section class="waiting-now" aria-label={title}>
      <h2><i class="live-dot" />{title}</h2>
      <ul>
        {open.map((l) => (
          <li key={l.quizId}>
            <Window seed={l.quizId} wide />
            <span><strong><Words of={l.title} /></strong><small>{counted(l.waiting, "waiting")}</small></span>
            <button type="button" class="btn small amber" disabled={busy} onClick={() => act(() => playOnline(l.quizId, { replace: Boolean(except) }))}>{t.goThere}</button>
          </li>
        ))}
      </ul>
      {failed && <p class="error" role="alert">{failed}</p>}
    </section>
  );
}

/** For everyone who waits: how to call others into this game. `onSend`: somebody was called. */
export const Invite = ({ code, look = "btn small quiet", onSend }: { code: string; look?: string; onSend?: (sent: boolean) => void }) => (
  <div class="invites"><WhatsApp code={code} onSend={onSend} /><SendLink url={joinAddress(code)} look={look} onSend={onSend} /></div>
);

/** Opens WhatsApp, the app or its page on a computer, with a message ready to send. WhatsApp is not told where that came from. */
export const WhatsApp = ({ code, onSend }: { code: string; onSend?: (sent: boolean) => void }) => (
  <a class="btn small quiet" href={`https://wa.me/?text=${encodeURIComponent(`${t.shareWords} ${joinAddress(code)}`)}`} target="_blank" rel="noopener noreferrer" aria-label={t.whatsApp} title={t.whatsApp} onClick={() => onSend?.(true)}>
    <svg class="icon whatsapp" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={WHATSAPP} /></svg>WhatsApp
  </a>
);
/** Its own logo. */
const WHATSAPP = "M17.472 14.382c-.297-.149-1.758-.867-2.030-.967-.273-.099-.471-.148-.670.150-.197.297-.767.966-.940 1.164-.173.199-.347.223-.644.075-.297-.150-1.255-.463-2.390-1.475-.883-.788-1.480-1.761-1.653-2.059-.173-.297-.018-.458.130-.606.134-.133.298-.347.446-.520.149-.174.198-.298.298-.497.099-.198.050-.371-.025-.520-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.500-.669-.510-.173-.008-.371-.010-.570-.010-.198 0-.520.074-.792.372-.272.297-1.040 1.016-1.040 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.200 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.360.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.570-.347m-5.421 7.403h-.004a9.870 9.870 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.860 9.860 0 0 1-1.510-5.260c.001-5.450 4.436-9.884 9.888-9.884 2.640 0 5.122 1.030 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.450-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.050 0C5.495 0 .160 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.890-5.335 11.893-11.893a11.821 11.821 0 0 0-3.480-8.413z";

/** The phone's own way to send a link, or a copy of it where there is none. */
export function SendLink({ url, look = "btn sapphire big", label, onSend }: { url: string; look?: string; label?: string; onSend?: (sent: boolean) => void }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(timer);
  }, [done]);
  const send = async () => {
    onSend?.(true); // before: the phone may let go of this page while the link is on its way
    // Someone who closes the phone's window wanted no copy either.
    if (navigator.share) return void navigator.share({ text: t.shareWords, url }).catch(() => onSend?.(false));
    await navigator.clipboard.writeText(url).then(() => setDone(true), () => {});
  };
  return <button type="button" class={look} onClick={send}><Icon name={done ? "check" : "share"} />{done ? t.copied : label ?? t.sendLink}</button>;
}

/** A place on a board: the same on a phone during a game and on the public list. */
export function Row({ place, id, name, me, note, children }: { place: number; id?: string; name: string; me?: boolean; note?: string; children: ComponentChildren }) {
  return (
    <li class={`${place === 1 ? "first" : ""} ${me ? "me" : ""}`} aria-current={me || undefined}>
      <span class="place">{place}</span>{id && <Avatar id={id} />}
      <strong>{name}{note && <small>{note}</small>}</strong><b>{children}</b>
    </li>
  );
}
