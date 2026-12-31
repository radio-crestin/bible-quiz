import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPostgres, sweep } from "../src/host/testing";

setDefaultTimeout(60_000);

/** Runs a file of tests that needs a site, the way that is easily taken by mistake. */
async function run(TEST_URL: string, ...more: string[]) {
  const { TEST_STARTED: _, ...env } = process.env;
  const it = Bun.spawn(["bun", "test", "tests/plugin.test.ts", ...more], { env: { ...env, TEST_URL, TEST_DATABASE_URL: "postgres://postgres:local@127.0.0.1:1/none" }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(it.stdout).text(), new Response(it.stderr).text(), it.exited]);
  return { said: out + err, code };
}

test("where no site was started, the run stops at once with one sentence that says how to start one", async () => {
  const { said, code } = await run("http://127.0.0.1:1");
  expect(code).toBe(1);
  expect(said.match(/bun run test:full tests\/plugin\.test\.ts/g)).toHaveLength(1);
  expect(said).not.toContain("(fail)");
});

test("a site that goes away in the middle of a run is not taken for one that was never started", async () => {
  let asked = 0;
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => { if (++asked === 1) setTimeout(() => site.stop(true)); return Response.json({}); } });
  const { said, code } = await run(`http://127.0.0.1:${site.port}`);
  expect([asked, code]).toEqual([1, 1]);
  expect(said).toContain("(fail)");
  expect(said).not.toContain("test:full");
});

test("what a run that was cut short left in memory goes with the next one; a database at work, or still being made, stays", () => {
  const memory = mkdtempSync(join(tmpdir(), "memory-"));
  const left = (name: string, files: Record<string, string>) => { mkdirSync(join(memory, name)); for (const [file, text] of Object.entries(files)) writeFileSync(join(memory, name, file), text); };
  left("postgres-stopped", { "postmaster.opts": "" });
  left("postgres-killed", { "postmaster.opts": "", "postmaster.pid": `${2 ** 22 + 1}\n` }); // no process of Linux has such a number
  left("postgres-atwork", { "postmaster.opts": "", "postmaster.pid": `${process.pid}\n` });
  left("postgres-new", { PG_VERSION: "18" });
  left("somebody-elses", { "postmaster.opts": "" });
  sweep(memory);
  expect(readdirSync(memory).sort()).toEqual(["postgres-atwork", "postgres-new", "somebody-elses"]);
  rmSync(memory, { recursive: true });
});

test("a database that does not start says why", async () => {
  const taken = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  await expect(startPostgres({ port: taken.port })).rejects.toThrow("Address already in use");
  taken.stop();
});
