import { Refused } from "./quizzes";

/**
 * Work whose steps are told while it goes on, as server-sent events: {"step": …} for each, then {"done": …}, or {"error": …} with the fault's name.
 * What is refused before the first step is an answer like any other, with its own status.
 */
export async function events<T>(work: (tell: (step: string) => void) => Promise<T>): Promise<ReadableStream<Uint8Array>> {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>(undefined, undefined, { highWaterMark: 16 }), out = writable.getWriter(), letters = new TextEncoder();
  // Whoever left is told nothing more, and that is no error.
  const say = (what: object) => void out.write(letters.encode(`data: ${JSON.stringify(what)}\n\n`)).catch(() => {});
  let began = () => {};
  const first = new Promise<void>((ok) => (began = ok));
  const done = work((step) => (say({ step }), began()));
  await Promise.race([first, done]);
  void done.then((is) => say({ done: is }), (error) => {
    if (!(error instanceof Refused)) console.error(error);
    say({ error: error instanceof Refused ? error.fault : "server" });
  }).finally(() => out.close().catch(() => {}));
  return readable;
}
/** Nothing on the way may gather the lines, or pack them, before it passes them on. */
export const AS_EVENTS = { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" };
