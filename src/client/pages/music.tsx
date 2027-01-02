import { useEffect, useRef, useState } from "preact/hooks";
import { pick } from "../../shared/text";
import { HYMNS, type Music, NoSong, dropSong, listen, lone, music, setLone, setMusic, takeSong } from "../music";
import { soundWaits } from "../alone";
import { cues } from "../cues";
import { sound } from "../sound";
import { inStoreApp } from "../route";
import { useStore } from "../store";
import { Dialog, Icon, type IconName, Switch } from "../ui";
import { lang, t } from "../words";

const iPhone = /iPhone/.test(navigator.userAgent); // the switch on its side silences a page
export const muted = { get value() { return sound.muted; }, watch: sound.watch };

type Choice = Music["choice"];
const nameOf = ({ choice, own, elsewhere }: Music) => (elsewhere ? t.ownSong : choice === "game" ? t.gameMusic : choice === "none" ? t.noMusic : choice === "own" ? own!.name : pick(HYMNS[choice], lang.value));

/** Stops the big screen's music and starts it again, at any moment; the effects go on. */
export function MusicStop() {
  const { choice, elsewhere, stopped = false } = useStore(music), off = useStore(muted);
  if (off || (choice === "none" && !elsewhere)) return null;
  return <button type="button" class="btn small quiet music-stop" onClick={() => setMusic({ stopped: !stopped })}><Icon name={stopped ? "play" : "pause"} />{stopped ? t.startMusic : t.stopMusic}</button>;
}

/** Opens the window where the host picks the music. `onWall`: from the big screen itself, where a choice is heard at once. Beside it, what stops it; `stop`: false where that has a place of its own. */
export function MusicButton({ onWall = false, stop = true }: { onWall?: boolean; stop?: boolean }) {
  const its = useStore(music), off = useStore(muted), now = onWall ? { ...its, elsewhere: false } : its; // a big screen says what it plays itself
  const [open, setOpen] = useState(false);
  return (
    <>
      <div class="music-line">
        <button type="button" class="btn small quiet music-now" onClick={() => setOpen(true)}><Icon name={off ? "mute" : "note"} /><span>{t.music}: {off ? t.soundIsOff : now.stopped && (now.choice !== "none" || now.elsewhere) ? t.musicStopped : nameOf(now)}</span></button>
        {stop && (!onWall || now.choice !== "none") && <MusicStop />}
      </div>
      {open && <MusicWindow onWall={onWall} onClose={() => setOpen(false)} />}
    </>
  );
}

/** How loud the music is, how loud the effects are, and one switch for all of it: of the big screen, or of the game somebody plays `alone`. A short effect says how loud they have become. */
function Volumes({ alone = false, onMute }: { alone?: boolean; onMute?: () => void }) {
  const wall = useStore(music), own = useStore(lone), quiet = useStore(muted);
  const { loud, effects } = alone ? own : wall, off = alone ? own.off : quiet, set = alone ? setLone : setMusic;
  const slider = (icon: IconName, title: string, hint: string, value: number, set: (n: number) => void, done?: () => void) => (
    <label class="loud">
      <Icon name={icon} /><span>{title}<small>{hint}</small></span><output>{value}</output>
      <input type="range" min="0" max="100" step="5" value={value} disabled={off} style={{ "--part": `${value}%` }} onInput={(e) => set(Number(e.currentTarget.value))} onChange={done} />
    </label>
  );
  return (
    <div class="volumes">
      {slider("note", t.musicLoud, alone ? t.aloneMusicHint : t.musicLoudHint, loud, (loud) => set({ loud }), alone ? cues.taste : undefined)}
      {slider("effects", t.effectsLoud, alone ? t.aloneEffectsHint : t.effectsLoudHint, effects, (effects) => set({ effects }), cues.sample)}
      <Switch on={!off} title={alone ? t.sound : t.allSound} hint={t.allSoundHint} onChange={(on) => (onMute?.(), alone ? setLone({ off: !on }) : sound.mute(!on))} />
    </div>
  );
}

/** How loud this page itself is, for whoever hosts a game that no big screen plays: in the settings of the game. */
export const OwnSound = () => <><Volumes alone />{iPhone && <p class="fine">{t.iPhoneSilent}</p>}</>;

