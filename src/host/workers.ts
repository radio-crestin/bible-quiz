/**
 * For code that also runs as a Cloudflare Worker, and so says `import { DurableObject } from "cloudflare:workers"`,
 * `new WebSocketPair()` and `new Response(null, { status: 101, webSocket })`: bun --preload ./src/host/workers.ts …
 */
import { LiveObject, type LiveSocket, WebSocketPair, WebSocketRequestResponsePair, upgrade } from "./live";

Bun.plugin({ name: "cloudflare:workers", setup: (build) => void build.module("cloudflare:workers", () => ({ exports: { DurableObject: LiveObject }, loader: "object" })) });

const Plain = globalThis.Response;
const Response = new Proxy(Plain, {
  construct(target, [body, init]: [BodyInit | null, (ResponseInit & { webSocket?: LiveSocket }) | undefined], made) {
    return init?.webSocket ? upgrade(init.webSocket, init.headers) : Reflect.construct(target, [body, init], made);
  },
});
Object.assign(globalThis, { WebSocketPair, WebSocketRequestResponsePair, Response });
