/** The sound of a browser (Web Audio), played by the phone: src/client/sound.ts and cues.ts use it as they are. */
import { AudioContext, AudioManager } from "react-native-audio-api";
import { Song } from "./song";

// Beside other apps' music, and silent when the phone is: as a game is.
AudioManager.setSystemOptions({ ios: { category: "ambient", options: ["mixWithOthers"] } });
/** What keeps many sounds at once from crackling: here there is no compressor for it, so the loudest of them only bend. */
const BENDS = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1, loud = Math.abs(x); return Math.sign(x) * (loud < 0.7 ? loud : 0.7 + 0.26 * Math.tanh((loud - 0.7) / 0.26)); });
Object.assign(globalThis, {
  Audio: Song,
  AudioContext: class extends AudioContext {
    createDynamicsCompressor() { const shaper = this.createWaveShaper(); shaper.curve = BENDS; return shaper; }
    createMediaElementSource(song: any): any { return (song as Song).through(this); }
  },
});
