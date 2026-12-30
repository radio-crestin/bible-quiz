/** Pictures and videos that people add to their quizzes: what the pages, the site and the program that keeps the files (src/files.ts) all go by. */

export const KINDS = ["picture", "video"] as const;
export type MediaKind = (typeof KINDS)[number];
/** Its id cannot be guessed: whoever has it was shown the file. */
export const MEDIA_ID = /^[0-9a-f]{32}$/;

/** The largest file, in bytes: 100 MB, also as those count who take 1,024 for a thousand. */
export const MOST_BYTES = 100 * 1024 * 1024;
/** Where to write for more. */
export const WRITE_TO = "contact@versete-biblice.ro";
/** A file is sent in pieces: Cloudflare takes 100 MB at once, and what stands before the site waits a minute at most for each request. A slow phone sends small ones. */
export const PIECE = 2 * 1024 * 1024, FIRST_PIECE = 128 * 1024;
/** The longest video, in seconds. */
export const LONGEST_VIDEO = 3600;

/** Why a file is not taken: it is no picture or video that can be read here, it is too long, or it was lost on its way. */
export type Wrong = "kind" | "long" | "lost";

/** A picture or a video as the pages show it: the addresses of its two sizes, and of a still picture of a video. */
export interface Shown { kind: MediaKind; large: string; small: string; poster?: string; width: number; height: number; seconds?: number; sound?: boolean }

/** Where a file is on its way: still being sent, being made ready, ready, or refused. `done`: how much of that, from 0 to 1. `waits`: nobody makes it ready now. */
export interface Standing { state: "coming" | "making" | "ready" | "failed"; kind?: MediaKind; done?: number; waits?: boolean; why?: Wrong; shown?: Shown }

const starts = (bytes: Uint8Array, text: string, at = 0) => [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));
/** The kinds of still pictures that come in the same box as an MP4. */
const STILL = /^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|avif|avis)$/;

/**
 * What a file is by its first bytes, whatever its name says, and in which box it comes. Null: nothing that is taken here.
 * Lists of other files (HLS, DASH, concat) and pictures that are programs (SVG) are not: they could name an address or another file.
 */
export function kindOf(bytes: Uint8Array): { kind: MediaKind; box: "mov" | "matroska" | "avi" | "picture" } | null {
  const picture = { kind: "picture", box: "picture" } as const;
  if (bytes.length < 12) return null;
  if ((bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || starts(bytes, "\x89PNG\r\n\x1a\n") || starts(bytes, "GIF87a") || starts(bytes, "GIF89a")) return picture;
  if (starts(bytes, "RIFF") && starts(bytes, "WEBP", 8)) return picture;
  if (starts(bytes, "RIFF") && starts(bytes, "AVI ", 8)) return { kind: "video", box: "avi" };
  if (starts(bytes, "ftyp", 4)) return STILL.test(String.fromCharCode(...bytes.subarray(8, 12))) ? { kind: "picture", box: "mov" } : { kind: "video", box: "mov" };
  if (["moov", "mdat", "wide", "free", "skip"].some((box) => starts(bytes, box, 4))) return { kind: "video", box: "mov" }; // QuickTime, from before it said its name
  if (starts(bytes, "\x1a\x45\xdf\xa3")) return { kind: "video", box: "matroska" };
  return null;
}
