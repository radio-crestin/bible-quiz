/** Sends a person's picture or video to the site, piece by piece, and goes on by itself after the line was lost. */
import { FIRST_PIECE, MOST_BYTES, type MediaKind, PIECE, type Standing, WRITE_TO, kindOf } from "../shared/media";
import type { Slide } from "../shared/quiz";
import { Failed, call } from "./api";
import { store } from "./store";
import { num, t } from "./words";
import { fill } from "./words-look";

/** An upload goes with its slide wherever that is moved, and is not a part of what is saved. */
export const COMING = Symbol("upload");
export type Busy = Slide & { [COMING]?: Upload };
export const uploadOf = (slide: Slide) => (slide as Busy)[COMING];

const mega = (bytes: number) => num(Math.ceil((bytes / 1024 / 1024) * 10) / 10);
export const tooBig = (bytes?: number) => fill(bytes ? t.bigFile : t.bigFileNoSize, { size: bytes ? mega(bytes) : "", email: WRITE_TO });
const RESTS = [1000, 2000, 4000, 8000, 15_000];

export class Upload {
  /** `part`: how much of it was sent, from 0 to 1. `wrong`: why it stopped for good. */
  readonly now = store<{ part: number; waits: boolean; wrong?: string }>({ part: 0, waits: false });
  readonly preview: string;
  private over = false;
  private id = "";

  constructor(readonly file: File, readonly kind: MediaKind, private readonly done: (upload: Upload, media: { id: string; kind: MediaKind }) => void) {
    this.preview = kind === "picture" ? URL.createObjectURL(file) : "";
    void this.send();
  }

  /** What is wrong with a file before anything of it is sent. */
  static async look(file: File, only?: MediaKind): Promise<{ kind: MediaKind } | { wrong: string }> {
    if (file.size > MOST_BYTES) return { wrong: tooBig(file.size) };
    const found = kindOf(new Uint8Array(await file.slice(0, 64).arrayBuffer().catch(() => new ArrayBuffer(0))));
    if (!found) return { wrong: only ? t.onlyFilm : t.wrongFile };
    return only && found.kind !== only ? { wrong: t.onlyFilm } : { kind: found.kind };
  }

  get going() {
    return !this.over && !this.now.value.wrong;
  }

  stop() {
    if (this.preview) URL.revokeObjectURL(this.preview);
    if (this.over) return;
    this.over = true;
    if (this.id) void call("DELETE", `/api/media/${this.id}`).catch(() => {});
  }

  private async send() {
    const { file } = this;
    let at = 0, size = FIRST_PIECE, failed = 0;
    while (!this.over) {
      try {
        if (!this.id) this.id = (await call<{ id: string }>("POST", "/api/media", { size: file.size })).id;
        if (this.over) return void call("DELETE", `/api/media/${this.id}`).catch(() => {});
        const began = Date.now();
        const { at: there } = await this.piece(at, file.slice(at, at + size));
        // As much at a time as this line carries in about two seconds.
        size = Math.round(Math.min(PIECE, Math.max(FIRST_PIECE / 2, size * Math.min(2, 2000 / Math.max(1, Date.now() - began)))));
        at = there;
        failed = 0;
        if (this.over) return;
        this.now.set({ part: at / file.size, waits: false });
        if (at < file.size) continue;
        this.over = true;
        return this.done(this, { id: this.id, kind: this.kind });
      } catch (e) {
        if (this.over) return;
        const fault = e instanceof Failed ? e.fault : "gone";
        if (!["offline", "server", "slow", "away"].includes(fault) || (!this.id && failed > 2)) return this.fail(e);
        this.now.set({ part: at / file.size, waits: true });
        size = FIRST_PIECE / 2;
        await new Promise((ok) => setTimeout(ok, RESTS[Math.min(failed++, RESTS.length - 1)]));
      }
    }
  }

  private fail(e: unknown) {
    this.over = true;
    this.now.set({ ...this.now.value, waits: false, wrong: e instanceof Failed ? e.words : t.wrongFile }); // else the file itself could not be read any more
  }

  /** With how much of it has left already, so that the bar moves on a slow line too. */
  private piece(at: number, bytes: Blob) {
    return new Promise<{ at: number }>((ok, no) => {
      const ask = new XMLHttpRequest();
      ask.open("PUT", `/-/media/${this.id}?at=${at}`);
      ask.timeout = 60_000;
      ask.upload.onprogress = (e) => !this.over && this.now.set({ part: (at + Math.min(e.loaded, bytes.size)) / this.file.size, waits: false });
      ask.onerror = ask.ontimeout = ask.onabort = () => no(new Failed("offline"));
      ask.onload = () => {
        const said = (() => { try { return JSON.parse(ask.responseText) as { at?: number; error?: string }; } catch { return {}; } })();
        if (ask.status === 200 && said.at !== undefined) ok({ at: said.at });
        else no(new Failed(said.error ?? "server"));
      };
      ask.setRequestHeader("content-type", "application/octet-stream");
      ask.send(bytes);
    });
  }
}

/** Where each file of the quiz stands, asked again and again while one is still being made ready. */
export const standings = store<Record<string, Standing>>({});
/** What a slide had before a new file took its place, by the new one's id: it comes back if the new one cannot be read. */
export const replaced = new Map<string, NonNullable<Extract<Slide, { type: "question" }>["media"]>>();
/** Why the file that was to take the place of this one did not. */
export const notes = store<Record<string, string>>({});
export const whyFailed = (standing?: Standing) => ({ kind: t.wrongFile, long: t.longFilm, lost: t.lostFile })[standing?.why ?? "kind"];
let asking = false;
export async function askStandings(ids: string[]) {
  const open = () => ids.filter((id) => !["ready", "failed"].includes(standings.value[id]?.state ?? ""));
  if (asking || !open().length) return;
  asking = true;
  const said = await call<Record<string, Standing>>("GET", `/api/media?ids=${open().join(",")}`).catch(() => null);
  asking = false;
  if (said) standings.set({ ...standings.value, ...Object.fromEntries(open().map((id) => [id, said[id] ?? { state: "failed", why: "lost" }])), ...said });
}
