import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { OpenLobby } from "../shared/results";
import { Failed, type QuizCard, call, startGame, wordsOf } from "./api";
import { Avatar, Window } from "./art";
import { go } from "./route";
import { Icon, type IconName, Words } from "./ui";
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

/** The phone's own way to send a link, or a copy of it where there is none. */
export function SendLink({ url, look = "btn sapphire big", label }: { url: string; look?: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(timer);
  }, [done]);
  const send = async () => {
    // Someone who closes the phone's window wanted no copy either.
    if (navigator.share) return void navigator.share({ text: t.shareWords, url }).catch(() => {});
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
