import { expect, test } from "bun:test";
import { closed } from "../src/worker/closed";

test("while the site moves, pages say so in both languages and programs get their own kind of answer; nobody keeps either", async () => {
  for (const path of ["/", "/123456", "/privacy", "/apiary"]) {
    const answer = closed(new Request(`https://x${path}`));
    const page = await answer.text();
    expect([path, answer.status, answer.headers.get("cache-control"), page.includes("Revenim"), page.includes("Back in a few minutes")]).toEqual([path, 503, "no-store", true, true]);
  }
  for (const path of ["/api/site", "/-/games", "/mcp", "/.well-known/oauth-protected-resource/mcp"]) {
    const answer = closed(new Request(`https://x${path}`));
    expect([path, answer.status, answer.headers.get("retry-after"), await answer.json()]).toEqual([path, 503, "60", { error: "server" }]);
  }
});
