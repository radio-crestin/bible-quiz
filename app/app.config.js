/** app.json, and for trying things another site than the real one: EXPO_PUBLIC_SITE=http://… , which a phone may then reach without https. */
module.exports = ({ config }) => {
  const site = process.env.EXPO_PUBLIC_SITE;
  if (!site) return config;
  const plugins = config.plugins.map((one) => (one[0] === "expo-build-properties" ? [one[0], { ...one[1], android: { ...one[1].android, usesCleartextTraffic: true } }] : one));
  return { ...config, plugins, updates: { ...config.updates, url: `${site}/-/app/updates` } };
};
