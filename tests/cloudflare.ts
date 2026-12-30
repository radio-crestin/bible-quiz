import { type IncomingMessage, createServer } from "node:http";
import { createServer as createSecure } from "node:https";
import { type AddressInfo, connect } from "node:net";
import { connect as connectSecure } from "node:tls";

/**
 * A stand-in for Cloudflare in front of a domain, as its owner finds it with the usual settings and with all that it may add to a page: it says itself where a visitor
 * comes from, hides the emails in a page, holds its scripts back (Rocket Loader) and adds its own (the count of visitors). By its documentation:
 * not where the answer says `no-transform`, and no script that says data-cfasync="false" before its `src`.
 *
 * `to`: where it asks, by https without looking at the certificate ("Full"); the name asked for goes along. `tls`: its own certificate, where a visitor comes by https.
 */
export async function cloudflare({ to, port = 0, tls }: { to: string; port?: number; tls?: { key: string; cert: string } }) {
  const { protocol, hostname, port: there } = new URL(to), any = { rejectUnauthorized: false };
  const nameOf = (request: IncomingMessage) => request.headers.host!.split(":")[0]!;
  /** What the visitor's browser says, but for where it comes from: that is only Cloudflare's to say. */
  const said = (request: IncomingMessage) => {
    const headers = new Headers(Object.entries(request.headers).flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)] as [string, string]])));
    const visitor = request.socket.remoteAddress!, scheme = tls ? "https" : "http";
    for (const name of ["x-real-ip", "forwarded", "true-client-ip"]) headers.delete(name);
    for (const [name, value] of Object.entries({ "cf-connecting-ip": visitor, "x-forwarded-for": visitor, "x-forwarded-proto": scheme, "cf-visitor": JSON.stringify({ scheme }) })) headers.set(name, value);
    return headers;
  };
  const server = tls ? createSecure(tls) : createServer();
  server.on("request", async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    const answer = await fetch(`${to}${request.url}`, { method: request.method, headers: said(request), body: parts.length ? Buffer.concat(parts) : undefined, redirect: "manual", tls: { ...any, serverName: nameOf(request) } } as RequestInit);
    const own = new Headers(answer.headers);
    for (const name of ["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"]) own.delete(name);
    const leftAsItIs = /no-transform/.test(own.get("cache-control") ?? "") || !own.get("content-type")?.startsWith("text/html");
    const page = leftAsItIs ? Buffer.from(await answer.arrayBuffer()) : changed(await answer.text());
    response.writeHead(answer.status, { ...Object.fromEntries(own), server: "cloudflare", "set-cookie": answer.headers.getSetCookie() }).end(page);
  });
  // A game's socket: what the two sides say goes through as it is.
  server.on("upgrade", (request, socket, head) => {
    const at = { host: hostname, port: Number(there) };
    const site = protocol === "https:" ? connectSecure({ ...at, ...any, servername: nameOf(request) }) : connect(at);
    site.write(`GET ${request.url} HTTP/1.1\r\n${[...said(request)].map(([name, value]) => `${name}: ${value}\r\n`).join("")}\r\n`);
    site.write(head);
    site.pipe(socket).pipe(site);
    for (const side of [site, socket]) side.on("error", () => (site.destroy(), socket.destroy()));
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  return { origin: `http${tls ? "s" : ""}://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => (server.closeAllConnections(), void server.close()) };
}
const changed = (page: string) => page
  .replace(/href="mailto:[^"]*"/g, 'href="/cdn-cgi/l/email-protection#0a"')
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<a class="__cf_email__" href="/cdn-cgi/l/email-protection">[email&#160;protected]</a>')
  .replace(/<script(?! data-cfasync="false")( type="([^"]*)")?/g, '<script type="0123-$2"')
  .replace("</body>", '<script src="/cdn-cgi/scripts/7d0fa10a/cloudflare-static/rocket-loader.min.js" data-cf-settings="0123-|49" defer></script><script src="https://static.cloudflareinsights.com/beacon.min.js" defer></script></body>');
