/** Where the finished files stay: a private bucket (S3). Browsers load them from its own address, each with a link that ends, so that no video passes through the site or what stands before it. */
import { join } from "node:path";
import type { S3Client } from "bun";

/** The names a file's versions may have. Only these are ever linked to. `facts.json` goes last: where it is, all of them are. */
export const NAMES = ["large.webp", "small.webp", "large.mp4", "small.mp4", "poster.webp"] as const;
export const FACTS = "facts.json";
/** A link is given out for half of its time, so that whoever gets one can still see a long video with it to its end. */
export const LINK_S = 4 * 3600;
const TYPES = { webp: "image/webp", mp4: "video/mp4", json: "application/json" } as const;

export class Bucket {
  constructor(private readonly s3: S3Client) {}

  /** Puts what is in the folder under `id`. */
  async put(id: string, folder: string) {
    for (const name of [...NAMES, FACTS]) {
      const file = Bun.file(join(folder, name));
      if (await file.exists()) await this.s3.write(`${id}/${name}`, file, { type: TYPES[name.split(".")[1] as keyof typeof TYPES] });
    }
  }

  /** What is known of it, or null when it is not there. A bucket that does not answer is an error, not a "no". */
  async facts(id: string): Promise<string | null> {
    try {
      return await this.s3.file(`${id}/${FACTS}`).text();
    } catch (error) {
      if ((error as { code?: string }).code === "NoSuchKey") return null;
      throw error;
    }
  }

  link = (id: string, name: (typeof NAMES)[number]) => this.s3.presign(`${id}/${name}`, { expiresIn: LINK_S, method: "GET" });

  /** What is known of it goes last: one that broke off in the middle is found again, and dropped once more. */
  async drop(id: string) {
    for (const name of [...NAMES, FACTS]) await this.s3.delete(`${id}/${name}`);
  }
}
