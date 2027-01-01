/** app.json, and what is not the same everywhere. */
const { existsSync } = require("node:fs");
const { join } = require("node:path");

module.exports = ({ config }) => {
  // What an Android phone needs to be told something: Firebase gives this file, and without it the app is built too, but hears nothing. docs/app.md.
  if (existsSync(join(__dirname, "google-services.json"))) config = { ...config, android: { ...config.android, googleServicesFile: "./google-services.json" } };
  // For trying things with another site than the real one, which a phone may then reach without https: EXPO_PUBLIC_SITE=http://…
  const site = process.env.EXPO_PUBLIC_SITE;
  if (!site) return config;
  const plugins = config.plugins.map((one) => (one[0] === "expo-build-properties" ? [one[0], { ...one[1], android: { ...one[1].android, usesCleartextTraffic: true } }] : one));
  return { ...config, plugins, updates: { ...config.updates, url: `${site}/-/app/updates` } };
};
