import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { encode } from "uqr";
import type { Names, View } from "../shared/protocol";
import { leaderboardsAfter } from "../shared/score";
import { type Text, pick } from "../shared/text";
import { me } from "./api";
import { Logo, OptionIcon, TILES } from "./art";
import { type Link as LinkState, useLeft } from "./live";
import { back, hold, path } from "./route";
import { useStore } from "./store";
import { everyFew, lang, leaderboardIn, t } from "./words";

/** Drawn in lines on a 24×24 grid. */
const ICONS = {
  sound: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11",
  mute: "M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5",
  play: "M7 4.500v15l12.500-7.500z",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.500l4.500 4.500L19 7.500",
  back: "M14.500 5.500L8 12l6.500 6.500",
  next: "M9.500 5.500L16 12l-6.500 6.500",
  list: "M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  up: "M5.500 14.500L12 8l6.500 6.500",
  down: "M5.500 9.500L12 16l6.500-6.500",
  screen: "M3 4.500h18v12H3zM8.500 20.500h7M12 16.500v4",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  small: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  download: "M12 4v11M7 10.500l5 5 5-5M4.500 20h15",
  upload: "M12 16V5M7 9.500l5-5 5 5M4.500 20h15",
  copy: "M8.500 8.500h11v11h-11zM5 15.500H4.500v-11h11V5",
  trash: "M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13M10.500 11v5M13.500 11v5",
  person: "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4.500 20.500c.5-4 3.500-6 7.500-6s7 2 7.500 6",
  man: "M10 9a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11zM14 10.500l6-6M14.500 4H20v5.500",
  woman: "M12 3.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11zM12 14.500V21M8.500 18h7",
  pencil: "M4.500 19.500l1-4.500L16 4.500l3.500 3.500L9 18.500z",
  ear: "M7.500 9.500a4.700 4.700 0 0 1 9.300 0c0 3.500-3.600 4.200-3.600 7.200a3 3 0 0 1-5.400 1.800M10 10a2.200 2.200 0 0 1 4.300 0c0 1.600-1.700 1.900-2 3.200",
  phone: "M7 2.500h10v19H7zM11 18.500h2",
  share: "M8 9.500H6v11h12v-11h-2M12 15V3.500M8.500 6.500L12 3l3.500 3.500",
  addBox: "M4.500 4.500h15v15h-15zM12 8.500v7M8.500 12h7",
  flag: "M6 21V4M6 4.500c4-2 7 2 12 0v9c-5 2-8-2-12 0",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.300 3.300 3.300 14.700 0 18M12 3c-3.300 3.300-3.300 14.700 0 18",
  dice: "M4 4h16v16H4zM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01",
  pause: "M8 5v14M16 5v14",
  cup: "M7.500 4h9v5.500a4.500 4.500 0 0 1-9 0zM7.500 6H4c0 3 1.200 4.800 4 5.200M16.500 6H20c0 3-1.200 4.800-4 5.200M12 14v5.500M8 20h8",
  search: "M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500L20.500 20.500",
  note: "M9 18V5.500l10-2V16M9 18a2.700 2.700 0 1 1-5.400 0 2.700 2.700 0 0 1 5.400 0zM19 16a2.700 2.700 0 1 1-5.400 0 2.700 2.700 0 0 1 5.400 0z",
  spark: "M12 3l2 6.500 6.500 2.500-6.500 2.500L12 21l-2-6.500L3.500 12 10 9.500z",
} as const;
export type IconName = keyof typeof ICONS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg class="icon" viewBox="0 0 24 24" fill={name === "play" ? "currentColor" : "none"} stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

/**
 * Male or female, then a name that fits. Two names came, one of each kind: only the one taken goes back,
 * so what the person answers here is neither sent nor kept.
 */
export function NamePick({ names, who, onWho, onOther }: { names: Names | null; who: keyof Names | null; onWho: (who: keyof Names) => void; onOther: () => void }) {
  return (
    <>
      <fieldset class="pick-kind">
        <legend>{t.whoAsk}</legend>
        {(["man", "woman"] as const).map((one) => (
          <label key={one} class={`btn ${who === one ? "sapphire" : "quiet"}`}>
            <input type="radio" name="who" checked={who === one} onChange={() => onWho(one)} /><Icon name={one} />{t[one]}
          </label>
        ))}
      </fieldset>
      <p class={who ? "new-name" : "new-name none"} aria-live="polite">{who ? <strong key={names?.[who]} class="pop">{names?.[who] ?? "…"}</strong> : t.whoWhy}</p>
      <button type="button" class="btn quiet" disabled={!who || !names} onClick={onOther}><Icon name="dice" />{t.otherName}</button>
    </>
  );
}

