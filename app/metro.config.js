const { execFileSync } = require("node:child_process");
const { mkdirSync, watch } = require("node:fs");
const { join, resolve } = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname), styles = resolve(__dirname, "../src/client/styles"), made = join(__dirname, ".made");
// The website's style sheets, read once for each build: app/sheets.ts. While somebody works on them, again at each change.
const read = () => execFileSync("bun", [join(__dirname, "sheets.ts"), made], { stdio: "inherit" });
mkdirSync(made, { recursive: true });
read();
if (process.argv.includes("start")) for (const at of [styles, join(__dirname, "phone.css")]) { let soon; watch(at, () => { clearTimeout(soon); soon = setTimeout(read, 100); }); }

/** What the website takes from Preact is React's here. */
const swap = { preact: join(__dirname, "preact.ts"), "preact/hooks": require.resolve("react") };
config.resolver.resolveRequest = (context, name, platform) => (swap[name] ? { type: "sourceFile", filePath: swap[name] } : context.resolveRequest(context, name, platform));
module.exports = config;
