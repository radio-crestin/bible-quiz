/**
 * The recorded sounds, in the app itself: they are there at once, also on a slow line. The game's music, some megabytes, and the hymns come from the site:
 * each tune when it is played for the first time, and from then on it is kept on the phone, under a name that says what is in it, so that another one under the same name is asked for.
 */
import { Directory, File, Paths } from "expo-file-system";
import { SITE } from "../../app/site";

const TUNES = require("../../app/.made/tunes.json") as Record<string, string>;
const SOUNDS: Record<string, number> = {
  "alone-answers": require("./sounds/alone-answers.mp3"),
  "alone-board": require("./sounds/alone-board.mp3"),
  "alone-last": require("./sounds/alone-last.mp3"),
  "alone-question": require("./sounds/alone-question.mp3"),
  "alone-right": require("./sounds/alone-right.mp3"),
  "alone-win": require("./sounds/alone-win.mp3"),
  "alone-wrong": require("./sounds/alone-wrong.mp3"),
  "answers": require("./sounds/answers.mp3"),
  "board": require("./sounds/board.mp3"),
  "boom1": require("./sounds/boom1.mp3"),
  "boom2": require("./sounds/boom2.mp3"),
  "boom3": require("./sounds/boom3.mp3"),
  "boom4": require("./sounds/boom4.mp3"),
  "climb": require("./sounds/climb.mp3"),
  "hold": require("./sounds/hold.mp3"),
  "join": require("./sounds/join.mp3"),
  "last": require("./sounds/last.mp3"),
  "question": require("./sounds/question.mp3"),
  "right": require("./sounds/right.mp3"),
  "roll": require("./sounds/roll.mp3"),
  "roll-long": require("./sounds/roll-long.mp3"),
  "second": require("./sounds/second.mp3"),
  "third": require("./sounds/third.mp3"),
  "win": require("./sounds/win.mp3"),
  "wrong": require("./sounds/wrong.mp3"),
};

async function kept(tune: string): Promise<string> {
  const folder = new Directory(Paths.cache, "tunes"), file = new File(folder, `${tune}-${TUNES[tune]}.mp3`);
  if (file.exists) return file.uri;
  folder.create({ idempotent: true, intermediates: true });
  const coming = new File(folder, `${tune}.part`);
  await File.downloadFileAsync(`${SITE}/tunes/${tune}.mp3`, coming, { idempotent: true });
  for (const one of folder.list()) if (one.name.startsWith(`${tune}-`)) one.delete(); // as it was before
  await coming.move(file);
  return file.uri;
}
/** `name`: "sounds/join", "tunes/think-1". */
export async function bufferOf(name: string, audio: AudioContext): Promise<AudioBuffer> {
  const [kind, one] = name.split("/") as [string, string];
  return audio.decodeAudioData((kind === "tunes" ? await kept(one) : SOUNDS[one]) as unknown as ArrayBuffer);
}
export const hymnAt = (name: string) => `/hymns/${name}.mp3`;
