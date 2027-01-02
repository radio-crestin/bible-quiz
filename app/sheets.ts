/** What the app needs of the website's files as it is built: its style sheets, in their order, and after them the app's own few; which pictures there are, what is in each tune of its music, and the names of the countries on its maps. bun app/sheets.ts <folder> */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { COUNTRIES } from "../src/shared/battle";
import { type Sheet, read, usual } from "./css";

const client = join(import.meta.dir, "../src/client");
export async function sheetOf(): Promise<Sheet> {
  const names = [...(await Bun.file(join(client, "main.tsx")).text()).matchAll(/import "(\.\/styles\/[\w-]+\.css)"/g)].map(([, name]) => join(client, name!)), sheet = usual();
  for (const name of [...names, join(import.meta.dir, "phone.css")]) read(await Bun.file(name).text(), sheet);
  return sheet;
}
if (import.meta.main) {
  const to = process.argv[2]!, pictures = (await readdir(join(client, "pictures"))).filter((name) => name.endsWith(".webp")).map((name) => name.slice(0, -".webp".length));
  const music = (await Promise.all(["tunes", "hymns"].map(async (kind) => (await readdir(join(client, kind))).filter((name) => name.endsWith(".mp3")).map((name) => `${kind}/${name}`)))).flat().sort();
  await Bun.write(join(to, "music.json"), JSON.stringify(Object.fromEntries(await Promise.all(music.map(async (name) => [name.slice(0, -".mp3".length), Bun.hash(await Bun.file(join(client, name)).arrayBuffer()).toString(36)])))));
  await Bun.write(join(to, "countries.json"), JSON.stringify(Object.fromEntries(["ro", "en"].map((lang) => { const names = new Intl.DisplayNames([lang], { type: "region" }); return [lang, Object.fromEntries(COUNTRIES.filter((one) => one !== "world").map((one) => [one, names.of(one)]))]; }))));
  await Bun.write(join(to, "sheet.json"), JSON.stringify(await sheetOf()));
  await Bun.write(join(to, "pictures.ts"), `export const SUBJECTS: string[] = ${JSON.stringify(pictures.sort())};\n`);
}
