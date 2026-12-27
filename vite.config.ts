import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

/** Builds the pages into dist/, which the Worker serves: see "assets" in wrangler.jsonc. */
export default defineConfig({
  plugins: [preact()],
  build: { target: "es2023", assetsInlineLimit: 0 },
});
