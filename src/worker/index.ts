import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { quizProblems, playable } from "../shared/check";
import { LIMITS } from "../shared/quiz";
import { RESULT_KEY } from "../shared/results";
import { authFor, hasGoogle, viewerById, viewerOf } from "./auth";
import { newRoom, online } from "./online";
import { Quizzes, Refused } from "./quizzes";
import { type Mine, Results } from "./results";
import { newSecret, roomOf, secretHash } from "./room";
import { TOOLS } from "./tools";

export { Online } from "./online";
export { GameRoom } from "./room";
export { Vault } from "./vault";

type App = { Bindings: Env };
const app = new Hono<App>();
const CODE = "/api/games/:code{[0-9]{6}}";

const originOf = (c: Context<App>) => new URL(c.req.url).origin;
const quizzesFor = async (c: Context<App>) => new Quizzes(c.env.DB, await viewerOf(c.env, c.req.raw, originOf(c)));
/** False when this address asks too often. The address is counted for a minute, and kept nowhere. */
const inPace = async (c: Context<App>, by: RateLimit) => (await by.limit({ key: c.req.header("cf-connecting-ip") ?? "local" })).success;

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

app.get("/api/google", (c) => c.json(hasGoogle(c.env)));
app.get("/api/me", async (c) => c.json(await viewerOf(c.env, c.req.raw, originOf(c))));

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
  return quiz;
};
app.post("/api/games", async (c) => {
  if (!(await inPace(c, c.env.GAMES))) return c.json({ error: "slow" }, 429);
  const { quizId, friends } = z.object({ quizId: z.string(), friends: z.boolean().default(false) }).parse(await body(c));
  const quiz = await toPlay(c, quizId);
  const token = newSecret();
  const code = await newRoom(c.env, { title: quiz.title, slides: playable(quiz), hostHash: secretHash(token), way: friends ? "friends" : "hall" });
  return c.json({ code, token }, 201);
});
app.get(CODE, async (c) => {
  const game = await roomOf(c.env, c.req.param("code")).peek();
  return game ? c.json(game) : c.json({ error: "missing" }, 404);
});
app.put(`${CODE}/quiz`, async (c) => {
  const { quizId, token } = z.object({ quizId: z.string(), token: z.string() }).parse(await body(c));
  const quiz = await toPlay(c, quizId);
  const refused = await roomOf(c.env, c.req.param("code")).change(token, quiz.title, playable(quiz));
  return refused ? c.json({ error: refused }, { missing: 404, host: 403, playing: 409 }[refused] as 404) : c.body(null, 204);
});
app.get(`${CODE}/ws`, (c) => roomOf(c.env, c.req.param("code")).fetch(c.req.raw));

// Playing with whoever is online: only the quizzes everyone sees.
const publicQuiz = async (env: Env, id: string) => {
  const found = await new Quizzes(env.DB, null).toPlay(id);
  if (found.problems.length) throw new Refused("problems");
  return found.quiz;
};
app.get("/api/online", async (c) => c.json(await online(c.env).list()));
app.post("/api/online", async (c) => {
  if (!(await inPace(c, c.env.PLAYERS))) return c.json({ error: "slow" }, 429);
  const { quizId } = z.object({ quizId: z.string() }).parse(await body(c));
  const quiz = await publicQuiz(c.env, quizId);
  return c.json({ code: await online(c.env).enter(quizId, quiz.title, playable(quiz)) });
});

app.get("/api/quizzes/:id/top", async (c) => {
  const id = c.req.param("id");
  const { title } = await publicQuiz(c.env, id);
  return c.json({ title, top: await new Results(c.env.DB).top(id, Date.now()) });
});
// A browser proves that results are its own by the keys it made for them: see src/client/mine.ts.
const ownKeys = async (c: Context<App>): Promise<Mine[]> => {
  if (!(await inPace(c, c.env.PLAYERS))) throw new Refused("slow");
  const { mine } = z.object({ mine: z.array(z.tuple([z.string().max(64), z.string().regex(RESULT_KEY)])).max(500) }).parse(await body(c));
  return mine.map(([quizId, key]) => [quizId, secretHash(key)]);
};
app.post("/api/results", async (c) => c.json(await new Results(c.env.DB).mine(await ownKeys(c), Date.now())));
app.delete("/api/results", async (c) => (await new Results(c.env.DB).remove(await ownKeys(c)), c.body(null, 204)));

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
export default app;
