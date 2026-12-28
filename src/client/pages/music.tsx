import { useEffect, useRef, useState } from "preact/hooks";
import { pick } from "../../shared/text";
import { HYMNS, type Music, NoSong, dropSong, listen, music, setMusic, takeSong } from "../music";
import { cues } from "../cues";
import { sound } from "../sound";
import { useStore } from "../store";
import { Dialog, Icon, type IconName, Switch } from "../ui";
import { lang, t } from "../words";

export const muted = { get value() { return sound.muted; }, watch: sound.watch };

type Choice = Music["choice"];
const nameOf = ({ choice, own }: Music) => (choice === "game" ? t.gameMusic : choice === "none" ? t.noMusic : choice === "own" ? own!.name : pick(HYMNS[choice], lang.value));

/** Opens the window where the host picks the music. `onWall`: from the big screen itself, where a choice is heard at once. */
export function MusicButton({ onWall = false }: { onWall?: boolean }) {
  const now = useStore(music), off = useStore(muted);
  const [open, setOpen] = useState(false);
  return (
    <>
      {onWall ? <button type="button" class="round" aria-label={t.music} title={t.music} onClick={() => setOpen(true)}><Icon name="note" /></button>
        : <button type="button" class="btn small quiet music-now" onClick={() => setOpen(true)}><Icon name={off ? "mute" : "note"} /><span>{t.music}: {off ? t.soundIsOff : nameOf(now)}</span></button>}
      {open && <MusicWindow onWall={onWall} onClose={() => setOpen(false)} />}
    </>
  );
}

/** How loud the music is, how loud the effects are, and one switch for all of it. A short effect says how loud they have become. */
export function Volumes({ onMute }: { onMute?: () => void }) {
  const { choice, loud, effects } = useStore(music), off = useStore(muted);
  const slider = (icon: IconName, title: string, value: number, idle: boolean, set: (n: number) => void, done?: () => void) => (
    <label class="loud">
      <Icon name={icon} /><span>{title}</span><output>{value}</output>
      <input type="range" min="0" max="100" step="5" value={value} disabled={idle} style={{ "--part": `${value}%` }} onInput={(e) => set(Number(e.currentTarget.value))} onChange={done} />
    </label>
  );
  return (
    <div class="volumes">
      {slider("note", t.musicLoud, loud, off || choice === "none", (loud) => setMusic({ loud }))}
      {slider("effects", t.effectsLoud, effects, off, (effects) => setMusic({ effects }), cues.sample)}
      <Switch on={!off} title={t.allSound} hint={t.allSoundHint} onChange={(on) => (onMute?.(), sound.mute(!on))} />
    </div>
  );
}

function MusicWindow({ onWall, onClose }: { onWall: boolean; onClose: () => void }) {
  const { choice, own } = useStore(music), off = useStore(muted);
  const [heard, setHeard] = useState<Choice | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const hear = (what: Choice | null) => !onWall && (setHeard(what), listen(what));
  useEffect(() => () => void (!onWall && listen(null)), []);
  const choose = (what: Choice) => (hear(null), setMusic({ choice: what }));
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
        <div class="own-song">
          <div class="row">
            <button type="button" class="btn small quiet" disabled={busy} onClick={() => file.current?.click()}><Icon name="plus" />{own ? t.otherSong : t.addSong}</button>
            {own && <button type="button" class="btn small quiet" disabled={busy} onClick={() => (hear(null), void dropSong())}><Icon name="trash" />{t.dropSong}</button>}
          </div>
          <input ref={file} type="file" hidden accept="audio/*" onChange={({ currentTarget }) => (void take(currentTarget.files?.[0]), (currentTarget.value = ""))} />
          <p class="fine">{t.ownSongHint}</p>
          <p class="error" role="alert">{failed}</p>
        </div>
        <p class="fine">{t.hymnsFree}</p>
      </div>
    </Dialog>
  );
}
