import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { everyReady } from "../scripts/quizzes/load";
import { MADE, subjectOf } from "../src/shared/subjects";

const FOLDER = `${import.meta.dir}/../src/client/pictures`;
const drawn = (await readdir(FOLDER)).map((f) => f.replace(/\.webp$/, ""));
const wanted = new Set([...(await everyReady()).map((q) => subjectOf(q.id)), ...Object.values(MADE)]);

test("every ready quiz has a picture of what it is about, and no picture is there for nothing", () => {
  expect([...wanted].filter((name) => !drawn.includes(name))).toEqual([]);
  // Those of ebiblia.pro's quizzes are ours and stay in the public code, also where the quizzes are not (EBIBLIA_QUIZZES).
  expect(drawn.filter((name) => !wanted.has(name) && (process.env.EBIBLIA_QUIZZES || !name.startsWith("eb-")))).toEqual([]);
});

test("a quiz's number doesn't change its picture, a book's own number does, and a quiz that somebody made has none", () => {
  expect(subjectOf("rc-people-moses-3")).toBe("people-moses");
  expect(subjectOf("rc-books-1-samuel-12")).toBe("books-1-samuel");
  expect(subjectOf("rc-books-daniel-2")).toBe(subjectOf("rc-people-daniel-7"));
  expect(drawn).not.toContain(subjectOf(crypto.randomUUID()));
});

test("the pictures are small: twenty-four on a page, also for a slow phone, and all of one shape", async () => {
  for (const name of drawn) {
    const file = Bun.file(`${FOLDER}/${name}.webp`), head = new DataView(await file.slice(0, 30).arrayBuffer());
    expect({ name, light: file.size < 40_000 }).toEqual({ name, light: true });
    expect({ name, wide: head.getUint16(26, true) & 0x3fff, high: head.getUint16(28, true) & 0x3fff }).toEqual({ name, wide: 768, high: 512 }); // as <Picture> says
  }
});
