import { CodeKey } from "./code";
import type { ComponentChildren, RefObject } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { encode } from "uqr";
import { pageOf } from "../shared/address";
import { NAME_MOST, funnyName, partsOfSigned, signed } from "../shared/names";
import { type View, isRobot } from "../shared/protocol";
import { LEAD_MS, leaderboardsAfter } from "../shared/score";
import { type Text, pick } from "../shared/text";
import { me } from "./api";
import { Logo, OptionIcon, TILES } from "./art";
import { ICONS, type IconName } from "./icons";
import { LanguageButton } from "./language";
import { type Link as LinkState, isFrozen, serverNow, useLeft } from "./live";
import { paceOf } from "./pace";
import { address, back, hold, inStoreApp, path } from "./route";
import { store, useStore } from "./store";
import { counted, everyFew, lang, leaderboardIn, num, pageTitle, t } from "./words";
import { whole } from "./words-look";

export { LanguageButton, type IconName };
export const Icon = ({ name, look = "", label }: { name: IconName; look?: string; label?: string }) => <svg class={`icon ${look}`.trim()} viewBox="0 0 256 256" fill="currentColor" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" })}><path d={ICONS[name]} /></svg>;
export const RobotSign = () => <Icon name="robot" label={t.robot} />;
/**
 * A sentence as it is, with the sign of a robot right beside each robot's name in it (`signed` in shared/names.ts). No component of its own:
 * the app draws words only where the element around them sees them.
 */
export const signs = (text: string) => partsOfSigned(text).map((part, i) => (i % 2 ? <span key={i} class="signed"><RobotSign />{`\u2060${part}`/* joined to its sign: the app breaks a line there else */}</span> : part));
/** A player's name, and whether it is a robot's. */
export const called = ({ id, name }: { id: string; name: string }) => signs(isRobot({ id }) ? signed(name) : name);

