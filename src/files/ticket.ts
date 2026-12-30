/** What the site gives a browser to send one file with. The program that takes it (src/files.ts) knows no accounts: this says that the site agreed, to which file, how large, and until when. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { MEDIA_ID } from "../shared/media";

export interface Ticket { id: string; size: number; until: number }

const signed = (secret: string, text: string) => createHmac("sha256", secret).update(`send ${text}`).digest("hex");
/** Whether two secrets are the same, in a time that says nothing of where they differ. */
export function same(one: string, other: string) {
  const [a, b] = [Buffer.from(one), Buffer.from(other)];
  return a.length === b.length && timingSafeEqual(a, b);
}

export const ticketFor = (secret: string, { id, size, until }: Ticket) => `${id}.${size}.${until}.${signed(secret, `${id}.${size}.${until}`)}`;
export function readTicket(secret: string, text: string, now: number): Ticket | null {
  const [id = "", size = "", until = "", hash = ""] = text.split(".");
  if (!MEDIA_ID.test(id) || !same(hash, signed(secret, `${id}.${size}.${until}`)) || Number(until) < now) return null;
  return { id, size: Number(size), until: Number(until) };
}