/** Whoever opened a game, until it starts: one of its players too, or its host only. */
export function PlayOrHost({ plays, disabled, onChange }: { plays: boolean; disabled?: boolean; onChange: () => void }) {
  return (
    <div class="team-choice two" role="group" aria-label={t.playAsk}>
      <button type="button" aria-pressed={plays} disabled={disabled} onClick={() => plays || onChange()}>{t.playToo}</button>
      <button type="button" aria-pressed={!plays} disabled={disabled} onClick={() => plays && onChange()}>{t.justHost}</button>
    </div>
  );
}

/** Words written by people, marked with the language they are really in. */
export function Words({ of, size = false }: { of: Text; size?: boolean }) {
  const shown = pick(of, lang.value);
  return <span class="words" lang={of[lang.value] ? undefined : lang.value === "ro" ? "en" : "ro"} style={size ? { "--long": shown.length } : undefined}>{shown}</span>;
}

/** How big long words may be: the class of a question or an option by its number of letters. */
export const sizeOf = (text: Text, steps: number[]) => {
  const long = pick(text, lang.value).length;
  const step = steps.findIndex((most) => long <= most);
  return `size-${step < 0 ? steps.length : step}`;
};

export function LanguageButton() {
  const other = lang.value === "ro" ? "en" : "ro";
  return (
    <button type="button" class="round" lang={other} aria-label={other === "ro" ? "Schimbă în română" : "Switch to English"} title={other === "ro" ? "Română" : "English"} onClick={() => lang.set(other)}>
      {other.toUpperCase()}
    </button>
  );
}

/** In the same corner of every page but the first. */
export const Back = ({ onBack = back }: { onBack?: () => void }) => <button type="button" class="round back" aria-label={t.back} title={t.back} onClick={onBack}><Icon name="back" /></button>;

export function TopBar({ children, account = true, onBack }: { children?: ComponentChildren; account?: boolean; onBack?: () => void }) {
  const who = useStore(me);
  return (
    <header class="top">
      {useStore(path) !== "/" && <Back onBack={onBack} />}
      <a href="/" class="top-logo" aria-label={`${t.appName}: ${t.home}`} onClick={(e) => onBack && (e.preventDefault(), onBack())}><Logo /></a>
      <div class="top-middle">{children}</div>
      {account && (
        <a href={who ? "/panel" : "/login"} class="btn small quiet top-account" aria-label={who?.reports ? `${t.panel}, ${t.reports}: ${who.reports}` : who ? t.panel : t.signIn}>
          <Icon name="person" /><span>{who ? t.panel : t.signIn}</span>{Boolean(who?.reports) && <b class="count">{who!.reports}</b>}
        </a>
      )}
      <LanguageButton />
    </header>
  );
}

/** One answer: as a button on a phone, as a plate anywhere else. */
export function Tile({ n, text, state, onPick, pressed, children }: {
  n: number; text: Text; state?: "dim" | "right" | "mine"; onPick?: () => void; pressed?: boolean; children?: ComponentChildren;
}) {
  const inside = <><OptionIcon n={n} /><span class={`tile-text ${sizeOf(text, [12, 24, 45, 65])}`}><Words of={text} /></span>{state === "right" && <span class="spoken">({t.rightAnswer})</span>}{children}</>;
  const look = `tile ${TILES[n]!.name} ${state ?? ""}`;
  const order = { "--n": n };
  return onPick
    ? <button type="button" class={look} style={order} aria-pressed={pressed} onClick={onPick}>{inside}</button>
    : <div class={look} style={order}>{inside}</div>;
}

export function QR({ text, label }: { text: string; label: string }) {
  const { d, size } = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: 2 });
    let d = "";
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, size };
  }, [text]);
  return (
    <svg class="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shape-rendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#0a1033" />
    </svg>
  );
}

export const joinAddress = (code: string) => `${location.origin}/${code}`;
export const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

