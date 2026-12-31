/** The pages while someone works on them: built again at each change, and always whole for whoever asks for them meanwhile. */
import { mkdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { type InlineConfig, type Rolldown, build } from "vite";

/**
 * Builds into a folder of its own under `folder`, and only then points `folder`/now at it: Vite empties the one it writes to first, and a page opened just then stayed blank.
 * Answers once the first is there. The one before stays, for a page that was opened with it and still asks for its files.
 */
export async function watchPages(folder: string, config: InlineConfig = {}) {
  const at = resolve(folder), building = join(at, "building"), now = join(at, "now");
  rmSync(at, { recursive: true, force: true });
  mkdirSync(at, { recursive: true });
  let builds = 0;
  const keep = () => {
    renameSync(building, join(at, String(++builds)));
    symlinkSync(String(builds), `${now}.next`);
    renameSync(`${now}.next`, now); // at once: there is no moment without one
    rmSync(join(at, String(builds - 2)), { recursive: true, force: true });
  };
  const watcher = (await build({
    ...config,
    build: {
      ...config.build,
      outDir: building,
      emptyOutDir: true,
      // All copies of the project on a machine share the files of their packages, so an install or a test run in any of them seemed a change here.
      watch: { exclude: "**/node_modules/**" },
    },
  })) as Rolldown.RolldownWatcher;
  // After an error, which Vite prints, the last whole one stays.
  await new Promise<void>((first) => watcher.on("event", ({ code }) => {
    if (code !== "BUNDLE_END") return;
    keep();
    first();
  }));
  return { now, watcher };
}
