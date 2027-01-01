/**
 * Makes the app's newest version ready to be fetched by the apps that people have: bun app/update.ts <what `expo export` wrote> <the site's built pages>.
 * Its files go beside those of the pages, under /assets/, and what they are to /app/ios.json and /app/android.json: src/worker/updates.ts gives that out.
 */
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

interface Exported { fileMetadata: Record<string, { bundle: string; assets: { path: string; ext: string }[] }> }
/** One file of a version, as Expo's protocol names it. `url`: on whatever domain the site is. */
interface Part { hash: string; key: string; contentType: string; fileExtension?: string; url: string }

export async function ready(from: string, to: string, runtimeVersion: string, now = new Date()) {
  const { fileMetadata } = (await Bun.file(join(from, "metadata.json")).json()) as Exported;
  await mkdir(join(to, "app"), { recursive: true });
  const part = async (path: string, ext: string, contentType: string): Promise<Part> => {
    const bytes = Buffer.from(await Bun.file(join(from, path)).arrayBuffer()), hash = createHash("sha256").update(bytes).digest("base64url");
    const url = `/assets/app-${hash}.${ext}`;
    await Bun.write(join(to, url), ext === "hbc" ? Bun.gzipSync(bytes, { level: 9 }) : bytes); // code is a third of it packed: public/_headers says so to whoever asks
    return { hash, key: createHash("md5").update(bytes).digest("hex"), contentType, url, ...(ext !== "hbc" && { fileExtension: `.${ext}` }) };
  };
  for (const [platform, { bundle, assets }] of Object.entries(fileMetadata)) {
    const launchAsset = await part(bundle, "hbc", "application/javascript"), others = await Promise.all(assets.map(({ path, ext }) => part(path, ext, Bun.file(`x.${ext}`).type)));
    const made = createHash("sha256").update([runtimeVersion, launchAsset.hash, ...others.map((one) => one.hash).sort()].join()).digest("hex");
    const id = made.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, "$1-$2-4$3-8$4-$5"); // the same files are the same version
    await Bun.write(join(to, "app", `${platform}.json`), JSON.stringify({ id, createdAt: now.toISOString(), runtimeVersion, launchAsset, assets: others, metadata: {}, extra: {} }));
    console.log(`${platform}: ${id}, ${(Bun.file(join(to, launchAsset.url)).size / 1e6).toFixed(1)} MB`);
  }
}

if (import.meta.main) await ready(process.argv[2]!, process.argv[3]!, ((await Bun.file(join(import.meta.dir, "app.json")).json()) as { expo: { runtimeVersion: string } }).expo.runtimeVersion);