export function Dialog({ onClose, children, label }: { onClose: () => void; children: ComponentChildren; label: string }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    box.current?.showModal();
    return hold(() => box.current?.close());
  }, []);
  return (
    <dialog ref={box} aria-label={label} onClose={onClose} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div class="dialog-in">
        <button type="button" class="round dialog-close" aria-label={t.close} onClick={() => box.current?.close()}><Icon name="close" /></button>
        {children}
      </div>
    </dialog>
  );
}

/** Asks before something that cannot be taken back. */
export function Ask({ question, yes, no = t.cancel, onYes, onClose, children }: { question: string; yes: string; no?: string; onYes: () => void; onClose: () => void; children?: ComponentChildren }) {
  return (
    <Dialog onClose={onClose} label={question}>
      <p class="ask">{question}</p>
      {children}
      <div class="row end">
        <button type="button" class="btn quiet" onClick={onClose}>{no}</button>
        <button type="button" class="btn ruby" onClick={() => (onClose(), onYes())}>{yes}</button>
      </div>
    </Dialog>
  );
}

/** The time a player still has to answer the open question. */
export function TimeLeft({ view, children }: { view: View; children?: ComponentChildren }) {
  const left = useLeft(view.closesAt, 100);
  return (
    <div class={`time ${left < 5000 ? "hurry" : ""}`}>
      <div class="time-bar" style={{ "--part": left / (view.closesAt - view.opensAt) }} />
      <strong role="timer">{Math.ceil(left / 1000)}</strong>
      {children}
    </div>
  );
}

export function Switch({ on, title, hint, onChange }: { on: boolean; title: string; hint: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" class="switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <i /><span><strong>{title}</strong><small>{hint}</small></span>
    </button>
  );
}

const EVERY = [1, 2, 3, 5, 10, 15, 20];

/** After how many questions the leaderboard is shown, and what that means for a game with this many. */
export function LeaderboardEvery({ every, questions, onChange }: { every?: number; questions: number; onChange: (every?: number) => void }) {
  // Chosen by mouse or touch, the list lets go of the keys: the next press of a presentation's remote is for the game.
  const pointed = useRef(false);
  const choose = (list: HTMLSelectElement) => {
    onChange(list.value ? Number(list.value) : undefined);
    if (pointed.current) list.blur();
  };
  const choices = [...new Set([...EVERY, ...(every ? [every] : [])])].sort((a, b) => a - b);
  return (
    <div class="every">
      <label>{t.leaderboard}
        <select value={every ?? ""} aria-describedby="every-hint" onPointerDown={() => (pointed.current = true)} onKeyDown={() => (pointed.current = false)} onChange={(e) => choose(e.currentTarget)}>
          <option value="">{t.leaderboardUsual}</option>
          {choices.map((n) => <option key={n} value={n}>{n === 1 ? t.leaderboardEach : everyFew(n)}</option>)}
          <option value="0">{t.leaderboardEnd}</option>
        </select>
      </label>
      <small id="every-hint" aria-live="polite">{questions > 0 && leaderboardIn(leaderboardsAfter(questions, every))}</small>
    </div>
  );
}

/** A message in the middle of the page, for when there is nothing else to show. */
export function Notice({ title, children }: { title: string; children?: ComponentChildren }) {
  return <><header class="top"><Back /></header><main class="notice"><div class="card pop"><h1>{title}</h1>{children}</div></main></>;
}

export const Loading = () => <p class="loading" role="status">{t.loading}</p>;

export function LinkLost({ link }: { link: LinkState }) {
  return link === "lost" ? <p class="lost" role="status">{t.lost}</p> : null;
}

/** Runs `then` when the game reaches a new moment; not for the one it is in when the page opens. */
export function useMoment(view: View | null, then: (view: View, before: View) => void) {
  const before = useRef<View | null>(null);
  useEffect(() => {
    const last = before.current;
    before.current = view;
    if (view && last && (last.phase !== view.phase || last.index !== view.index)) then(view, last);
  }, [view]);
}

/** Counts up to a number, so that points are seen to come in. */
export function useCount(to: number, from: number, ms: number, delay = 0): number {
  const [now, set] = useState(from);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || from === to) return set(to);
    const start = performance.now() + delay;
    let frame = requestAnimationFrame(function step(at) {
      const part = Math.min(1, Math.max(0, (at - start) / ms));
      set(Math.round(from + (to - from) * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, from]);
  return now;
}
