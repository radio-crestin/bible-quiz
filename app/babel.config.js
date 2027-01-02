const { join, resolve } = require("node:path");

const shared = resolve(__dirname, "../src") + "/";
/** The website's own screens become the phone's parts (app/jsx); all else is as in any React Native app. */
module.exports = {
  overrides: [
    { test: (file) => Boolean(file?.startsWith(shared)), presets: [["babel-preset-expo", { jsxRuntime: "automatic", jsxImportSource: join(__dirname, "jsx") }]] },
    { test: (file) => !file?.startsWith(shared), presets: ["babel-preset-expo"] },
  ],
};
