/** For deploy.test.ts: stands in for the network, wrangler and the clock, so that nothing reaches Cloudflare. CASE says what goes wrong. */
const wrong = process.env.CASE;
let live = false;

Bun.sleep = async () => {};
Bun.spawn = ((command: string[]) => {
  const verb = command[2];
  const known = live;
  if (verb === "deploy") live = wrong !== "deploy fails early";
  if (verb === "delete") live = false;
  const failed = verb === "deploy" ? wrong?.startsWith("deploy fails") : !known;
  return { exited: Promise.resolve(failed ? 1 : 0) };
}) as unknown as typeof Bun.spawn;

globalThis.fetch = (async (url: string) => {
  const { hostname, pathname } = new URL(url);
  if (hostname.startsWith("concurs.")) return Response.json(wrong === "no quiz" ? [] : [{ name: "list_quizzes" }]);
  if (pathname === "/") return live ? new Response("concurs.versete-biblice.ro") : new Response(null, { status: 302, headers: { location: "/api/docs" } });
  if (live && pathname === "/api/doc" && wrong === "the API is slow") throw new DOMException("The operation timed out.", "TimeoutError");
  return new Response(live && pathname === "/api/doc" && wrong === "the API differs" ? "other" : pathname);
}) as unknown as typeof fetch;

process.on("exit", () => console.log(live ? "PAGE ON" : "PAGE OFF"));
