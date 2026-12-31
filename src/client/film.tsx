/** The pictures and videos of a game, on a phone and on the big screen. */
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Shown } from "../shared/media";
import type { View } from "../shared/protocol";
import { type Live, serverNow } from "./live";
import { sound } from "./sound";
import { useStore } from "./store";
import { Dialog, Icon, Words } from "./ui";
import { t } from "./words";

const STUCK_MS = 15_000; // a video that stands still for so long is not waited for
const LATE_S = 3; // whoever comes later than this into a video, as after a reload, goes on where the others are

/** One player for every video: Safari lets a page start one with its sound only in a player that a touch has opened. */
let player: HTMLVideoElement | null = null;
const opened = () => {
  if (!player) {
    player = document.createElement("video");
    player.playsInline = true;
    player.preload = "auto";
    player.disablePictureInPicture = true;
    player.setAttribute("disableremoteplayback", "");
  }
  return player;
};
for (const touch of ["pointerdown", "touchend", "click", "keydown"]) addEventListener(touch, () => void (opened().hasAttribute("src") || player!.load()), { capture: true, passive: true });

/** Begins to load what comes next, while the answer before it is read: on a slow line it then starts at once. */
export function useSoon(view: View | null) {
  const next = view?.soon, address = next && (view.role === "screen" ? next.large : next.small);
  useEffect(() => {
    if (!address || !playsFilm(view!)) return;
    if (next.kind === "picture") return void (new Image().src = address);
    const video = opened();
    if (video.isConnected || video.getAttribute("src") === address) return;
    video.muted = true;
    video.src = address;
    video.load();
  }, [address]);
}

const silent = { get value() { return sound.silent; }, watch: sound.watch };

/** Whether this page plays the game's videos: each player's own, but in one room with a big screen only that one. */
const playsFilm = (view: View) => view.role === "screen" || Boolean(view.spread) || !view.screens;

/**
 * A video, from its start to its end, and then the word that it is over here. One that cannot be loaded, or stands still, is over too: the game waits for nobody's line.
 * A page that does not make the game's sound plays it without its own, until someone wants it there.
 */
