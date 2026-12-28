import { expect, test } from "bun:test";

async function deploy(wrong: string) {
  const run = Bun.spawn([process.execPath, "--preload", `${import.meta.dir}/deploy.fake.ts`, `${import.meta.dir}/deploy.ts`], { env: { ...process.env, CASE: wrong }, stdout: "pipe", stderr: "pipe" });
  const [out, code] = await Promise.all([new Response(run.stdout).text(), run.exited]);
  return { page: out.trim().split("\n").at(-1), ok: code === 0 };
}

test("the page goes online when the API answers as before", async () => {
  expect(await deploy("")).toEqual({ page: "PAGE ON", ok: true });
});

test.each(["no quiz", "the API differs", "the API is slow", "deploy fails early", "deploy fails late"])("the page is not left online: %s", async (wrong) => {
  expect(await deploy(wrong)).toEqual({ page: "PAGE OFF", ok: false });
});
