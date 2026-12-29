import { afterAll, expect, test } from "bun:test";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** `bun run deploy` in a folder of its own, where a stand-in for Wrangler writes down what it is asked and changes nothing anywhere. */
const folder = await mkdtemp(join(tmpdir(), "deploy-"));
afterAll(() => rm(folder, { recursive: true }));
await Bun.write(join(folder, "scripts/ready/load.ts"), "");
await Bun.write(join(folder, "bin/bunx"), `#!/bin/sh
echo "$*" >> asked
case "$*" in
  "wrangler secret list") echo "$KEPT" ;;
  "wrangler d1 list --json") echo '[{ "name": "bible-quiz", "uuid": "an-id" }]' ;;
  "wrangler secret put"*) echo "= $(cat)" >> asked ;;
esac
`);
await chmod(join(folder, "bin/bunx"), 0o755);

const KEPT = (...names: string[]) => JSON.stringify(names.map((name) => ({ name, type: "secret_text" })));
async function deploy({ from = "quiz@example.org", kept, key }: { from?: string; kept: string; key?: string }) {
  await Bun.write(join(folder, "asked"), "");
  await Bun.write(join(folder, "wrangler.jsonc"), `{ "vars": {\n    "MAIL_FROM": "${from}",\n    "MOVED_FROM": "" }, "d1_databases": [{ "database_id": "an-id" }] }`);
  const p = Bun.spawn(["bun", resolve("scripts/deploy.ts"), "--built"], {
    cwd: folder, stdout: "pipe", stderr: "pipe",
    env: { PATH: `${join(folder, "bin")}:${process.env.PATH}`, HOME: process.env.HOME, KEPT: kept, ...(key !== undefined && { TELNYX_API_KEY: key }) },
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, said: out + err, asked: (await Bun.file(join(folder, "asked")).text()).trim().split("\n") };
}

test("without a key for its emails the site stays as it is, and the deploy says what to do", async () => {
  for (const key of [undefined, "", " "]) {
    const { code, said, asked } = await deploy({ kept: KEPT("BETTER_AUTH_SECRET"), key });
    expect(code).not.toBe(0);
    expect(said).toContain("Nothing was changed. Give the key: TELNYX_API_KEY=");
    expect(said).toContain("empty MAIL_FROM");
    expect(asked).toEqual(["wrangler secret list"]);
  }
});

test("it goes online with a key that is given, with one that the site keeps, and with no address to send from", async () => {
  const given = await deploy({ kept: KEPT("BETTER_AUTH_SECRET"), key: "a-new-key" });
  expect(given.asked).toContain("= a-new-key");
  expect(given.said).not.toContain("a-new-key");
  const kept = await deploy({ kept: KEPT("BETTER_AUTH_SECRET", "TELNYX_API_KEY"), key: "" });
  const none = await deploy({ kept: KEPT("BETTER_AUTH_SECRET"), from: "" });
  for (const { asked } of [kept, none]) expect(asked.join("\n")).not.toContain("secret put");
  for (const { code, asked } of [given, kept, none]) {
    expect(code).toBe(0);
    expect(asked.at(-1)).toBe("wrangler deploy");
  }
});
