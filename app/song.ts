/** A song that plays round and round, as the website's `new Audio()` does it: a hymn of the site's, kept on the phone once it was heard. src/client/music.ts starts and stops it. */
import type { AudioBufferSourceNode, AudioContext, GainNode } from "react-native-audio-api";
import { kept } from "./kept";

export class Song {
  loop = false; preload = ""; duration = 0;
  onloadeddata: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private its = "";
  private now: AudioBufferSourceNode | null = null;
  private way: { audio: AudioContext; out: GainNode } | null = null;
  /** Its way out: what the website makes of a player with `createMediaElementSource`. */
  through(audio: AudioContext) { const out = audio.createGain(); this.way = { audio, out }; return out; }
  get src() { return this.its; }
  set src(to: string) { if (to !== this.its) (this.pause(), (this.its = to)); }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  load() {}
  async play() {
    const its = this.its, way = this.way;
    if (!its || !way || this.now) return;
    const song = await way.audio.decodeAudioData(await kept(its));
    if (its !== this.its || this.now) return; // another one was chosen meanwhile, or none
    const source = (this.now = way.audio.createBufferSource());
    source.buffer = song;
    source.loop = this.loop;
    source.connect(way.out);
    source.start();
  }
  pause() { this.now?.stop(); this.now = null; }
}
