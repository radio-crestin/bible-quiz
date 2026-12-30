/**
 * Makes what the games show out of a file that somebody sent: two sizes of it, with nothing of what was written in it about who made it, where and when.
 * Every file is taken for a hostile one. ffmpeg runs in a cage (cage.ts) with no network, none of our settings, and so much time, memory and disk. It opens only the file itself, as the one box it came in, with the few codecs that phones and cameras use; what it wrote is measured again.
 */
import { mkdir, readdir, stat } from "node:fs/promises";
import { constants, setPriority } from "node:os";
import { join } from "node:path";
import { LONGEST_VIDEO, type MediaKind, type Wrong, kindOf } from "../shared/media";

/** What is known of a finished one. `bytes`: of all its files. */
export interface Facts { kind: MediaKind; width: number; height: number; seconds?: number; sound?: boolean; bytes: number }
export class Unfit extends Error {
  constructor(readonly why: Wrong) { super(why); }
}

const LARGE = 1600, SMALL = 800; // the longest side of a picture, in pixels: on the big screen, and on a phone
const PIXELS = 120e6; // of a picture; and of one of a video's, a little more than 4K
const FRAME = 4096 * 2304;
const FILM = { large: { side: 1280, crf: 24, most: 1800 }, small: { side: 640, crf: 27, most: 450 } } as const; // kilobits a second
const SOUND = { large: 128, small: 64 } as const;
const HDR = /^(arib-std-b67|smpte2084)$/;

/** `megabytes`: of memory. `disk`: of one file that it writes. */
export interface Limits { minutes: number; megabytes: number; disk: number; threads: number }
export const LIMITS: Limits = { minutes: 15, megabytes: 1100, disk: 400, threads: 2 };

const programs = { ffmpeg: Bun.which("ffmpeg"), ffprobe: Bun.which("ffprobe") };
export const canMake = Boolean(programs.ffmpeg && programs.ffprobe);
/** A phone's HEIC is made of tiles. An ffmpeg from before version 8 gives one of them for the whole picture. */
const tiles = canMake && Number(/version n?(\d+)/.exec(Bun.spawnSync([programs.ffmpeg!, "-version"]).stdout.toString())?.[1] ?? 0) >= 8;

const running = new Set<Bun.Subprocess>();
/** Before this program ends: nothing goes on without it. */
export const halt = () => running.forEach((child) => child.kill("SIGKILL"));