/** How loud everything is, in a panel beside the game: it goes on underneath, so that a change is heard at once. `alone`: on the page of somebody who plays alone, where a press beside the panel only closes it, and answers nothing. */
export function SoundButton({ alone = false }: { alone?: boolean }) {
  const quiet = useStore(muted), own = useStore(lone), off = alone ? own.off : quiet;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !document.querySelector("dialog[open]") && !box.current!.contains(e.target as Node) && setOpen(false);
    const press = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && setOpen(false);
    addEventListener("pointerdown", away);
    addEventListener("keydown", press);
    return () => (removeEventListener("pointerdown", away), removeEventListener("keydown", press));
  }, [open]);
  return (
    <div class="sound" ref={box}>
      <button type="button" class="round" aria-expanded={open} aria-label={t.soundPanel} title={t.soundPanel} onClick={() => setOpen(!open)}><Icon name={off ? "mute" : "sound"} /></button>
      {open && alone && <div class="beside" onClick={() => setOpen(false)} />}
      {open && <div class="card sound-panel"><Volumes alone={alone} />{alone ? iPhone && <p class="fine">{t.iPhoneSilent}</p> : <MusicButton onWall />}</div>}
    </div>
  );
}

/** The browser holds the sound of this page back: a touch anywhere starts it, also on these words. Not said of a wait that is over before anyone could read it. */
export function SoundWaits() {
  const waits = useStore(soundWaits);
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!waits) return setLong(false);
    const timer = setTimeout(() => setLong(true), 800);
    return () => clearTimeout(timer);
  }, [waits]);
  return waits && long ? <p class="lost waits" role="status"><Icon name="mute" />{t.soundWaits}</p> : null;
}

function MusicWindow({ onWall, onClose }: { onWall: boolean; onClose: () => void }) {
  const { choice: here, own, elsewhere } = useStore(music), off = useStore(muted), choice = elsewhere && !onWall ? "own" : here;
  const [heard, setHeard] = useState<Choice | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const hear = (what: Choice | null) => !onWall && (setHeard(what), listen(what));
  useEffect(() => () => void (!onWall && listen(null)), []);
  const choose = (what: Choice) => (hear(null), setMusic({ choice: what, stopped: false })); // who picks a song wants to hear it
  const take = async (chosen?: File) => {
    if (!chosen) return;
    hear(null);
    setFailed("");
    setBusy(true);
    await takeSong(chosen).catch((e) => setFailed(e instanceof NoSong ? { kind: t.songKind, big: t.songBig, room: t.songRoom }[e.why] : t.songKind));
    setBusy(false);
  };
  const row = (what: Choice, title: string, hint = "") => (
    <li key={what} class={choice === what ? "chosen" : ""}>
      <label><input type="radio" name="music" checked={choice === what} onChange={() => choose(what)} /><span><strong>{title}</strong>{hint && <small>{hint}</small>}</span></label>
      {!onWall && what !== "none" && (
        <button type="button" class="round tiny" disabled={off} aria-pressed={heard === what} aria-label={`${heard === what ? t.stopListening : t.listenTo}: ${title}`} title={heard === what ? t.stopListening : t.listenTo} onClick={() => hear(heard === what ? null : what)}>
          <Icon name={heard === what ? "pause" : "play"} />
        </button>
      )}
    </li>
  );
  return (
    <Dialog onClose={onClose} label={t.musicTitle}>
      <div class="music">
        <h2>{t.musicTitle}</h2>
        <p>{t.musicLead}</p>
        <Volumes onMute={() => hear(null)} />
        <ul>
          {row("game", t.gameMusic, t.gameMusicHint)}
          {Object.entries(HYMNS).map(([id, title]) => row(id as Choice, pick(title, lang.value), lang.value === "ro" ? title.en : ""))}
          {own && row("own", own.name, t.ownSong)}
          {row("none", t.noMusic)}
        </ul>
        {!inStoreApp && <div class="own-song">
          <div class="row">
            <button type="button" class="btn small quiet" disabled={busy} onClick={() => file.current?.click()}><Icon name="plus" />{own ? t.otherSong : t.addSong}</button>
            {own && <button type="button" class="btn small quiet" disabled={busy} onClick={() => (hear(null), void dropSong())}><Icon name="trash" />{t.dropSong}</button>}
          </div>
          <input ref={file} type="file" hidden accept="audio/*" onChange={({ currentTarget }) => (void take(currentTarget.files?.[0]), (currentTarget.value = ""))} />
          <p class="fine">{t.ownSongHint}</p>
          <p class="error" role="alert">{failed}</p>
        </div>}
        <p class="fine">{t.hymnsFree}</p>
      </div>
    </Dialog>
  );
}
