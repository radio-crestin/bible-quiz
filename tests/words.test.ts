import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { fill, whole } from "../src/client/words-look";

const files = (folder: string) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((f) => `${folder}/${f}`);
const read = (file: string) => Bun.file(file).text();
/** One and many of a thing in one language are not one text in both. */
const COUNTED = /const COUNTED = \{[^]*?\n\} as const;/;
/** Addresses and file fields keep the name they have. */
const said = (s: string) => s.replace(/bible-quiz(\/1)?/g, "");

/** Every text of the site that is written in both languages side by side, [Romanian, English] or say(Romanian, English). */
async function pairs(): Promise<[string, string, string][]> {
  const text = String.raw`("(?:[^"\\\n]|\\.)*"|${"`"}[^${"`"}]*${"`"})`;
  const both = new RegExp(String.raw`(?:\[|\bsay\(|\bt\()\s*${text},\s*${text}\s*[\])]`, "g");
  const found: [string, string, string][] = [];
  for (const file of files("src").filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts"))) for (const [, ro, en] of (await read(file)).replace(COUNTED, "").matchAll(both)) found.push([file, said(ro!), said(en!)]);
  return found;
}

test("Romanian says Concurs Biblic and concurs, English says Bible Quiz and quiz", async () => {
  const all = await pairs();
  expect(all.length).toBeGreaterThan(300);
  for (const [file, ro, en] of all) {
    expect({ file, ro }).not.toMatchObject({ ro: expect.stringMatching(/quiz/i) });
    expect({ file, en }).not.toMatchObject({ en: expect.stringMatching(/concurs/i) });
  }
  for (const file of files("content").filter((f) => f.endsWith(".json"))) {
    const texts = JSON.stringify(JSON.parse(await read(file)));
    for (const [, ro] of texts.matchAll(/"ro":"((?:[^"\\]|\\.)*)"/g)) expect({ file, ro }).not.toMatchObject({ ro: expect.stringMatching(/quiz/i) });
    for (const [, en] of texts.matchAll(/"en":"((?:[^"\\]|\\.)*)"/g)) expect({ file, en }).not.toMatchObject({ en: expect.stringMatching(/concurs/i) });
  }
  // Where one name must do for everyone, it is the Romanian one; the page changes it to the person's own.
  for (const file of ["index.html", "public/site.webmanifest"]) expect(said(await read(file))).not.toMatch(/quiz/i);
  expect(await read("public/site.en.webmanifest")).not.toMatch(/concurs/i);
  expect((await read("public/offline.html")).match(/<body>[^]*?<script>/)![0]).not.toMatch(/quiz|concurs/i);
});

test("whoever has no account is offered a new one, in the words the site's owner chose", async () => {
  const all = await pairs();
  for (const [file, ro, en] of all) expect({ file, ro, en }).not.toMatchObject({ ro: expect.stringMatching(/nu am (un )?cont/i) });
  const [, name] = /^ {2}(\w+): \["Creează un cont nou", "Create a new account"\]/m.exec(await read("src/client/words.ts")) ?? [];
  const page = await read("src/client/pages/account.tsx");
  expect(page).toContain(`title={isNew ? t.${name} : t.signIn}`);
  expect(page).toContain(`{isNew ? t.haveAccount : t.${name}}</button>`);
});

test("each class means one thing: what only a screen reader says hides no field, and no plain name is styled in two files", async () => {
  const meaning = new Map<string, string>(); let hiding = "";
  for (const file of files("src/client/styles")) {
    const css = (await read(file)).replace(/\/\*[^]*?\*\//g, "");
    for (const [, list, rule] of css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{([^{}]*)/g)) for (const [, name] of list!.matchAll(/(?:^|,)\s*\.([\w-]+)\s*(?=,|$)/g)) {
      if (rule!.includes("clip-path: inset(50%)")) hiding = name!;
      if (name !== "tile") expect(`.${name} in ${meaning.get(name!) ?? file}`).toBe(`.${name} in ${file}`); // the tile's look is a set of its own, over two files
      meaning.set(name!, file);
    }
  }
  expect(hiding).not.toBe("");
  for (const file of files("src/client").filter((f) => f.endsWith(".tsx"))) for (const line of (await read(file)).split("\n")) if (new RegExp(`["\`\\s]${hiding}["\`\\s]`).test(line)) expect(line).toContain(`<span class="${hiding}">`);
});

test("a line never ends inside a word with a hyphen, and a dash between words stays as it was", () => {
  expect(whole("Zidurile s-au prăbușit")).toBe("Zidurile s-\u2060au prăbușit");
  expect(whole("Beer-Șeba, l-a dus-o")).toBe("Beer-\u2060Șeba, l-\u2060a dus-\u2060o");
  expect(whole("Ioan 3:16-18; 1 Samuel 21:19-22")).toBe("Ioan 3:16-\u206018; 1 Samuel 21:19-\u206022");
  for (const same of ["Moise - Iosua", "-a", "da-", "Psalmul-23", "2-a"]) expect(whole(same)).toBe(same);
  expect(fill("{n} of {all} answered", { n: 7, all: 12 })).toBe("7 of 12 answered");
});

test("no text hides another one of the same name", async () => {
  const names = (words: string) => [...words.matchAll(/^ {2}(\w+): \[/gm)].map(([, name]) => name!);
  const online = names(await read("src/client/words-online.ts"));
  const rest = names(/\n {2}\.\.\.ONLINE,\n[^]*?\n\}/.exec(await read("src/client/words.ts"))![0]);
  expect(Math.min(online.length, rest.length)).toBeGreaterThan(50);
  expect(online.filter((name) => rest.includes(name))).toEqual([]);
});

test("the first page begins with John 5:39, word for word", async () => {
  const look = await read("src/client/words-look.ts");
  expect(look).toContain('heroTitle: ["Cercetați Scripturile, pentru că socotiți că în ele aveți viața veșnică, dar tocmai ele mărturisesc despre Mine.", "You pore over the Scriptures because you presume that by them you possess eternal life. These are the very words that testify about Me."]');
  expect(look).toContain('heroVerse: ["Ioan 5:39", "John 5:39"]');
});

test("a button that a text names in quotes is really called that", async () => {
  // The words of other makers' screens are theirs; so are the letters and the column names of a file.
  const all = await pairs(), names = new Set(all.flatMap(([, ro, en]) => [ro.slice(1, -1), en.slice(1, -1)]));
  const theirs = /Partaj|Adăuga|Share|Add|CSV|\$\{|\?|^[^ ]$/;
  const words = all.filter(([file]) => file.includes("src/client/words")).flatMap(([, ro, en]) => [...`${ro} ${en}`.matchAll(/[„“]([^”„“]+)”/g)].map(([, name]) => name!));
  expect(words.length).toBeGreaterThan(8);
  expect(words.filter((name) => !theirs.test(name) && !names.has(name))).toEqual([]);
});
