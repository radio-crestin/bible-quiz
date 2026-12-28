import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { quizProblems, playable } from "../shared/check";
import { LIMITS, questionSchema } from "../shared/quiz";
import { authFor, hasGoogle, viewerById, viewerOf } from "./auth";
import { everythingAbout, forget, rename } from "./people";
import { Quizzes, Refused, need } from "./quizzes";
import { Reports } from "./reports";
import { newSecret, secretHash } from "./room";
import { TOOLS } from "./tools";

export { GameRoom } from "./room";
export { Vault } from "./vault";

type App = { Bindings: Env };
const app = new Hono<App>();
const CODE = "/api/games/:code{[0-9]{6}}";

const originOf = (c: Context<App>) => new URL(c.req.url).origin;
const quizzesFor = async (c: Context<App>) => new Quizzes(c.env.DB, await viewerOf(c.env, c.req.raw, originOf(c)));
const reportsFor = async (c: Context<App>) => new Reports(c.env.DB, await viewerOf(c.env, c.req.raw, originOf(c)));
const roomOf = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

app.onError((error, c) => {
  if (error instanceof Refused) return c.json({ error: error.fault, detail: error.detail, at: error.at }, error.status);
  if (error instanceof z.ZodError) return c.json({ error: "invalid", detail: z.prettifyError(error) }, 422);
  console.error(error);
  return c.json({ error: "server" }, 500);
});

// Nothing here goes over plain http, where a hall's Wi-Fi could read a password. This machine's own address has no https.
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (url.protocol !== "http:" || ["127.0.0.1", "localhost"].includes(url.hostname)) return next();
  url.protocol = "https:";
  url.port = "";
  return c.redirect(url.href, 308);
});

app.on(["GET", "POST"], ["/api/auth/*", "/.well-known/*"], (c) => authFor(c.env, originOf(c)).handler(c.req.raw));

// Sign-in is a cookie: only this site's own pages may change anything with it.
app.use("/api/*", async (c, next) => {
  const from = c.req.header("origin");
  if (from && from !== originOf(c)) return c.json({ error: "origin" }, 403);
  if (c.req.method !== "GET" && !from) return c.json({ error: "origin" }, 403);
  await next();
});
app.use("*", bodyLimit({ maxSize: LIMITS.bytes * 2, onError: (c) => c.json({ error: "invalid", detail: "too large", at: { path: [], code: "too_big" } }, 413) }));

/** What the pages say about the site itself: whether Google sign-in works here, and who answers for people's data. */
app.get("/api/site", (c) => c.json({ google: hasGoogle(c.env), controller: c.env.CONTROLLER, contact: c.env.CONTACT }));

const meOf = (c: Context<App>) => viewerOf(c.env, c.req.raw, originOf(c));
app.get("/api/me", async (c) => {
  const viewer = await meOf(c);
  return c.json(viewer && { ...viewer, reports: await new Reports(c.env.DB, viewer).count() });
});
app.post("/api/me/name", async (c) => {
  const { lang } = z.object({ lang: z.enum(["ro", "en"]) }).parse(await body(c));
  return c.json({ name: await rename(c.env.DB, need(await meOf(c)), lang) });
});
app.get("/api/me/data", async (c) => {
  const all = await everythingAbout(c.env.DB, need(await meOf(c)));
  return c.body(JSON.stringify(all, null, 2), 200, { "content-type": "application/json", "content-disposition": 'attachment; filename="bible-quiz-my-data.json"', "cache-control": "no-store" });
});

app.get("/api/quizzes", async (c) => c.json(await (await quizzesFor(c)).list(c.req.query("mine") === undefined ? "public" : "mine")));
app.post("/api/quizzes", async (c) => c.json(await (await quizzesFor(c)).create(await body(c)), 201));
app.get("/api/quizzes/:id", async (c) => c.json(await (await quizzesFor(c)).get(c.req.param("id"))));
app.put("/api/quizzes/:id", async (c) => {
  const { version, quiz } = z.object({ version: z.number().int(), quiz: z.unknown() }).parse(await body(c));
  return c.json(await (await quizzesFor(c)).update(c.req.param("id"), version, quiz));
});
app.put("/api/quizzes/:id/public", async (c) => c.json(await (await quizzesFor(c)).publish(c.req.param("id"), (await body(c)) === true)));
app.delete("/api/quizzes/:id", async (c) => {
  await (await quizzesFor(c)).remove(c.req.param("id"));
  return c.body(null, 204);
});

const toPlay = async (c: Context<App>, id: string) => {
  const { quiz } = await (await quizzesFor(c)).toPlay(id);
  if (quizProblems(quiz).length) throw new Refused("problems");
  return { quizId: id, title: quiz.title, slides: playable(quiz), auto: quiz.autoAdvance };
};
app.post("/api/games", async (c) => {
  const { success } = await c.env.GAMES.limit({ key: c.req.header("cf-connecting-ip") ?? "local" });
  if (!success) return c.json({ error: "slow" }, 429);
  const { quizId } = z.object({ quizId: z.string() }).parse(await body(c));
  const quiz = await toPlay(c, quizId);
  const token = newSecret();
  for (let tries = 0; tries < 10; tries++) {
    const code = String(100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000));
    if (await roomOf(c.env, code).create(code, quiz, secretHash(token))) return c.json({ code, token }, 201);
  }
  return c.json({ error: "server" }, 503);
});
app.get(CODE, async (c) => {
  const game = await roomOf(c.env, c.req.param("code")).peek();
  return game ? c.json(game) : c.json({ error: "missing" }, 404);
});
app.put(`${CODE}/quiz`, async (c) => {
  const { quizId, token } = z.object({ quizId: z.string(), token: z.string() }).parse(await body(c));
  const quiz = await toPlay(c, quizId);
  const refused = await roomOf(c.env, c.req.param("code")).change(token, quiz);
  return refused ? c.json({ error: refused }, { missing: 404, host: 403, playing: 409 }[refused] as 404) : c.body(null, 204);
});
app.get(`${CODE}/ws`, (c) => roomOf(c.env, c.req.param("code")).fetch(c.req.raw));

