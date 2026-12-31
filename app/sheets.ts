/** What the app needs of the website's files as it is built: its style sheets, in their order, and after them the app's own few; and which pictures there are. bun app/sheets.ts <folder> */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { type Sheet, read } from "./css";

const client = join(import.meta.dir, "../src/client");
export async function sheetOf(): Promise<Sheet> {
  const names = [...(await Bun.file(join(client, "main.tsx")).text()).matchAll(/import "(\.\/styles\/[\w-]+\.css)"/g)].map(([, name]) => join(client, name!)), sheet: Sheet = { rules: [], asks: {}, frames: {} };
  for (const name of [...names, join(import.meta.dir, "phone.css")]) read(await Bun.file(name).text(), sheet);
  return sheet;
}
if (import.meta.main) {
  const to = process.argv[2]!, pictures = (await readdir(join(client, "pictures"))).filter((name) => name.endsWith(".webp")).map((name) => name.slice(0, -".webp".length));
  await Bun.write(join(to, "sheet.json"), JSON.stringify(await sheetOf()));
  await Bun.write(join(to, "pictures.ts"), `export const SUBJECTS: string[] = ${JSON.stringify(pictures.sort())};\n`);
}
