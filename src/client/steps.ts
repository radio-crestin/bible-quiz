import { ownWay } from "../shared/protocol";
import type { Step } from "../shared/steps";

/**
 * Tells the site which step was taken, from the closed list in shared/steps.ts, and waits for no answer: whatever goes wrong here, nobody notices.
 * The steps of one visit are tied together by a random number, kept only while the page is open: nothing is stored in the browser.
 */
export function tell(step: Step) {
  before = before.then(() => fetch(ownWay("/api/steps"), {
    method: "POST", body: JSON.stringify({ ...step, visit: visitNow() }),
    credentials: "omit", // not even our own server is told whose account or result this is
    keepalive: true, priority: "low", // also when the page is left at once; and after all that the page itself needs
  })).catch(() => {}); // also a browser that knows none of this
}
/** One after another: each may reach another copy of the site, and two at once could come in the wrong order. */
let before: Promise<unknown> = Promise.resolve();

const REST_MS = 30 * 60_000, MINUTE = 60_000;
let visit = "", last = 0;
/** Another one after half an hour without a step. */
function visitNow() {
  const now = Date.now();
  if (!visit || now - last > REST_MS) visit = newVisit(now);
  last = now;
  return visit;
}
/** A version 7 UUID, as PostHog wants a visit's. Its time may not be after the first step's: a minute earlier, for a clock that is a little fast. */
function newVisit(now: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  new DataView(bytes.buffer).setUint32(0, Math.floor((now - MINUTE) / 2 ** 16));
  new DataView(bytes.buffer).setUint16(4, (now - MINUTE) % 2 ** 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return [...bytes].map((b, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0")).join("");
}

const saved = new Set<string>();
/** A quiz is saved again after each change: only the first time counts while the page is open. */
export function tellSaved(id: string) {
  if (saved.has(id)) return;
  saved.add(id);
  tell({ step: "quiz saved" });
}
