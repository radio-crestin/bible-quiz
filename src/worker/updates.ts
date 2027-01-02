/** What app/update.ts wrote about the newest version of the app for one kind of phone. */
interface Update { id: string; runtimeVersion: string; launchAsset: { url: string }; assets: { url: string }[] }

const SAID = { "expo-protocol-version": "1", "expo-sfv-version": "0", "cache-control": "private, max-age=0" };
/**
 * Each time the app opens, it asks whether the site has a newer version of its screens. It fetches that beside whatever is going on, and shows it from the next opening on: so a release of the site
 * is one of the app too, without the stores. An app that is older than what the new version needs of the phone (`runtimeVersion` in app/app.json) hears nothing, and goes on with the one it has.
 * The protocol is Expo's: https://docs.expo.dev/technical-specs/expo-updates-1/
 */
export async function updateFor(asked: Request, built: (path: string) => Promise<Response>, home: string): Promise<Response> {
  const says = (name: string) => asked.headers.get(`expo-${name}`), platform = says("platform");
  if (platform !== "ios" && platform !== "android") return new Response(null, { status: 404 });
  const file = await built(`/app/${platform}.json`), update = file.ok ? ((await file.json()) as Update) : null;
  if (!update || update.runtimeVersion !== says("runtime-version") || update.id === says("current-update-id")) return new Response(null, { status: 204, headers: SAID });
  const whole = <T extends { url: string }>(part: T) => ({ ...part, url: new URL(part.url, home).href });
  return Response.json({ ...update, launchAsset: whole(update.launchAsset), assets: update.assets.map(whole) }, { headers: { ...SAID, "content-type": "application/expo+json" } });
}
