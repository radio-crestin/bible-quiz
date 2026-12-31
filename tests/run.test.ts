import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPostgres } from "../src/host/testing";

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

test("a database that does not start says why", async () => {
  const taken = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  await expect(startPostgres({ port: taken.port })).rejects.toThrow("Address already in use");
  taken.stop();
});

/** Folders in memory are big, and a machine soon has none left. */
describe("a run that is stopped halfway leaves nothing behind", () => {
  const memory = existsSync("/dev/shm") ? "/dev/shm" : tmpdir();
  const RUN = `
    const { startPostgres } = await import("${import.meta.dir}/../src/host/testing.ts");
    const server = await startPostgres({ memory: process.argv[2] });
    console.log("up");
    if (process.argv[3] === "stops") { const over = server.stop(); console.log("stops"); await over; console.log("over"); }
    await Bun.sleep(60_000);`;
  test.each([
    ["while the database is made", "made", "SIGKILL"], ["while the database is made", "made", "SIGTERM"], ["while it runs", "up", "SIGKILL"], ["while it runs", "up", "SIGTERM"], ["while it runs", "up", "SIGINT"],
    ["while its server stops", "stops", "SIGKILL"], ["while its server stops", "stops", "SIGTERM"], ["after it ended by itself", "over", "SIGKILL"],
  ] as const)("%s (%s, %s)", async (_, when, signal) => {
    const own = mkdtempSync(join(memory, "halfway-")), file = join(own, "run.ts"), left = () => readdirSync(own).filter((name) => name !== "run.ts");
    writeFileSync(file, RUN);
    const run = Bun.spawn(["bun", file, own, when === "up" || when === "made" ? "runs" : "stops"], { stdout: "pipe", stderr: "ignore", cwd: `${import.meta.dir}/..` });
    const soon = async (is: () => boolean) => { for (const end = Date.now() + 15_000; !is() && Date.now() < end; ) await Bun.sleep(20); };
    if (when === "made") await soon(() => left().some((folder) => readdirSync(join(own, folder)).length > 3));
    else for await (const part of run.stdout.pipeThrough(new TextDecoderStream())) if (part.includes(when)) break;
    if (when !== "over") expect(left().length).toBe(1);
    run.kill(signal);
    await run.exited;
    const works = () => Bun.spawnSync(["pgrep", "-f", "--", `${own}/postgres`]).stdout.toString();
    await soon(() => !left().length && !works());
    expect([left(), works()]).toEqual([[], ""]);
    rmSync(own, { recursive: true });
  });
});
