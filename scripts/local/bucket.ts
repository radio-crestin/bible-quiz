/**
 * Plays the bucket (S3) where people's pictures and videos are kept, for this machine and the tests: never the real one. Its files are in a folder.
 * As the real one, it is private: it gives a file only to whoever has the key, or a link made with it that has not ended.
 */
import { createHash, createHmac } from "node:crypto";
import { mkdir, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export const KEYS = { accessKeyId: "local", secretAccessKey: "local-secret" };
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
const coded = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Whether the asker has the key: AWS's signature, version 4, in the address or in a header. */
function signed(request: Request, url: URL): boolean {
  const said = request.headers.get("authorization");
  const [, scope, names, signature] = said
    ? (/Credential=[^/]+\/([^,\s]+),\s*SignedHeaders=([^,\s]+),\s*Signature=(\w+)/.exec(said) ?? [])
    : ["", url.searchParams.get("X-Amz-Credential")?.split("/").slice(1).join("/"), url.searchParams.get("X-Amz-SignedHeaders"), url.searchParams.get("X-Amz-Signature")];
  if (!scope || !names || !signature) return false;
  const at = said ? request.headers.get("x-amz-date")! : url.searchParams.get("X-Amz-Date")!;
  const [y, mo, d, h, mi, s] = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(at)!.slice(1);
  if (!said && Date.now() > Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`) + Number(url.searchParams.get("X-Amz-Expires")) * 1000) return false;
  const asked = [...url.searchParams].filter(([name]) => name !== "X-Amz-Signature").map(([name, value]) => `${coded(name)}=${coded(value)}`).sort().join("&");
  const headers = names.split(";").map((name) => `${name}:${(name === "host" ? url.host : (request.headers.get(name) ?? "")).trim()}\n`).join("");
  const text = [request.method === "HEAD" && !said ? "GET" : request.method, url.pathname, asked, headers, names, said ? request.headers.get("x-amz-content-sha256") : "UNSIGNED-PAYLOAD"].join("\n");
  const [day, region, service, end] = scope.split("/") as [string, string, string, string];
  const key = [region, service, end].reduce<Buffer>((made, part) => hmac(made, part), hmac(`AWS4${KEYS.secretAccessKey}`, day));
  return hmac(key, ["AWS4-HMAC-SHA256", at, scope, createHash("sha256").update(text).digest("hex")].join("\n")).toString("hex") === signature;
}

const wrong = (status: number, code: string) => new Response(`<?xml version="1.0"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`, { status, headers: { "content-type": "application/xml" } });

export function bucket(folder: string, port = 0) {
  const parts = new Map<string, Map<number, Blob>>(); // a large file comes in parts
  /** What went wrong on purpose: what is put there takes so long, or every answer is an error. For tests. */
  const trouble = { wait: 0, down: false };
  const server = Bun.serve({
    port, hostname: "127.0.0.1", maxRequestBodySize: 1e9, idleTimeout: 60,
    async fetch(request) {
      const url = new URL(request.url), path = decodeURIComponent(url.pathname);
      if (trouble.wait && request.method === "PUT") await Bun.sleep(trouble.wait);
      if (trouble.down) return wrong(503, "SlowDown");
      if (path.includes("..") || !signed(request, url)) return wrong(403, "AccessDenied");
      const at = join(folder, path), file = Bun.file(at), upload = url.searchParams.get("uploadId");
      if (request.method === "POST" && url.searchParams.has("uploads")) {
        const id = crypto.randomUUID();
        parts.set(id, new Map());
        return new Response(`<?xml version="1.0"?><InitiateMultipartUploadResult><Bucket>quiz</Bucket><Key>${path}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
      }
      if (request.method === "PUT") {
        const body = await request.blob(), tag = `"${Bun.hash(await body.arrayBuffer()).toString(16)}"`;
        if (upload) parts.get(upload)!.set(Number(url.searchParams.get("partNumber")), body);
        else await keep(at, body);
        return new Response(null, { headers: { etag: tag } });
      }
      if (request.method === "POST" && upload) {
        await keep(at, new Blob([...parts.get(upload)!].sort(([a], [b]) => a - b).map(([, part]) => part)));
        return new Response(`<?xml version="1.0"?><CompleteMultipartUploadResult><ETag>"done"</ETag></CompleteMultipartUploadResult>`);
      }
      if (request.method === "DELETE") return await rm(at, { force: true }), new Response(null, { status: 204 });
      if (!(await file.exists())) return wrong(404, "NoSuchKey");
      return part(file, request);
    },
  });
  const all = async () => (await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).map((f) => f.name);
  return { url: `http://127.0.0.1:${server.port}`, trouble, all, stop: () => server.stop(true) };
}
async function keep(at: string, body: Blob) {
  await mkdir(dirname(at), { recursive: true });
  await Bun.write(at, body);
}

/** The part of a file that was asked for: Safari plays a video only so. */
function part(file: Blob, request: Request): Response {
  const { size } = file, only = request.method === "HEAD", headers = { "content-type": file.type, "accept-ranges": "bytes" };
  const [, a = "", b = ""] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "") ?? [];
  if (!a && !b) return new Response(only ? null : file, { headers: { ...headers, ...(only && { "content-length": String(size) }) } });
  const from = a ? Number(a) : Math.max(0, size - Number(b)), to = a && b ? Math.min(Number(b), size - 1) : size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${size}` } });
  return new Response(only ? null : file.slice(from, to + 1), { status: 206, headers: { ...headers, "content-range": `bytes ${from}-${to}/${size}`, "content-length": String(to - from + 1) } });
}

if (import.meta.main) console.log(`The bucket is at ${bucket(process.env.BUCKET_FOLDER ?? ".local/bucket", Number(process.env.BUCKET_PORT ?? 8791)).url}`);
