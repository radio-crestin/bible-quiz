import { expect, setDefaultTimeout, test } from "bun:test";
import { authFor, viewerOf } from "../src/worker/auth";
import { freshDatabase } from "../src/host/testing";

setDefaultTimeout(30_000);

test("whose a session is, found the quick way, is just what the sign-in library finds in its own", async () => {
  const { db: d1 } = await freshDatabase("migrations"), site = "http://127.0.0.1:1";
  const env = { DB: d1, OWNER_EMAIL: "", BETTER_AUTH_SECRET: "only-for-this-test-0123456789abcdef", MOVED_TO: site, MOVED_FROM: "", OTHERS: [] } as unknown as Env;
  const auth = authFor(env, site);
  const enter = async (name: string) => {
    const answer = await auth.handler(new Request(`${site}/api/auth/sign-up/email`, { method: "POST", headers: { origin: site, "content-type": "application/json" }, body: JSON.stringify({ name, email: `${name}@example.com`, password: "o-parola-buna" }) }));
    expect(answer.status).toBe(200);
    return new Request(site, { headers: { cookie: answer.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") } });
  };
  const [ana, dan] = [await enter("ana"), await enter("dan")];
  const { adapter } = await auth.$context, sessions = (await d1.pool.query<{ token: string; userId: string }>("SELECT token, \"userId\" FROM session")).rows;
  expect(sessions.length).toBe(2);
  for (const { token, userId } of sessions) {
    const find = (more: { field: string; value: string }[] = []) => adapter.findOne<Record<string, unknown>>({ model: "session", where: [{ field: "token", value: token }, ...more], join: { user: true } });
    const [quick, own] = [await find(), await find([{ field: "userId", value: userId }])]; // with a second condition it goes its own way
    expect(quick).toEqual(own!);
    expect(quick).toMatchObject({ token, userId, expiresAt: expect.any(Date), user: { id: userId, emailVerified: false, createdAt: expect.any(Date) } });
  }
  expect([(await viewerOf(env, ana, site))?.email, (await viewerOf(env, dan, site))?.email]).toEqual(["ana@example.com", "dan@example.com"]);
  // At once, as before: a session that ended, one whose person is gone, and one that never was.
  await d1.pool.query(`UPDATE session SET "expiresAt" = now() - interval '1 second' WHERE "userId" = (SELECT id FROM "user" WHERE email = 'ana@example.com')`);
  await d1.pool.query(`DELETE FROM "user" WHERE email = 'dan@example.com'`);
  expect([await viewerOf(env, ana, site), await viewerOf(env, dan, site)]).toEqual([null, null]);
});