/** Where someone types their name, and beside it a button that makes up a funny one, another at each press. The words for it are the page's own: `<label for="name">`. */
export function NameField({ name, onName, wrong }: { name: string; onName: (name: string) => void; wrong?: string }) {
  const [rolled, setRolled] = useState("");
  const roll = () => {
    const next = funnyName(lang.value, name);
    setRolled(next);
    onName(next);
  };
  return (
    <div class="name-field">
      <input id="name" class={name.length > 13 ? "long" : ""} type="text" value={name} maxLength={NAME_MOST} placeholder={t.nameHint} autoComplete="nickname" autoCapitalize="words" spellcheck={false} enterKeyHint="done" aria-invalid={Boolean(wrong)} aria-describedby="name-wrong"
        onFocus={(e) => e.currentTarget.select()} onInput={(e) => onName(e.currentTarget.value)} />
      <button type="button" class="btn quiet" aria-label={t.funnyName} title={t.funnyName} onClick={roll}><Icon name="again" /></button>
      <div class="heard" aria-live="polite"><span class="spoken">{rolled}</span></div>
      <p id="name-wrong" class="error" role="alert">{wrong}</p>
    </div>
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
  return <span class="words" lang={of[lang.value] ? undefined : lang.value === "ro" ? "en" : "ro"} style={size ? { "--long": shown.length } : undefined}>{whole(shown)}</span>;
}

/** How big long words may be: the class of a question or an option by its number of letters. */
export const sizeOf = (text: Text, steps: number[]) => {
  const long = pick(text, lang.value).length;
  const step = steps.findIndex((most) => long <= most);
  return `size-${step < 0 ? steps.length : step}`;
};

/** In the same corner of every page but the first. */
export const Back = ({ onBack = back }: { onBack?: () => void }) => <button type="button" class="round back" aria-label={t.back} title={t.back} onClick={onBack}><Icon name="back" /></button>;

/** The site's three places, and a fourth for its owner. A person's quizzes are in their account. On a phone they are in reach of the thumb, along the lower edge; on a computer they are in the bar, the last one, the person's own, at its end. */
const PLACES = [
  { to: "/", icon: "game", name: "tabPlay", of: /^\/(quiz\/.*|quizzes.*|play)?$/ },
  { to: "/top", icon: "cup", name: "tabTop", of: /^\/top(\/|$)/ },
  { to: "/admin", icon: "bars", name: "tabAdmin", of: /^\/admin/, owner: true },
  { to: "/account", icon: "person", name: "tabAccount", of: /^\/(account|login|results|panel.*|make.*)$/ },
] as const satisfies { to: string; icon: IconName; name: string; of: RegExp; /** Only the site's owner has it. */ owner?: boolean }[];

/** `corner`: beside the language. `last`: after it, at the very edge. `onBack`: what the way back does, where it is not the page before; from a game, which people leave on purpose, the name leads there too, and there are no other places to go. */
export function TopBar({ children, corner, last, onBack }: { children?: ComponentChildren; corner?: ComponentChildren; last?: ComponentChildren; account?: boolean; onBack?: () => void }) {
  const at = useStore(path), who = useStore(me);
  const inGame = at.startsWith("/host/") || /^\/\d{6}$/.test(at);
  const places = PLACES.filter((p) => !("owner" in p) || who?.owner);
  const link = ({ to, icon, name, of }: (typeof PLACES)[number]) => {
    const [news, what] = to === "/account" ? [who?.owner ? 0 : who?.reports, t.reports] : to === "/admin" ? [who?.owner ? (who.waiting ?? 0) + (who.doubts ?? 0) + who.reports : 0, t.forYou] : [];
    return <a key={to} href={to} aria-current={of.test(at) ? "page" : undefined}><span><Icon name={icon} />{Boolean(news) && <b class="count" title={`${what}: ${news}`}>{news}</b>}</span>{t[name]}</a>;
  };
  return (
    <header class="top">
      {(onBack || !PLACES.some((p) => p.to === at)) && <Back onBack={onBack} />}
      <a href="/" class="top-logo" aria-label={`${t.appName}: ${t.home}`} onClick={(e) => onBack && inGame && (e.preventDefault(), onBack())}><Logo /></a>
      {children && <div class="top-middle">{children}</div>}
      {!inGame && (
        <nav class="menu" aria-label={t.menu}>
          <div class="menu-track">{places.slice(0, -1).map(link)}</div>
          {places.slice(-1).map(link)}
        </nav>
      )}
      {!inGame && <CodeKey />}{corner}<LanguageButton />{last}
    </header>
  );
}

/** A light page: its name, and what goes with it, on the stage; the rest below. */
export function Page({ title, lead, more, first, look = "", children }: { title: ComponentChildren; lead?: ComponentChildren; more?: ComponentChildren; /** over the rest, as wide as the page */ first?: ComponentChildren; look?: string; children: ComponentChildren }) {
  return (
    <>
      <TopBar />
      <main>
        <div class="band"><div class="band-in"><div><h1>{title}</h1>{lead && <p>{lead}</p>}</div>{more}</div></div>
        {first}
        <div class={`page-in ${look}`}>{children}</div>
      </main>
    </>
  );
}

/** The page's own title in the browser, while it is open; null: the site's name. */
export const useTitle = (title: string | null) => useLayoutEffect(() => (pageTitle.set(title), () => pageTitle.set(null)), [title]);

/** While one of these pages is open, the whole window is the stage, whatever its address: see main.tsx. */
export const onStage = store(false);
/** One thing to do or a few to set, in the middle of the stage. */
export function Centre({ onBack, children }: { onBack?: () => void; children: ComponentChildren }) {
  useLayoutEffect(() => (onStage.set(true), () => onStage.set(false)), []);
  return <><TopBar onBack={onBack} /><main class="centre">{children}</main></>;
}
/** A card there with its name, and what it asks for. */
export const Sheet = ({ title, lead, children, onSend, onBack, after }: { title: ComponentChildren; lead?: ComponentChildren; children: ComponentChildren; onSend?: (form: HTMLFormElement) => void; onBack?: () => void; after?: ComponentChildren }) => (
  <Centre onBack={onBack}>
    <form class="card account sign-in pop" onSubmit={(e) => (e.preventDefault(), onSend?.(e.currentTarget))}><header><h1>{title}</h1>{lead && <p>{lead}</p>}</header>{children}</form>
    {after}
  </Centre>
);

/** One answer: as a button on a phone, as a plate anywhere else. `idle`: a button that takes no more answers. `own`: what was answered, and was wrong. */
export function Tile({ n, text, state, onPick, pressed, idle, own, children }: {
  n: number; text: Text; state?: "dim" | "right" | "mine"; onPick?: () => void; pressed?: boolean; idle?: boolean; own?: boolean; children?: ComponentChildren;
}) {
  const inside = <><OptionIcon n={n} /><span class={`tile-text ${sizeOf(text, [12, 24, 45, 65, 90])}`}><Words of={text} /></span>{state === "right" && <span class="spoken">({t.rightAnswer})</span>}{children}</>;
  const look = `tile ${TILES[n]!.name} ${state ?? ""} ${own ? "own" : ""}`;
  const order = { "--n": n };
  return onPick
    ? <button type="button" class={look} style={order} disabled={idle} aria-pressed={pressed} onClick={onPick}>{inside}</button>
    : <div class={look} style={order}>{inside}</div>;
}

/** A place, as a medal: gold, silver, bronze, and plain from the fourth on. Without a place, a dash. */
export const Medal = ({ place }: { place: number | string }) => <span class={`medal ${place === 1 || place === 2 || place === 3 ? `m${place}` : "plain"}`}>{place || "–"}</span>;

/** A code is for whoever is in the room, so its address says no language: each phone opens the page in the game's own, or in the one it was set to. */
export function QR({ text: link, label }: { text: string; label: string }) {
  const text = location.origin + pageOf(link.slice(location.origin.length));
  const { d, size } = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: 2 });
    let d = "";
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, size };
  }, [text]);
  return (
    <svg class="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label.replace(link, text)} shape-rendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#121735" />
    </svg>
  );
}

