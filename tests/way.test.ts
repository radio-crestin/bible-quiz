import { expect, mock, test } from "bun:test";
import { MAX_PLAYERS } from "../src/worker/game";

/** The Worker itself, with no site running: what it does before anything else is asked of the rest of the site. */
mock.module("cloudflare:workers", () => ({ DurableObject: class { constructor(protected ctx: unknown, protected env: unknown) {} } })); // the same as in the other files: it lasts for all of them
const { default: site } = await import("../src/worker/index");

const counted: string[] = [];
let open = true;
const env = { REQUESTS: { limit: async ({ key }: { key: string }) => (counted.push(key), { success: open }) }, CONTROLLER: "", CONTACT: "" } as unknown as Env;
const ask = async (path: string, from: string, method = "GET") => {
  counted.length = 0;
  const { status } = await site.fetch(new Request(`https://quiz.test${path}`, { method, headers: { "cf-connecting-ip": from, origin: "https://quiz.test" } }), env, {} as ExecutionContext);
  return { status, counted: [...counted] };
};

test("whatever a page asks for is counted once by its internet address, by either way, and refused past the limit", async () => {
  for (const way of ["/-/", "/api/"]) {
    open = true;
    expect(await ask(`${way}site`, "198.51.100.7")).toEqual({ status: 200, counted: ["198.51.100.7"] });
    expect((await ask(`${way}site`, "2001:db8:1:2:3:4:5:6")).counted).toEqual(["2001:db8:1:2"]); // one home has a whole network of them
    open = false; // sign-in and the rest are not reached at all: this `env` has nothing for them
    for (const [method, path] of [["GET", "site"], ["GET", "nothing"], ["GET", "games/123456/ws"], ["POST", "games"], ["POST", "forgot"], ["POST", "auth/sign-in/email"]] as const)
      expect([path, await ask(way + path, "198.51.100.7", method)]).toEqual([path, { status: 429, counted: ["198.51.100.7"] }]);
  }
});

test("new games are counted by the whole network too, or one IPv6 connection could make them without end", async () => {
  open = true;
  const games: string[] = [];
  Object.assign(env, { GAMES: { limit: async ({ key }: { key: string }) => (games.push(key), { success: false }) } });
  for (const last of ["::1", "::2"]) expect((await ask("/-/games", `2001:db8:1:2${last}`, "POST")).status).toBe(429);
  expect(games).toEqual(["2001:db8:1:2", "2001:db8:1:2"]);
});

test("the biggest game can come in from one address, home page and all, within the limit", async () => {
  const [, limit, period] = (await Bun.file("wrangler.jsonc").text()).match(/"REQUESTS".*"limit": (\d+), "period": (\d+)/)!;
  expect([Number(limit) >= MAX_PLAYERS * 10, period]).toEqual([true, "60"]); // a phone asks eight times
});
