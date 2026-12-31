import { expect, test } from "bun:test";
import { OLD_SITE, Person, READY, Seat, SITE } from "./support";

const at = (path: string) => fetch(OLD_SITE + path, { redirect: "manual" });

test("a link or a printed code with the site's old address leads to the same page on the new one", async () => {
  const paths = ["/", "/123456", "/screen/123456", "/panel", "/panel/abc?check", "/login", "/consent", "/privacy", "/assistants?x=1&y=%C8%99", "/login?next=https://example.com"];
  await Promise.all(paths.map(async (path) => {
    const [{ status, headers }, there] = await Promise.all([at(path), fetch(SITE + path, { redirect: "manual" })]);
    expect([path, status, headers.get("location")]).toEqual([path, 301, SITE + path]);
    expect([path, there.status]).toEqual([path, 200]); // and stays there
  }));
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

  // Its pages stay: a reload finds the host's key and the player's place, which the browser keeps for this address alone.
  for (const page of [`/host/${code}`, `/${code}`, `/screen/${code}`]) expect([page, (await at(page)).status]).toEqual([page, 200]);
  const [host, phone] = [await Seat.open(code, { role: "host", token }, OLD_SITE), await Seat.player(code)];
  await host.until((s) => s.view?.names?.[0]?.name === phone.name);
  host.next();
  await phone.phase("ready");

  const made = (await after.send("POST", "/api/games", { quizId: id })).body.code; // at the new address: that is where it is
  for (const page of [`/host/${made}`, `/${made}`, `/screen/${made}`]) expect((await at(page)).headers.get("location")).toBe(SITE + page);
  host.say({ t: "end" });
  await host.phase("podium");
  host.say({ t: "end" });
  await host.until((s) => s.closed !== null);
  expect((await at(`/${code}`)).headers.get("location")).toBe(`${SITE}/${code}`);
}, 30_000);

test("the old address keeps its files and never sends an assistant's request elsewhere", async () => {
  expect((await at("/icon-512.png")).status).toBe(200);
  expect((await fetch(`${OLD_SITE}/mcp`, { method: "POST", redirect: "manual" })).status).toBe(401);
  for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/mcp-registry-auth", "/api/tools"]) expect((await at(path)).status).toBe(200);
});

test("an online game is played at the new address alone, so a result is always where its player can see and remove it", async () => {
  const before = new Person(OLD_SITE);
  const { code } = (await before.send("POST", "/api/online", { quizId: READY })).body;
  expect((await at(`/${code}`)).headers.get("location")).toBe(`${SITE}/${code}`);
  expect((await before.send("GET", `/api/games/${code}`)).body.at).toBe(SITE); // a page that was open already goes there by itself
  expect((await new Person().send("GET", `/api/games/${code}`)).body).toEqual({ title: expect.anything(), over: false }); // and no other does
  expect((await before.send("POST", "/api/results/key", { quizId: READY })).status).toBe(404);
  expect((await (await Person.signedUp("moved")).send("POST", "/api/results/key", { quizId: READY, name: "Ana" })).status).toBe(200);
});