/** For a link that one person sends to another: it opens in the language they wrote in, until the game says its host's. */
export const joinAddress = (code: string) => location.origin + address(`/${code}`);
export const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** `onBack`: from a second screen in it, Escape goes to the one before instead of closing it. */
export function Dialog({ onClose, onBack, children, label }: { onClose: () => void; onBack?: () => void; children: ComponentChildren; label: string }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    box.current?.showModal();
    return hold(() => (box.current?.open ? box.current.close() : false));
  }, []);
  return (
    <dialog ref={box} aria-label={label} onClose={onClose} onCancel={(e) => onBack && (e.preventDefault(), onBack())} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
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

/** Beside every name that the leaderboard shows, where it is typed or changed: none is there that did not stand beside it. */
export const NameOnTop = ({ children }: { children?: ComponentChildren }) => <p class="fine on-top"><Icon name="cup" /> {t.nameOnTop}{children}</p>;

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
export function Notice({ title, corner, children }: { title: string; /** What stands beside the language. */ corner?: ComponentChildren; children?: ComponentChildren }) {
  return <><header class="top"><Back />{corner}<LanguageButton /></header><main class="notice"><div class="card pop"><h1>{title}</h1>{children}</div></main></>;
}

/** At the address of a game that is over for good. */
export const GameOver = ({ corner }: { corner?: ComponentChildren }) => <Notice title={whole(t.goneTitle)} corner={corner}><p>{t.goneBody}</p><a class="btn big" href="/play">{t.newGame}</a></Notice>;
/** How whoever leaves a game comes back to it: no page leads there. The app has no line for an address, and there the code does it. */
export const WayBack = ({ code, path }: { code: string; path: string }) => <>{inStoreApp ? t.pressCode : t.backAt} <strong class="game-address">{inStoreApp ? spaced(code) : location.host + address(path)}</strong></>;

/** For an address where there is nothing, or nothing for this person: the two look the same. */
export const Nowhere = () => <Notice title={t.errMissing}><a class="btn big" href="/">{t.home}</a></Notice>;

export const Loading = () => <p class="loading" role="status">{t.loading}</p>;

export function LinkLost({ link }: { link: LinkState }) {
  return link === "lost" ? <p class="lost" role="status">{t.lost}</p> : null;
}

/** On the name of whoever is away: they looked at something else, or lost the line. */
export const IsAway = () => <><Icon name="pause" look="is-away" /><span class="spoken">({t.paused})</span></>;

/** The letters of the names that the big screen's lower line holds beside the rest: a name more is counted instead, as a line that is cut hides who else is away. */
const LETTERS = 28;
/** Who is away while the game goes on for the others: so many by name, and how many more. It stands where nothing else moves for it. */
export function AwayNow({ view, most }: { view: View; most: number }) {
  const { names = [], more = 0 } = view.paused ?? {};
  const others = names.filter((p) => p.id !== view.me?.id);
  if (!others.length && !more) return null;
  let shown = 0;
  for (let letters = 0; shown < Math.min(most, others.length) && (letters += others[shown]!.name.length + 2) && (!shown || letters <= LETTERS); ) shown++;
  const rest = more + others.length - shown;
  return <p class="away-now" role="status"><Icon name="pause" /><span class="away-who"><span>{t.onPause}&nbsp;</span><span>{others.slice(0, shown).map((p) => p.name).join(", ") || counted(more, "player")}</span></span>{others.length > 0 && rest > 0 && <span class="away-more">+{num(rest)}</span>}</p>;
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
      set(part < 1 ? Math.round(from + (to - from) * (1 - (1 - part) ** 3)) : to); // a team's may end in a part of a point
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, from]);
  return now;
}

