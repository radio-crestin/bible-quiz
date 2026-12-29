/** Where this machine's copy of the site keeps its data: `SITE_STATE`, a folder, or Wrangler's own. */
export const localState = process.env.SITE_STATE ? ["--persist-to", process.env.SITE_STATE] : [];
/** Where its built pages go: with that data, so that no other build in this folder takes them away while it runs, or dist/. */
export const localPages = process.env.SITE_STATE ? `${process.env.SITE_STATE}/pages` : "dist";

/** Wrangler, for the scripts: with its output on the screen, or `quiet` and given back. */
export async function wrangler(args: string[], { input, quiet }: { input?: string; quiet?: boolean } = {}): Promise<{ ok: boolean; out: string }> {
  const p = Bun.spawn(["bunx", "wrangler", ...args, ...(args.includes("--local") ? localState : [])], {
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", ...(quiet && { NO_COLOR: "1" }) },
    stdin: input === undefined ? "ignore" : new Blob([input]),
    stdout: quiet ? "pipe" : "inherit",
    stderr: quiet ? "pipe" : "inherit",
  });
  const [out, err] = quiet ? await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]) : ["", ""];
  const ok = (await p.exited) === 0;
  return { ok, out: ok ? out : out + err };
}
