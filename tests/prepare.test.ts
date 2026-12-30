import { expect, setDefaultTimeout, test } from "bun:test";
import { freshDatabase } from "../src/host/testing";

setDefaultTimeout(60_000);
const { db, url } = await freshDatabase();
async function prepare(more: Record<string, string>) {
  const { TELNYX_API_KEY: _, MAIL_FROM: __, ...env } = process.env;
  const p = Bun.spawn(["bun", "src/prepare.ts"], { env: { ...env, DATABASE_URL: url, ...more }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, said: out + err };
}
const tables = async () => (await db.pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.length;

test("without a key for its emails a new version does not start, and says what to do; with one, or with no address to send from, it does", async () => {
  for (const more of [{}, { TELNYX_API_KEY: "" }, { TELNYX_API_KEY: " " }] as Record<string, string>[]) {
    const { code, said } = await prepare(more);
    expect(code).not.toBe(0);
    expect(said).toContain("Nothing was changed. Set the key");
    expect(said).toContain("empty MAIL_FROM");
    expect(await tables()).toBe(0);
  }
  const given = await prepare({ TELNYX_API_KEY: "a-new-key" });
  expect([given.code, given.said.includes("a-new-key")]).toEqual([0, false]);
  expect(await tables()).toBeGreaterThan(5);
  expect(await prepare({ MAIL_FROM: "" })).toMatchObject({ code: 0, said: expect.stringContaining("are there already") });
});
