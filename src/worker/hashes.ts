import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** What a phone or a browser proves itself with: made here or there, and only its hash is kept. */
export const newSecret = () => randomBytes(18).toString("base64url");
export const secretHash = (secret: string) => createHash("sha256").update(secret).digest("hex");
export const matches = (secret: unknown, hash: string) =>
  typeof secret === "string" && timingSafeEqual(Buffer.from(secretHash(secret)), Buffer.from(hash));
