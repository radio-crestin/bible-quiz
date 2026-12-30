import { readFileSync, readdirSync } from "node:fs";
import preact from "@preact/preset-vite";
import { type Plugin, defineConfig } from "vite";
import { zip } from "./src/client/sheets";

/** The plugin as ChatGPT takes it, at /chatgpt-plugin.zip. What only Claude reads stays out: a file with two plugins in it is refused. */
const chatgpt: Plugin = {
  name: "chatgpt-plugin",
  generateBundle() {
    const files = readdirSync("plugin", { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`).filter((path) => !path.startsWith("plugin/.")).sort();
    this.emitFile({ type: "asset", fileName: "chatgpt-plugin.zip", source: zip(Object.fromEntries(files.map((path) => [path.slice("plugin/".length), readFileSync(path)]))) });
  },
};

/** Another domain's Cloudflare may hold scripts back until the page is drawn (its Rocket Loader), unless they say no. It looks for this before `src`. */
const atOnce: Plugin = { name: "at-once", transformIndexHtml: { order: "post", handler: (html) => html.replaceAll('<script type="module"', '<script data-cfasync="false" type="module"') } };

/** Builds the pages into dist/, which the server gives out: src/host/serve.ts. */
export default defineConfig({
  plugins: [preact(), chatgpt, atOnce],
  build: { target: "es2023", assetsInlineLimit: 0 },
});
