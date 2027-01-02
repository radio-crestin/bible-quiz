/**
 * What of the app is in the phone itself and cannot be fetched from the site: the packages with their exact versions, our own modules, and app.json.
 * app/native.json keeps what that was for the `runtimeVersion` there is. tests/updates.test.ts compares them, so that no screens reach an app that lacks what they need.
 * After such a change: a new `runtimeVersion` in app/app.json, if the one there is has been in a store, then `bun app/native.ts`.
 */
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

export interface Native { runtimeVersion: string; print: string }
export async function nativeNow(): Promise<Native> {
  const at = (...path: string[]) => join(import.meta.dir, ...path), read = (...path: string[]) => Bun.file(at(...path)).text();
  const { dependencies } = JSON.parse(await read("package.json")) as { dependencies: Record<string, string> }, { expo: { runtimeVersion, ...rest } } = JSON.parse(await read("app.json")) as { expo: { runtimeVersion: string; version?: string } };
  const lock = await read("..", "bun.lock"), versions = Object.keys(dependencies).sort().map((name) => `${name} ${new RegExp(`^    "${name}": \\["([^"]+)"`, "m").exec(lock)?.[1]}`);
  const files = (await readdir(at("modules"), { recursive: true, withFileTypes: true })).filter((one) => one.isFile() && !/\/android\/build(\/|$)/.test(one.parentPath)).map((one) => join(one.parentPath, one.name)).sort();
  delete rest.version;
  const all = [...versions, JSON.stringify(rest), ...(await Promise.all(files.map(async (path) => `${path.slice(import.meta.dir.length)} ${await Bun.file(path).text()}`)))];
  return { runtimeVersion, print: createHash("sha256").update(all.join("\n")).digest("hex").slice(0, 16) };
}
if (import.meta.main) await Bun.write(join(import.meta.dir, "native.json"), `${JSON.stringify(await nativeNow())}\n`);
