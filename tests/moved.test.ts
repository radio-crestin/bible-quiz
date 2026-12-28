import { expect, test } from "bun:test";
import { OLD_SITE, Person, SITE, Seat } from "./support";

const at = (path: string) => fetch(OLD_SITE + path, { redirect: "manual" });

test("a link or a printed code with the site's old address leads to the same page on the new one", async () => {
  for (const path of ["/", "/123456", "/screen/123456", "/panel", "/panel/abc?check", "/login", "/consent", "/privacy", "/assistants?x=1&y=%C8%99", "//example", "/login?next=https://example.com"]) {
    const { status, headers } = await at(path);
    expect([path, status, headers.get("location")]).toEqual([path, 301, SITE + path]);
    expect((await fetch(SITE + path, { redirect: "manual" })).status).toBe(200); // and stays there
  }
  expect((await at("//example.com/")).status).toBe(404); // a file that is not there leads nowhere
});

test("an account and a game are the same ones at both addresses, so what was open goes on", async () => {
  const email = `moved-${crypto.randomUUID()}@example.com`;
  const before = await Person.signedUp("moved", email, OLD_SITE);
  const quiz = { title: { ro: "Mutat", en: "Moved" }, slides: [{ type: "question", text: "?", options: [{ text: "a", correct: true }, { text: "b" }] }] };
  const { id } = (await before.send("POST", "/api/quizzes", quiz)).body;
  const { code, token } = (await before.send("POST", "/api/games", { quizId: id })).body;

  const after = new Person();
  expect((await after.send("POST", "/api/auth/sign-in/email", { email, password: "o-parola-buna" })).status).toBe(200);
  expect((await after.send("GET", `/api/quizzes/${id}`)).body.quiz.title.en).toBe("Moved");

  const [host, phone] = [await Seat.open(code, { role: "host", token }, OLD_SITE), await Seat.player(code)];
  await host.until((s) => s.view?.names?.[0]?.name === phone.name);
  host.next();
  await phone.phase("ready");
}, 30_000);

test("the old address keeps its files and never sends an assistant's request elsewhere", async () => {
  expect((await at("/icon-512.png")).status).toBe(200);
  expect((await fetch(`${OLD_SITE}/mcp`, { method: "POST", redirect: "manual" })).status).toBe(401);
  for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/mcp-registry-auth", "/api/tools"]) expect((await at(path)).status).toBe(200);
});
