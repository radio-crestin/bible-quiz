/**
 * The pictures and videos of the quizzes: takes them, makes them ready, and keeps them in a bucket. A program of its own, apart from the site, so that no file can ever stop a game: bun src/files.ts
 * Only the site asks it, with MEDIA_SECRET, the same as the site's: it says who may send what. This program knows no account, no quiz and no database.
 * S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY: the bucket, private. MEDIA_FOLDER: room for the files on their way, 3 GB or more. PORT; HOST; METRICS_PORT. It needs ffmpeg.
 */
import { z } from "zod";
import { type Handler, serve } from "./host/serve";
import { Desk } from "./files/desk";
import { canMake } from "./files/make";
import { Bucket, NAMES } from "./files/store";
import { matches, secretHash } from "./worker/hashes";
import { MEDIA_ID, MOST_BYTES, PIECE } from "./shared/media";

const { MEDIA_SECRET = "", MEDIA_FOLDER, S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, PORT = "8790", HOST = "0.0.0.0", METRICS_PORT } = process.env;
if (MEDIA_SECRET.length < 32 || !MEDIA_FOLDER || !S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) throw new Error("MEDIA_FOLDER, MEDIA_SECRET (32 letters or more) and the bucket must be set: src/files.ts");
if (!canMake) console.error("There is no ffmpeg here: files are taken, and wait");

const bucket = new Bucket(new Bun.S3Client({ endpoint: S3_ENDPOINT, bucket: S3_BUCKET, region: S3_REGION, accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY }));
const desk = new Desk(MEDIA_FOLDER, bucket);
await desk.start();

const known = secretHash(`Bearer ${MEDIA_SECRET}`);
const no = (status: number, error: string) => Response.json({ error }, { status });
const id = z.string().regex(MEDIA_ID), ids = z.object({ ids: z.array(id).max(200) });
const piece = z.object({ id, size: z.coerce.number().int().min(1).max(MOST_BYTES), at: z.coerce.number().int().min(0), by: z.string().regex(/^[0-9a-f]{16}$/) });
const file = z.object({ id, name: z.enum(NAMES) });

const answer: Handler<null> = async (request) => {
  const { pathname, searchParams } = new URL(request.url), said = Object.fromEntries(searchParams);
  if (!matches(request.headers.get("authorization"), known)) return no(404, "missing");
  if (request.method === "PUT" && pathname === "/piece") {
    const { id, size, at, by } = piece.parse(said), took = await desk.take(id, size, at, new Uint8Array(await request.arrayBuffer()), by);
    return "at" in took ? Response.json(took) : no({ kind: 415, size: 422, busy: 409, room: 507 }[took.wrong], took.wrong);
  }
  if (request.method !== "POST") return no(404, "missing");
  if (pathname === "/link") {
    const { id, name } = file.parse(said);
    return Response.json({ url: bucket.link(id, name) });
  }
  const asked = ids.parse(await request.json());
  if (pathname === "/stands") return Response.json(Object.fromEntries(await Promise.all(asked.ids.map(async (id) => [id, await desk.stands(id)]))));
  if (pathname !== "/drop") return no(404, "missing");
  for (const id of asked.ids) await desk.drop(id);
  return new Response(null, { status: 204 });
};

const handler: Handler<null> = async (...asked) => {
  try {
    return await answer(...asked);
  } catch (error) {
    if (error instanceof z.ZodError) return no(422, "invalid");
    throw error;
  }
};

const site = serve({
  handler, env: null, port: Number(PORT), hostname: HOST, metricsPort: METRICS_PORT ? Number(METRICS_PORT) : undefined,
  // All that asks is the site, so one asker may have everything.
  limits: { body: PIECE, bodies: 180_000_000, inTime: 55_000, refuse: (status) => no(status, "slow") },
});
console.log(`The files are at http://127.0.0.1:${site.server.port}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void Promise.all([site.stop(), Promise.race([desk.stop(), Bun.sleep(1000)])]).then(() => process.exit(0)));
