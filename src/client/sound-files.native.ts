/** The recorded sounds, in the app itself: they are there at once, also on a slow line. The music and the hymns come from the site: app/kept.ts. */
import { kept } from "../../app/kept";

const SOUNDS: Record<string, number> = {
  "alone-answers": require("./sounds/alone-answers.mp3"),
  "alone-base": require("./sounds/alone-base.mp3"),
  "alone-board": require("./sounds/alone-board.mp3"),
  "alone-built": require("./sounds/alone-built.mp3"),
  "alone-charge": require("./sounds/alone-charge.mp3"),
  "alone-holds": require("./sounds/alone-holds.mp3"),
  "alone-land": require("./sounds/alone-land.mp3"),
  "alone-land-lost": require("./sounds/alone-land-lost.mp3"),
  "alone-last": require("./sounds/alone-last.mp3"),
  "alone-question": require("./sounds/alone-question.mp3"),
  "alone-right": require("./sounds/alone-right.mp3"),
  "alone-tower": require("./sounds/alone-tower.mp3"),
  "alone-win": require("./sounds/alone-win.mp3"),
  "alone-wrong": require("./sounds/alone-wrong.mp3"),
  "answers": require("./sounds/answers.mp3"),
  "base": require("./sounds/base.mp3"),
  "board": require("./sounds/board.mp3"),
  "boom1": require("./sounds/boom1.mp3"),
  "boom2": require("./sounds/boom2.mp3"),
  "boom3": require("./sounds/boom3.mp3"),
  "boom4": require("./sounds/boom4.mp3"),
  "built": require("./sounds/built.mp3"),
  "charge": require("./sounds/charge.mp3"),
  "climb": require("./sounds/climb.mp3"),
  "hold": require("./sounds/hold.mp3"),
  "holds": require("./sounds/holds.mp3"),
  "join": require("./sounds/join.mp3"),
  "land": require("./sounds/land.mp3"),
  "land-lost": require("./sounds/land-lost.mp3"),
  "last": require("./sounds/last.mp3"),
  "question": require("./sounds/question.mp3"),
  "right": require("./sounds/right.mp3"),
  "roll": require("./sounds/roll.mp3"),
  "roll-long": require("./sounds/roll-long.mp3"),
  "second": require("./sounds/second.mp3"),
  "third": require("./sounds/third.mp3"),
  "tower": require("./sounds/tower.mp3"),
  "win": require("./sounds/win.mp3"),
  "wrong": require("./sounds/wrong.mp3"),
};

/** `name`: "sounds/join", "tunes/think-1". */
export const bufferOf = async (name: string, audio: AudioContext): Promise<AudioBuffer> => audio.decodeAudioData((name.startsWith("sounds/") ? SOUNDS[name.slice("sounds/".length)] : await kept(name)) as unknown as ArrayBuffer);
/** For app/song.ts. */
export const hymnAt = (name: string) => `hymns/${name}`;
