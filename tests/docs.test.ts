import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const pages = ["README.md", "scripts/README.md", ...new Bun.Glob("docs/*.md").scanSync()];
const read = async (page: string) => (await Bun.file(page).text());

test("whatever the README and the docs link to in the repository is there", async () => {
  const lost: string[] = [];
  for (const page of pages) {
    const links = [...(await read(page)).matchAll(/\]\(([^)#\s]+)|(?:src|href)="([^"#]+)/g)].map((m) => m[1] ?? m[2]!).filter((to) => !/^[a-z]+:/.test(to));
    lost.push(...links.filter((to) => !existsSync(join(dirname(page), to))).map((to) => `${page}: ${to}`));
  }
  expect(lost).toEqual([]);
});

test("each file and folder they name is there, and each command is one of package.json's", async () => {
  const { scripts } = await Bun.file("package.json").json();
  const lost: string[] = [];
  for (const page of pages) {
    const words = await read(page);
    const named = [...words.matchAll(/(?<![\w/.])(?:scripts|src|content|docs|tests|migrations)\/[\w./-]*\w/g)].map((m) => m[0]);
    const run = [...words.matchAll(/\bbun run ([\w:-]+)/g)].map((m) => m[1]!);
    lost.push(...named.filter((path) => !existsSync(path)).map((path) => `${page}: ${path}`), ...run.filter((name) => !scripts[name]).map((name) => `${page}: bun run ${name}`));
  }
  expect(lost).toEqual([]);
});

test("the README opens with a picture and a button to the site", async () => {
  const top = (await read("README.md")).split("\n## ")[0]!;
  expect(top).toMatch(/<a href="https:\/\/concurs\.versete-biblice\.ro"><img src="docs\/images\/play\.png"/);
  expect(top).toContain('<img src="docs/images/game.webp"');
});

test("every picture that the script takes is in the README, with words for who doesn't see it, and nothing else is kept beside them", async () => {
  const taken = [...(await read("scripts/make/pictures.ts")).matchAll(/\bdraw\("(\w+)"/g)].map((m) => `docs/images/${m[1]}.webp`);
  const shown = [...(await read("README.md")).matchAll(/<img src="(docs\/images\/\w+\.webp)"[^>]* alt="[^"]{20,}"/g)].map((m) => m[1]!);
  expect(taken.length).toBeGreaterThan(3); // the projector, the host's page, a phone and the end
  expect(shown.toSorted()).toEqual(taken.toSorted());
  expect([...new Bun.Glob("docs/images/*.webp").scanSync()].toSorted()).toEqual(taken.toSorted());
});
