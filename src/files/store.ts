/** Where the finished files stay. This is all that would change if they were kept elsewhere, as in R2: put, read, open and drop. */
import { mkdir, readdir, rename, rm, statfs } from "node:fs/promises";
import { join } from "node:path";

export interface Store {
  /** All the files of a folder become those of `id`, whole or not at all. The folder is gone afterwards. */
  put(id: string, folder: string): Promise<void>;
  text(id: string, name: string): Promise<string | null>;
  /** One of them for a browser, also in parts: a video is asked for so. Or the way to it, as a link that ends. */
  open(id: string, name: string, request: Request): Promise<Response | null>;
  drop(id: string): Promise<void>;
  /** Bytes that are still free, or null where that has no end. */
  room(): Promise<number | null>;
}

const NAME = /^[a-z]+\.(webp|mp4)$/;
const TYPES: Record<string, string> = { webp: "image/webp", mp4: "video/mp4" };
/** They never change, and only browsers may keep them: a file that is deleted here is then nowhere else for long. */
export const HEADERS = {
  "cache-control": "private, max-age=86400, immutable",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
  "cross-origin-resource-policy": "same-site",
  "x-robots-tag": "noindex, noimageindex",
  "referrer-policy": "no-referrer",
};

/** In a folder of this machine. */
export class Folder implements Store {
  constructor(private readonly at: string) {}

  private of(id: string) {
    return join(this.at, id.slice(0, 2), id);
  }

  async put(id: string, folder: string) {
    await mkdir(join(this.at, id.slice(0, 2)), { recursive: true });
    await rm(this.of(id), { recursive: true, force: true });
    await rename(folder, this.of(id));
  }

  text = (id: string, name: string) => Bun.file(join(this.of(id), name)).text().catch(() => null);

  async open(id: string, name: string, request: Request) {
    const file = Bun.file(join(this.of(id), name));
    if (!NAME.test(name) || !(await file.exists())) return null;
    return part(file, request, { ...HEADERS, "content-type": TYPES[name.split(".")[1]!]! });
  }

  drop = (id: string) => rm(this.of(id), { recursive: true, force: true });

  async room() {
    await mkdir(this.at, { recursive: true });
    const { bavail, bsize } = await statfs(this.at);
    return bavail * bsize;
  }

  /** For tests. */
  async all(): Promise<string[]> {
    const few = await readdir(this.at).catch(() => []);
    return (await Promise.all(few.map((some) => readdir(join(this.at, some))))).flat();
  }
}

/** The part of a file that was asked for: Safari plays a video only so. */
export function part(file: Blob, request: Request, headers: Record<string, string>): Response {
  const all = { ...headers, "accept-ranges": "bytes" }, { size } = file;
  const only = request.method === "HEAD";
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (!asked || !(asked[1] || asked[2])) return new Response(only ? null : file, { headers: { ...all, ...(only && { "content-length": String(size) }) } });
  const from = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]));
  const to = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (from > to || from >= size) return new Response(null, { status: 416, headers: { ...all, "content-range": `bytes */${size}` } });
  return new Response(only ? null : file.slice(from, to + 1), { status: 206, headers: { ...all, "content-range": `bytes ${from}-${to}/${size}`, "content-length": String(to - from + 1) } });
}
