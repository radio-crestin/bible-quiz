/** @jsxImportSource react */
/** A question's video, played by the phone: src/client/film.tsx opens, starts and stops it as it does a browser's own. */
import { type VideoPlayer, VideoView, createVideoPlayer } from "expo-video";
import type { ReactNode } from "react";
import { SITE } from "./site";

type Then = (event: { type: string }) => void;
export class Film {
  private readonly player: VideoPlayer = createVideoPlayer(null);
  private readonly hear = new Map<string, Set<Then>>();
  private its: string | null = null;
  private view: { remove(): void } | null = null;
  private seen = false;
  playsInline = true; preload = "auto"; disablePictureInPicture = true; poster = ""; error: object | null = null; ended = false; readyState = 0;
  constructor() {
    this.player.audioMixingMode = "mixWithOthers";
    this.player.addListener("sourceLoad", () => { this.readyState = 1; this.tell("loadedmetadata"); });
    this.player.addListener("playingChange", ({ isPlaying }) => { if (isPlaying) (this.ended = false), this.tell("playing"); });
    this.player.addListener("playToEnd", () => { this.ended = true; this.tell("ended"); });
    this.player.addListener("statusChange", ({ status, error }) => { if (status === "error") (this.error = error ?? {}), this.tell("error"); });
  }
  private tell(type: string) { this.hear.get(type)?.forEach((then) => then({ type })); }
  addEventListener(name: string, then: Then, { signal }: { signal?: AbortSignal } = {}) {
    const all = this.hear.get(name) ?? this.hear.set(name, new Set()).get(name)!;
    all.add(then);
    signal?.addEventListener("abort", () => all.delete(then));
  }
  get isConnected() { return this.view !== null; }
  get src() { return this.its ?? ""; }
  set src(to: string) { this.its = to; [this.error, this.ended, this.readyState] = [null, false, 0]; void this.player.replaceAsync(to.startsWith("/") ? SITE + to : to); }
  getAttribute(name: string) { return name === "src" ? this.its : null; }
  hasAttribute(name: string) { return name === "src" && this.its !== null; }
  setAttribute() {}
  removeAttribute(name: string) { if (name === "src") (this.its = null), void this.player.replaceAsync(null); }
  load() {}
  async play() { this.player.play(); }
  pause() { this.player.pause(); }
  get paused() { return !this.player.playing; }
  get muted() { return this.player.muted; }
  set muted(is: boolean) { this.player.muted = is; }
  get duration() { return this.player.duration; }
  get currentTime() { return this.player.currentTime; }
  set currentTime(at: number) { this.player.currentTime = at; }
  /** Put into a part of the screen (app/handle.ts), and taken out again. */
  shownIn(view: { remove(): void }) { this.view = view; this.seen = true; }
  remove() { this.view?.remove(); this.view = null; }
  drawn(): ReactNode { return this.seen ? <VideoView player={this.player} nativeControls={false} contentFit="contain" allowsPictureInPicture={false} style={{ position: "absolute", inset: 0 }} /> : null; }
}
