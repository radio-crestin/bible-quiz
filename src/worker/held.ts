import { socketOf } from "../host/live";
import type { Handler } from "../host/serve";
import { netOf } from "./mail";

const SMALL = 4096; // bytes that nobody counts
const PART = 64 * 1024; // of an answer that go out at a time

/**
 * What waits in memory for a slow visitor: a request that has not come whole yet, and an answer that they have not read. Anybody can ask for much
 * and read none of it, so it is counted, for each network and for all together. Past that, whoever asks is told to try later. The games go on: they are on sockets.
 */
export function held<E>(app: Handler<E>, { each = 60_000_000, all = 150_000_000 } = {}): Handler<E> {
  const of = new Map<string, number>();
  let total = 0;
  const add = (who: string, bytes: number) => {
    total += bytes;
    const now = (of.get(who) ?? 0) + bytes;
    if (now) of.set(who, now);
    else of.delete(who);
  };
  const fits = (who: string, bytes: number) => total + bytes <= all && (of.get(who) ?? 0) + bytes <= each;
  const later = () => Response.json({ error: "slow" }, { status: 429, headers: { "retry-after": "60" } });

  return async (request, env, ctx) => {
    const who = netOf(request.headers.get("cf-connecting-ip") ?? "local");
    // One that does not say how long it is counts as long as the site takes: LIMITS.bytes * 2.
    const coming = request.body ? Number(request.headers.get("content-length") ?? 500_000) : 0;
    if (coming > SMALL && !fits(who, coming)) return later();
    add(who, coming);
    const answer = await Promise.resolve(app(request, env, ctx)).finally(() => add(who, -coming));
    if (!answer.body || socketOf(answer) || !/json|html/.test(answer.headers.get("content-type") ?? "") || answer.headers.has("content-disposition")) return answer;
    const bytes = new Uint8Array(await answer.arrayBuffer());
    const { status, headers } = answer;
    if (bytes.length <= SMALL) return new Response(bytes, { status, headers });
    if (!fits(who, bytes.length)) return later();
    add(who, bytes.length);
    let at = 0, waiting = true;
    const gone = () => { if (waiting) add(who, -bytes.length); waiting = false; };
    headers.set("content-length", String(bytes.length));
    return new Response(new ReadableStream<Uint8Array>({
      pull(to) {
        to.enqueue(bytes.subarray(at, (at += PART)));
        if (at < bytes.length) return;
        to.close();
        gone();
      },
      cancel: gone,
    }, { highWaterMark: 0 }), { status, headers });
  };
}
