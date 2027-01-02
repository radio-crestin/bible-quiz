import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Country } from "../shared/battle";
import { isRandom } from "../shared/random";
import type { OpenLobby } from "../shared/results";
import { Failed, call, wordsOf } from "./api";
import { isRobot } from "../shared/protocol";
import { Window } from "./art";
import { countryName } from "./country";
import { tasteOnline } from "./memory";
import { go } from "./route";
import { tell } from "./steps";
import { Icon, Medal, RobotSign, Words } from "./ui";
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

/** To the lobby of this quiz where people wait now, or a new one. `battle`: for this country's map. */
export async function playOnline(quizId: string, { replace = false, late = false, battle }: { replace?: boolean; late?: boolean; battle?: Country } = {}) {
  const { code } = await call<{ code: string }>("POST", "/api/online", { quizId, battle, taste: isRandom(quizId) ? tasteOnline() : undefined });
  if (late) lateFor = code;
  go(`/${code}`, { replace });
}

let lateFor = "";
/** In the lobby somebody was taken to because the game they opened had begun: why they are here, and not with whoever sent the link. */
export const Late = ({ code }: { code: string }) => (code === lateFor ? <p class="late">{t.cameLate}</p> : null);

/** Does what a button asks: one thing at a time, and says when it failed. `fault`: which refusal it was, for a page that offers a way on. */
export function useAct() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const [fault, setFault] = useState("");
  const act = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setFailed("");
    setFault("");
    await what().catch((e) => (setFailed(wordsOf(e)), setFault(e instanceof Failed ? e.fault : "")));
    setBusy(false);
  };
  return { act, busy, failed, fault };
}

/** Where people wait now, so that the few who are online find each other. `except`: the lobby this is in, which they leave for it. */
export function WaitingNow({ title, except }: { title: string; except?: Pick<OpenLobby, "quizId" | "battle"> }) {
  const open = useLobbies().filter((l) => l.quizId !== except?.quizId || l.battle !== except.battle).slice(0, 3);
  const { act, busy, failed } = useAct();
  if (!open.length) return null;
  return (
    <section class="waiting-now" aria-label={title}>
      <h2><i class="live-dot" />{title}</h2>
      <ul>
        {open.map((l) => (
          <li key={`${l.quizId} ${l.battle}`}>
            <Window seed={l.quizId} wide />
            <span><strong>{l.battle ? `${t.battle}: ${countryName(l.battle)}` : <Words of={l.title} />}</strong><small>{counted(l.waiting, "waiting")}</small></span>
            <button type="button" class="btn small" disabled={busy} onClick={() => act(() => playOnline(l.quizId, { replace: Boolean(except), battle: l.battle }))}>{t.goThere}</button>
          </li>
        ))}
      </ul>
      {failed && <p class="error" role="alert">{failed}</p>}
    </section>
  );
}

/** How to call others in, by a game's link or a team's. `onSend`: somebody was called. */
export function Invite({ url, look = "btn small quiet", onSend }: { url: string; look?: string; onSend?: () => void }) {
  const sent = () => (tell({ step: "quiz shared" }), onSend?.());
  return <div class="invites"><WhatsApp url={url} onSend={sent} /><CopyLink text={url} look={look} onSend={sent} /></div>;
}

/** Opens WhatsApp, the app or its page on a computer, with a message ready to send. WhatsApp is not told where that came from. */
export const WhatsApp = ({ url, onSend }: { url: string; onSend?: () => void }) => (
  <a class="btn small quiet" href={`https://wa.me/?text=${encodeURIComponent(`${t.shareWords} ${url}`)}`} target="_blank" rel="noopener noreferrer" aria-label={t.whatsApp} title={t.whatsApp} onClick={() => onSend?.()}>
    <svg class="icon whatsapp" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={WHATSAPP} /></svg>WhatsApp
  </a>
);
/** Its own logo. */
const WHATSAPP = "M17.472 14.382c-.297-.149-1.758-.867-2.030-.967-.273-.099-.471-.148-.670.150-.197.297-.767.966-.940 1.164-.173.199-.347.223-.644.075-.297-.150-1.255-.463-2.390-1.475-.883-.788-1.480-1.761-1.653-2.059-.173-.297-.018-.458.130-.606.134-.133.298-.347.446-.520.149-.174.198-.298.298-.497.099-.198.050-.371-.025-.520-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.500-.669-.510-.173-.008-.371-.010-.570-.010-.198 0-.520.074-.792.372-.272.297-1.040 1.016-1.040 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.200 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.360.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.570-.347m-5.421 7.403h-.004a9.870 9.870 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.860 9.860 0 0 1-1.510-5.260c.001-5.450 4.436-9.884 9.888-9.884 2.640 0 5.122 1.030 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.450-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.050 0C5.495 0 .160 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.890-5.335 11.893-11.893a11.821 11.821 0 0 0-3.480-8.413z";

/** Copies a link, and nothing more. Where the browser refuses, the link stands there to be copied by hand. `onSend`: it was copied, so somebody is about to get it. */
export function CopyLink({ text, label = t.copyLink, said = t.copied, look = "btn small quiet", onSend }: { text: string; label?: string; said?: string; look?: string; onSend?: () => void }) {
  const [state, setState] = useState<"" | "done" | "failed">("");
  useEffect(() => {
    if (state !== "done") return;
    const timer = setTimeout(() => setState(""), 4000);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    const done = await navigator.clipboard.writeText(text).then(() => true, () => false);
    setState(done ? "done" : "failed");
    if (done) onSend?.();
  };
  return (
    <>
      <button type="button" class={state === "done" ? look.replace(" quiet", "") : look} onClick={copy}><Icon name={state === "done" ? "check" : "copy"} /><span aria-live="polite">{state === "done" ? said : label}</span></button>
      {state === "failed" && <label class="by-hand">{t.copyByHand}<input readOnly value={text} ref={(el) => el?.select()} onFocus={(e) => e.currentTarget.select()} /></label>}
    </>
  );
}

/** A place on a board: the same on a phone during a game and on the public list. */
export function Row({ place, id, name, me, note, children }: { place: number; id?: string; name: string; me?: boolean; note?: ComponentChildren; children: ComponentChildren }) {
  return (
    <li class={`${place === 1 ? "first" : ""} ${me ? "me" : ""}`} aria-current={me || undefined}>
      <Medal place={place} />{id && isRobot({ id }) && <RobotSign />}
      <strong>{name}{note && <small>{note}</small>}</strong><b>{children}</b>
    </li>
  );
}
