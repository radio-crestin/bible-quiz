/**
 * The pictures and videos of the quizzes: takes them, makes them ready and gives them out. A program of its own, apart from the site, so that no file can ever stop a game: bun src/files.ts
 * MEDIA_SECRET: the same as the site's. MEDIA_FOLDER: where it keeps them. PORT; HOST; HOSTS and BEHIND_PROXY as for the site (src/server.ts). It needs ffmpeg, and knows no account, no quiz and no database.
 * Browsers ask at /media/…; the site itself asks at /inside/…, which the way in from outside never leads to.
 */
import { type Handler, limiter, serve } from "./host/serve";
import { z } from "zod";
import { Desk } from "./files/desk";
import { canMake } from "./files/make";
import { Folder } from "./files/store";
import { readTicket, same } from "./files/ticket";
import { MEDIA_ID, PIECE } from "./shared/media";

const { MEDIA_SECRET = "", MEDIA_FOLDER = "", PORT = "8788", HOST = "0.0.0.0", HOSTS, BEHIND_PROXY, METRICS_PORT } = process.env;
if (MEDIA_SECRET.length < 32 || !MEDIA_FOLDER) throw new Error("MEDIA_FOLDER and MEDIA_SECRET, of 32 letters or more, must be set");
if (!canMake) console.error("There is no ffmpeg here: files are taken, and wait");

const store = new Folder(`${MEDIA_FOLDER}/made`);
const desk = new Desk(MEDIA_FOLDER, store);
await desk.start();

const asks = limiter({ limit: 6000, period: 60 }); // a whole hall may come from one address
const no = (status: number, error: string) => Response.json({ error }, { status });
const ids = z.object({ ids: z.array(z.string().regex(MEDIA_ID)).max(200) });

const handler: Handler<null> = async (request) => {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname.startsWith("/inside/")) {
    if (!same(request.headers.get("authorization") ?? "", `Bearer ${MEDIA_SECRET}`)) return no(404, "missing");
    const asked = ids.safeParse(await request.json().catch(() => null));
    if (!asked.success || request.method !== "POST") return no(422, "invalid");
    if (pathname === "/inside/drop") return await Promise.all(asked.data.ids.map((id) => desk.drop(id))), new Response(null, { status: 204 });
    if (pathname === "/inside/stands") return Response.json(Object.fromEntries(await Promise.all(asked.data.ids.map(async (id) => [id, await desk.stands(id)]))));
    return no(404, "missing");
  }
  if (!(await asks.limit({ key: request.headers.get("cf-connecting-ip") ?? "local" })).success) return no(429, "slow");
  if (pathname === "/media/send" && request.method === "PUT") {
    const ticket = readTicket(MEDIA_SECRET, request.headers.get("x-ticket") ?? "", Date.now());
    if (!ticket) return no(403, "ticket");
    const took = await desk.take(ticket, Number(searchParams.get("at") ?? 0), new Uint8Array(await request.arrayBuffer()));
    return "at" in took ? Response.json(took) : no({ kind: 415, size: 422, busy: 409, room: 507 }[took.wrong], took.wrong);
  }
  const [, id = "", name = ""] = /^\/media\/([0-9a-f]{32})\/([a-z]+\.\w+)$/.exec(pathname) ?? [];
  if (!id || !/^(GET|HEAD)$/.test(request.method)) return no(404, "missing");
  return (await store.open(id, name, request)) ?? no(404, "missing");
};

const site = serve({
  handler, env: null, port: Number(PORT), hostname: HOST, behindProxy: BEHIND_PROXY === "1", metricsPort: METRICS_PORT ? Number(METRICS_PORT) : undefined,
  limits: { body: PIECE, inTime: 55_000, refuse: (status) => no(status, status === 413 ? "size" : "slow") },
  // From inside it is asked by another name: that way is closed to everyone without the secret.
  hosts: HOSTS?.split(",").map((h) => h.trim()).filter(Boolean),
});
console.log(`The files are at http://127.0.0.1:${site.server.port}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void Promise.all([site.stop(), Promise.race([desk.stop(), Bun.sleep(1000)])]).then(() => process.exit(0)));