/** Runs one of ffmpeg's programs until it ends, or is over its time or memory. `heard`: what it says as it goes. */
async function run(program: keyof typeof programs, args: string[], limits: Limits, heard?: (text: string) => void): Promise<string> {
  const { minutes, megabytes, disk, threads } = limits;
  const cage = [process.execPath, `${import.meta.dir}/cage.ts`, megabytes, Math.ceil(minutes * 60 * (threads + 1)), disk].map(String);
  const until = performance.now() + minutes * 60_000;
  const child = Bun.spawn([...cage, programs[program]!, ...args], { env: { BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: minutes * 60_000, killSignal: "SIGKILL" });
  running.add(child);
  try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch {} // it has ended already
  try {
    let said = "";
    const errors = new Response(child.stderr).text();
    const words = new TextDecoder();
    for await (const part of child.stdout as ReadableStream<Uint8Array>) {
      const text = words.decode(part, { stream: true });
      if (heard) heard(text);
      else if ((said += text).length > 1_000_000) child.kill("SIGKILL");
    }
    const code = await child.exited;
    if (child.signalCode && performance.now() > until - 500) throw new Unfit("long");
    if (code !== 0) throw new Error(`${program}: ${child.signalCode ?? code}: ${(await errors).slice(0, 300)}`);
    return said;
  } finally {
    running.delete(child);
  }
}

/** Only the file itself is opened, and only as the box it came in: a list inside it cannot lead to another file or to an address. */
const only = (box: string) => ["-protocol_whitelist", "file", "-codec_whitelist", CODECS, "-f", box];
const CODECS = "h264,hevc,av1,libdav1d,libaom-av1,vp8,vp9,libvpx,libvpx-vp9,mpeg4,msmpeg4v3,h263,mpeg2video,mjpeg,prores,aac,mp3,mp3float,opus,libopus,vorbis,ac3,eac3,alac,flac,amrnb,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_f32le,pcm_mulaw,pcm_alaw,adpcm_ms,adpcm_ima_wav,adpcm_ima_qt,dca,truehd,png,mov_text,subrip,ass,webvtt,text,pgssub,dvdsub"; // one that is not here stops everything: also the words under a film, which are left out

interface Stream { codec_type?: string; codec_name?: string; width?: number; height?: number; duration?: string; avg_frame_rate?: string; color_transfer?: string; sample_aspect_ratio?: string; side_data_list?: { rotation?: number }[]; disposition?: { attached_pic?: number } }

/** `folder`: where what is made goes; it holds nothing else. `done`: told how far it is, from 0 to 1. */
export async function make(file: string, folder: string, done: (part: number) => void = () => {}, limits = LIMITS): Promise<Facts> {
  await mkdir(folder, { recursive: true });
  const found = kindOf(new Uint8Array(await Bun.file(file).slice(0, 64).arrayBuffer()));
  if (!found) throw new Unfit("kind");
  try {
    const facts = found.kind === "picture" ? await picture(file, folder, found.box, limits) : await film(file, folder, found.box, done, limits);
    const sizes = await Promise.all((await readdir(folder)).map(async (name) => (await stat(join(folder, name))).size));
    return { ...facts, bytes: sizes.reduce((sum, n) => sum + n, 0) };
  } catch (error) {
    if (error instanceof Unfit) throw error;
    console.error(`not made: ${(error as Error).message}`);
    throw new Unfit("kind");
  }
}

type Made = Omit<Facts, "bytes">;

async function picture(file: string, folder: string, box: string, limits: Limits): Promise<Made> {
  let from = file;
  if (box !== "picture") { // a phone's HEIC, or AVIF
    if (!tiles) throw new Unfit("kind");
    from = join(folder, "still.png");
    await run("ffmpeg", ["-nostdin", "-v", "error", "-max_pixels", String(PIXELS), ...only(box), "-i", file, "-frames:v", "1", "-map_metadata", "-1", from], limits);
  }
  const sized = (side: number, quality: number) => new Bun.Image(from, { maxPixels: PIXELS }).resize(side, side, { fit: "inside", withoutEnlargement: true }).webp({ quality }).bytes();
  const large = await sized(LARGE, 82);
  await Bun.write(join(folder, "large.webp"), large);
  await Bun.write(join(folder, "small.webp"), await sized(SMALL, 76));
  if (from !== file) await Bun.file(from).delete();
  const { width, height } = await new Bun.Image(large).metadata();
  return { kind: "picture", width, height };
}

/** Its size with no side longer than `side`, in even numbers, as the format wants. */
export function fitted(width: number, height: number, side: number): [number, number] {
  const by = Math.min(1, side / Math.max(width, height)), even = (n: number) => Math.max(2, Math.round((n * by) / 2) * 2);
  return [even(width), even(height)];
}

async function film(file: string, folder: string, box: string, done: (part: number) => void, limits: Limits): Promise<Made> {
  const { streams = [], format = {} } = JSON.parse(await run("ffprobe", ["-v", "error", "-max_pixels", String(FRAME), ...only(box), "-show_streams", "-show_format", "-of", "json", file], { ...limits, minutes: 1 })) as { streams?: Stream[]; format?: { duration?: string; size?: string } };
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic), sound = streams.some((s) => s.codec_type === "audio");
  const seconds = Number(format.duration ?? video?.duration) || 0; // one recorded in a browser does not say
  if (!video?.width || !video.height || video.width * video.height > FRAME) throw new Unfit("kind");
  if (seconds > LONGEST_VIDEO) throw new Unfit("long");

  // As it is meant to be seen: a phone held upright writes a lying picture and "turn it"; some cameras write narrow dots.
  const [wide = 1, high = 1] = (video.sample_aspect_ratio ?? "1:1").split(":").map(Number), dots = wide > 0 && high > 0 ? wide / high : 1;
  const turned = Math.abs(Math.round((video.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? 0) / 90)) % 2 === 1;
  const seen = [video.width * dots, video.height] as [number, number];
  if (turned) seen.reverse();
  const [large, small] = [fitted(...seen, FILM.large.side), fitted(...seen, FILM.small.side)];
  const [frames = 0, per = 1] = (video.avg_frame_rate ?? "0/1").split("/").map(Number);
  const steps = [
    ...(frames / per > 31 ? ["fps=30"] : []),
    `scale=${large.join(":")}:flags=bicubic`,
    // The bright colours of a new phone, as an ordinary screen shows them: left as they are, they look washed out.
    ...(HDR.test(video.color_transfer ?? "") ? ["zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv"] : []),
    "format=yuv420p", "setsar=1",
  ];
  const source = seconds ? (Number(format.size ?? 0) * 8) / 1000 / seconds : Infinity; // kilobits a second: it never gets much larger than it was
  const out = (size: keyof typeof FILM) => {
    const { crf, most } = FILM[size], rate = Math.round(Math.min(most, Math.max(150, source * 1.2)));
    return ["-map", `[${size}]`, ...(sound ? ["-map", "0:a:0", "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", `${SOUND[size]}k`] : []),
      "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "high", "-crf", String(crf), "-maxrate", `${rate}k`, "-bufsize", `${rate * 2}k`, "-g", "60", "-threads", String(limits.threads),
      "-t", String(LONGEST_VIDEO + 5), "-map_metadata", "-1", "-map_chapters", "-1", "-metadata:s", "handler_name=", "-movflags", "+faststart", join(folder, `${size}.mp4`)];
  };
  let text = "";
  await run("ffmpeg", [
    "-nostdin", "-v", "error", "-progress", "pipe:1", "-threads", String(limits.threads), "-filter_threads", "1", "-filter_complex_threads", "1", "-max_pixels", String(FRAME), ...only(box), "-i", file,
    "-filter_complex", `[0:v:${streams.filter((s) => s.codec_type === "video").indexOf(video)}]${steps.join(",")},split=2[large][half];[half]scale=${small.join(":")}[small]`,
    ...out("large"), ...out("small"),
  ], limits, (said) => {
    const at = (text = (text + said).slice(-500)).match(/out_time_us=(\d+)/g)?.at(-1)?.split("=")[1];
    if (at && seconds) done(Math.min(0.99, Number(at) / 1e6 / seconds));
  });

  // What was made is what counts, not what the file said of itself. One that breaks off in the middle is taken as far as it goes.
  const made = JSON.parse(await run("ffprobe", ["-v", "error", ...only("mov"), "-show_format", "-of", "json", join(folder, "large.mp4")], { ...limits, minutes: 1 })) as { format?: { duration?: string } };
  const long = Number(made.format?.duration);
  if (!(long > 0.1)) throw new Unfit("kind");
  if (long > LONGEST_VIDEO) throw new Unfit("long");
  const still = join(folder, "still.png");
  await run("ffmpeg", ["-nostdin", "-v", "error", ...only("mov"), "-ss", String(Math.min(1, long / 3)), "-i", join(folder, "large.mp4"), "-frames:v", "1", still], { ...limits, minutes: 1 });
  await Bun.write(join(folder, "poster.webp"), await new Bun.Image(still).resize(SMALL, SMALL, { fit: "inside", withoutEnlargement: true }).webp({ quality: 74 }).bytes());
  await Bun.file(still).delete();
  return { kind: "video", width: large[0], height: large[1], seconds: Math.round(long * 10) / 10, sound };
}