// A player reports a question as wrong. What shows that they played is their place in the room, as for its socket.
const seat = z.object({ id: z.string().max(100), token: z.string().max(100) });
app.post(`${CODE}/shown`, async (c) => {
  const { id, token } = seat.parse(await body(c));
  const shown = await roomOf(c.env, c.req.param("code")).shown(id, token);
  return shown ? c.json(shown) : c.json({ error: "missing" }, 404);
});
/** The address someone comes from; for IPv6 the network, as one home or server has a whole /64 of them. */
const networkOf = (c: Context<App>) => {
  const address = c.req.header("cf-connecting-ip") ?? "local";
  if (!address.includes(":")) return address;
  const [before = [], after = []] = address.split("::").map((part) => part.split(":"));
  return [...before, ...Array<string>(Math.max(0, 8 - before.length - after.length)).fill("0"), ...after].slice(0, 4).join(":");
};
app.post(`${CODE}/reports`, async (c) => {
  const network = networkOf(c);
  const { success } = await c.env.REPORTS.limit({ key: network });
  if (!success) return c.json({ error: "slow" }, 429);
  const { id, token, question, answer } = seat.extend({ question: z.string().max(64), answer: z.string().max(LIMITS.report * 2) }).parse(await body(c));
  const words = answer.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, LIMITS.report);
  if (!words) throw new Refused("invalid", "answer: empty");
  const refused = await roomOf(c.env, c.req.param("code")).report(id, token, question, words, network);
  return refused ? c.json({ error: refused }, { missing: 404, sent: 409, enough: 429 }[refused] as 404) : c.body(null, 204);
});

// What was reported, for whoever looks after the quiz.
app.get("/api/reports", async (c) => c.json(await (await reportsFor(c)).list()));
app.post("/api/reports/dismiss", async (c) => {
  await (await reportsFor(c)).dismiss(z.array(z.number().int()).max(1000).parse(await body(c)));
  return c.body(null, 204);
});
app.post("/api/reports/correct", async (c) => {
  const { quizId, was, now } = z.object({ quizId: z.string(), was: questionSchema.required({ id: true }), now: z.unknown() }).parse(await body(c));
  return c.json(await (await reportsFor(c)).correct(quizId, was, now));
});

// Web MCP: the page offers these same tools to the browser's assistant.
app.get("/api/tools", (c) =>
  c.json(TOOLS.map(({ name, description, input, readOnly, destructive }) => ({ name, description, readOnly, destructive, inputSchema: z.toJSONSchema(input, { io: "input" }) }))),
);
app.post("/api/tools/:name", async (c) => {
  const tool = TOOLS.find((t) => t.name === c.req.param("name"));
  if (!tool) return c.json({ error: "missing" }, 404);
  const input = tool.input.safeParse(await body(c));
  if (!input.success) throw new Refused("invalid", z.prettifyError(input.error));
  return c.json(await tool.run(await quizzesFor(c), input.data, originOf(c)));
});

app.all("/mcp", (c) => {
  const origin = originOf(c);
  const { env } = c;
  return requireMcpAuth(
    authFor(env, origin),
    async (request, claims) => {
      const quizzes = new Quizzes(env.DB, claims.sub ? await viewerById(env, claims.sub) : null);
      return createMcpHandler(() => mcpServer(quizzes, origin)).fetch(request);
    },
    { resource: `${origin}/mcp` },
  )(c.req.raw);
});

function mcpServer(quizzes: Quizzes, origin: string) {
  const server = new McpServer({ name: "bible-quiz", version: "1.0.0" });
  for (const tool of TOOLS)
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: Boolean(tool.readOnly), destructiveHint: Boolean(tool.destructive) } },
      async (input) => {
        try {
          return { content: [{ type: "text", text: JSON.stringify(await tool.run(quizzes, input, origin)) }] };
        } catch (error) {
          if (!(error instanceof Refused)) throw error;
          return { isError: true, content: [{ type: "text", text: error.message }] };
        }
      },
    );
  return server;
}

async function body(c: Context<App>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new Refused("invalid", "not JSON");
  }
}

app.all("/api/*", (c) => c.json({ error: "missing" }, 404));
// Any other address is a page, which the same script draws. A file that is not there is not a page: a browser would keep it as that file.
app.get("*", async (c) => {
  const file = await c.env.ASSETS.fetch(c.req.raw);
  if (file.status !== 404) return file;
  return c.req.path.includes(".") ? c.notFound() : c.env.ASSETS.fetch(new URL("/", c.req.url));
});
export default {
  fetch: app.fetch,
  scheduled: (_event, env, ctx) => ctx.waitUntil(forget(env.DB, Date.now())),
} satisfies ExportedHandler<Env>;
