/** Where the recorded sounds, the game's music and the hymns are (docs/sounds.md, docs/hymns.md). In the app the sounds are in the app itself: sound-files.native.ts. */
const SOUNDS = import.meta.glob<string>(["./sounds/*.mp3", "./tunes/*.mp3"], { eager: true, query: "?url", import: "default" });
const HYMNS = import.meta.glob<string>("./hymns/*.mp3", { eager: true, query: "?url", import: "default" });

/** `name`: "sounds/join", "tunes/think-1". */
export const bufferOf = (name: string, audio: AudioContext): Promise<AudioBuffer> => fetch(SOUNDS[`./${name}.mp3`]!).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((all) => audio.decodeAudioData(all));
export const hymnAt = (name: string) => HYMNS[`./hymns/${name}.mp3`]!;
