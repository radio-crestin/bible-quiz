/** Every check there is: bun run test:full. The types, the build, then all the tests, on a site it starts and stops itself. With names of test files, only those: bun run test:full tests/live.test.ts */
import { settings, startSite } from "./local/site";

const env = await settings();
const run = async (...cmd: string[]) => (console.log(`\n$ ${cmd.join(" ")}`), Bun.spawn(cmd, { env, stdio: ["ignore", "inherit", "inherit"] }).exited);

const only = process.argv.slice(2);
let code = only.length ? 0 : await run("bun", "run", "check");
if (!code) {
  console.log(`\n$ bun scripts/dev.ts --once   # ${env.TEST_URL}`);
  const { up, stop } = await startSite(env);
  if (!up) console.error("The site did not start.");
  Object.assign(env, { TEST_STARTED: "1" });
  code = up ? await run("bun", "test", ...(only.length ? only : ["src/host", "tests", "home"])) : 1;
  stop();
}
process.exit(code);