/** The time a player still has to answer the open question: the same bar as in the game, in a window of its own. */
export function TimeLeft({ view }: { view: View }) {
  const all = (view.closesAt - view.opensAt) / 1000, left = Math.min(Math.ceil(all), Math.ceil(useLeft(view.closesAt) / 1000));
  return <TimeBar way="goes" since={view.opensAt} until={view.closesAt}><b>{left}</b></TimeBar>;
}

/**
 * Moves something evenly between two moments of the server's clock: from its left edge out until it is all there or, `back`, the other way round. `short`: how much of it is still there then.
 * The browser does it by itself, so nothing that the page is busy with, as a new question or its sound, holds it up on the way. It moves in steps as small as `paceOf` says: on an iPad, sixty pictures a second of a bar that creeps took 20% of a processor core, these take 12%.
 */
export function useGlide(what: RefObject<HTMLElement | null>, since: number, until: number, { back = false, short = "0px", on = true } = {}) {
  const goes = useRef<Animation | null>(null), fresh = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (!on || !what.current?.animate) return;
    const all = Math.max(1, until - since), out = { transform: `translateX(calc(-100% + ${short}))` }, there = { transform: "translateX(0)" };
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches; // a step a second: it says how much time is left all the same
    goes.current = what.current.animate(back ? [there, out] : [out, there], { duration: all, fill: "both", easing: calm ? `steps(${Math.ceil(all / 1000)})` : paceOf((what.current.offsetParent as HTMLElement | null)?.offsetWidth ?? 0, all) }); // by the width of its way, so that a bar and the number at its end step together
    return () => goes.current?.cancel();
  }, [since, until, back, short, on]);
  // Told when it began, it is in its place from its first picture on, however late that comes; and told again when the server's clock turns out to be another than it seemed.
  useLayoutEffect(() => {
    if (!on || !goes.current) return;
    if (isFrozen()) { // the clock stands still, and so does the bar
      goes.current.pause();
      goes.current.currentTime = serverNow() - since;
      return void (fresh.current = null);
    }
    const began = since - serverNow() + performance.now();
    if (fresh.current !== goes.current || Math.abs(Number(goes.current.startTime) - began) > 200) goes.current.startTime = began;
    fresh.current = goes.current;
  });
}

/** The wait for a question's answers, as a bar in one movement up to the moment they come: that is told only shortly before. */
export function useWait({ phase, index, since, opensAt }: View) {
  const began = useRef<{ index: number; since: number } | null>(null);
  if (phase === "ready") began.current = opensAt > 0 ? { index, since } : null; // read aloud, it waits for the host
  const way: "fills" | "off" = opensAt > 0 ? "fills" : "off";
  return { way, since: began.current?.index === index ? began.current.since : since, until: opensAt + (phase === "ready" ? LEAD_MS : 0) };
}

/** The time that goes by, as a bar: it `fills` up to what comes next, or `goes` down to the end of the question, with the seconds that are left riding at its end. */
export function TimeBar({ way, since, until, label, children }: { way: "fills" | "goes" | "off"; since: number; until: number; label?: string; children?: ComponentChildren }) {
  const bar = useRef<HTMLElement>(null), ride = useRef<HTMLSpanElement>(null), goes = way === "goes", on = way !== "off";
  useGlide(bar, since, until, { back: goes, short: goes ? "1.1em" : "0px", on });
  useGlide(ride, since, until, { back: true, on: goes });
  return <div class={`time ${way}`} role="timer" aria-label={label}><i><em ref={bar} /></i>{goes && <span ref={ride}>{children}</span>}</div>;
}

const FITS_MS = 320;

/** A box as wide as its one line of words, which grows or shrinks smoothly to the new ones when `words` change, and takes what stands beside it along. */
export function useFits(words: string | number) {
  const box = useRef<HTMLSpanElement>(null), wide = useRef(0), grows = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const line = box.current?.firstElementChild as HTMLElement | null;
    if (!line) return;
    const from = grows.current?.playState === "running" ? box.current!.offsetWidth : wide.current, to = (wide.current = line.offsetWidth);
    if (!from || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    grows.current?.cancel();
    grows.current = box.current!.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: FITS_MS, easing: "cubic-bezier(.3, 1.3, .5, 1)" });
  }, [words]);
  return box;
}
