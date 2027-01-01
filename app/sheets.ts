/** What the app needs of the website's files as it is built: its style sheets, in their order, and after them the app's own few; which pictures there are, and what is in each tune of its music. bun app/sheets.ts <folder> */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { type Sheet, read, usual } from "./css";

const client = join(import.meta.dir, "../src/client");
export async function sheetOf(): Promise<Sheet> {
  const names = [...(await Bun.file(join(client, "main.tsx")).text()).matchAll(/import "(\.\/styles\/[\w-]+\.css)"/g)].map(([, name]) => join(client, name!)), sheet = usual();
  for (const name of [...names, join(import.meta.dir, "phone.css")]) read(await Bun.file(name).text(), sheet);
  return sheet;
}
if (import.meta.main) {
  const to = process.argv[2]!, pictures = (await readdir(join(client, "pictures"))).filter((name) => name.endsWith(".webp")).map((name) => name.slice(0, -".webp".length));
  const tunes = await Promise.all((await readdir(join(client, "tunes"))).map(async (name) => [name.slice(0, -".mp3".length), Bun.hash(await Bun.file(join(client, "tunes", name)).arrayBuffer()).toString(36)] as const));
  await Bun.write(join(to, "tunes.json"), JSON.stringify(Object.fromEntries(tunes)));
  await Bun.write(join(to, "sheet.json"), JSON.stringify(await sheetOf()));
  await Bun.write(join(to, "pictures.ts"), `export const SUBJECTS: string[] = ${JSON.stringify(pictures.sort())};\n`);
}
