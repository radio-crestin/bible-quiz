/** The sound of a browser (Web Audio), played by the phone: src/client/sound.ts and cues.ts use it as they are. */
import { AudioContext, AudioManager } from "react-native-audio-api";

// Beside other apps' music, and silent when the phone is: as a game is.
AudioManager.setSystemOptions({ ios: { category: "ambient", options: ["mixWithOthers"] } });
Object.assign(globalThis, { AudioContext });