export function Film({ view, say }: { view: View; say: Live["say"] }) {
  const film = view.slide!.media, here = Boolean(film) && playsFilm(view), wall = view.role === "screen";
  const off = useStore(silent);
  const [stage, setStage] = useState<"loads" | "plays" | "over" | "off">("loads");
  const [asked, setAsked] = useState(false), wants = wall || Boolean(view.sounds) || asked; // its sound
  const [refused, setRefused] = useState(false); // by the browser, until a touch
  const [part, setPart] = useState(0);
  const box = useRef<HTMLDivElement>(null), stopped = useRef(view.stopped);
  stopped.current = view.stopped;
  const done = useRef(false);
  const over = (how: "over" | "off") => {
    if (done.current) return;
    done.current = true;
    player?.pause();
    setStage(how);
    say({ t: "watched", index: view.index });
  };
  const start = (video: HTMLVideoElement) => void video.play().catch((e: Error) => {
    if (e.name !== "NotAllowedError" || video.muted) return; // an error of the file itself is told by its own event
    setRefused(true);
    video.muted = true;
    void video.play().catch(() => {});
  });

  useLayoutEffect(() => {
    if (!here) return;
    const video = opened(), at = new AbortController(), on = (name: string, then: () => void) => video.addEventListener(name, then, { signal: at.signal });
    let moved = Date.now(), last = -1, tries = 0;
    const late = (serverNow() - view.since) / 1000; // as this page came to it: how long it then loads is no part of that
    const load = (src: string) => {
      if (video.getAttribute("src") !== src || video.error) video.src = src;
      if (!stopped.current) start(video);
    };
    const begin = () => {
      if (late > LATE_S && late < video.duration - 1 && !tries) video.currentTime = late;
    };
    on("loadedmetadata", begin);
    if (video.readyState > 0 && video.getAttribute("src") === (wall ? film!.large : film!.small)) begin();
    on("playing", () => done.current || setStage("plays"));
    on("ended", () => over("over"));
    on("error", () => {
      if (!video.hasAttribute("src")) return;
      if (++tries > 1) return over("off");
      load(film!.small); // once more, and then the light one
    });
    const look = setInterval(() => {
      if (done.current) return;
      if (video.currentTime !== last || stopped.current) (moved = Date.now()), (last = video.currentTime);
      setPart(video.duration ? video.currentTime / video.duration : 0);
      if (Date.now() - moved > STUCK_MS) over("off");
      else if (video.paused && !video.ended && !stopped.current && document.visibilityState === "visible") start(video); // the phone stopped it, as for a call
    }, 250);
    video.poster = film!.poster!;
    video.muted = true;
    load(wall ? film!.large : film!.small);
    box.current!.prepend(video);
    // Whoever was away from the others comes back to where they are now, and keeps nobody waiting.
    if (view.way !== "alone") document.addEventListener("visibilitychange", () => {
      const now = (serverNow() - view.since) / 1000;
      if (document.visibilityState === "visible" && !stopped.current && !done.current && video.duration && now > video.currentTime + LATE_S) video.currentTime = Math.min(now, video.duration - 0.1);
    }, { signal: at.signal });
    return () => {
      at.abort();
      clearInterval(look);
      video.pause();
      video.removeAttribute("src");
      video.removeAttribute("poster");
      video.load();
      video.remove();
      sound.film(false);
    };
  }, [here, view.index]);
  const loud = here && wants && !off && Boolean(film?.sound);
  useLayoutEffect(() => {
    if (!here || stage === "over" || stage === "off") return sound.film(false);
    player!.muted = !loud || refused;
    sound.film(loud);
    if (loud && !refused && !stopped.current && player!.paused) start(player!);
  }, [here, loud, refused, stage]);
  useEffect(() => {
    if (!here || stage === "over" || stage === "off") return;
    if (view.stopped) player!.pause();
    else if (player!.paused) start(player!);
  }, [view.stopped]);

  if (!film) return null;
  const ends = stage === "over" || stage === "off";
  const quiet = film.sound && !ends && here && !off && (refused || !wants);
  return (
    <div class="film" style={{ "--wide": film.width, "--high": film.height }}>
      <div class={`film-box ${ends ? "ended" : ""}`} ref={box}>
        {!here && <img src={film.poster} alt="" />}
        {here && stage === "loads" && <p class="film-says" role="status">{t.filmLoads}</p>}
        {(!here || ends) && <p class="film-says" role="status">{!here ? t.onWall : stage === "off" ? t.filmOff : wall ? "" : t.filmWaits}</p>}
        {quiet && <button type="button" class="film-sound" aria-label={t.filmSound} title={t.filmSound} onClick={() => (setAsked(true), setRefused(false))}><Icon name="sound" /><span>{t.filmSound}</span></button>}
        {here && <i class="film-line" style={{ "--part": ends ? 1 : part }} />}
      </div>
      {here && !wall && view.spread && !ends && view.way !== "alone" && <button type="button" class="link" onClick={() => over("over")}>{t.filmSkip}</button>}
    </div>
  );
}

/** A question's picture. One that does not load leaves its place to the question. On a phone a press shows it as large as the screen. */
export function Look({ of, large = false }: { of: Shown; large?: boolean }) {
  const [gone, setGone] = useState(false), [open, setOpen] = useState(false);
  if (gone) return null;
  const image = (src: string) => <img src={src} alt={t.picture} width={of.width} height={of.height} decoding="async" onError={() => setGone(true)} />;
  if (large) return <div class="look">{image(of.large)}</div>;
  return (
    <>
      <button type="button" class="look" aria-label={t.pictureLarge} title={t.pictureLarge} onClick={() => setOpen(true)}>{image(of.small)}</button>
      {open && <Dialog label={t.picture} onClose={() => setOpen(false)}><div class="look-large">{image(of.large)}</div></Dialog>}
    </>
  );
}

/** A video on a page of its own, or before its question. */
export function Watch({ view, say }: { view: View; say: Live["say"] }) {
  const { text, type } = view.slide!;
  return (
    <main class="watch">
      {text ? (text.ro || text.en) && <h1><Words of={text} /></h1> : type === "question" && <h1><Icon name="ear" />{t.listen}</h1>}
      <Film key={view.index} view={view} say={say} />
    </main>
  );
}
