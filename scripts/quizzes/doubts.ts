/** The questions that are wrong or doubtful by the Bible text, each with what is proposed in its place, as the site shows a question. The site's owner decides about them in the admin. */
import { existsSync } from "node:fs";
import type { Doubt, Kind } from "../../src/worker/doubts";
import type { Text } from "../../src/shared/text";
import { question } from "../../src/shared/quiz";
import { CONTENT, type Done, type Words, collection, slide } from "./compose";

interface Listed { id: string; kind: Kind; why: Text; ro: Words; en: Words; right: number[]; refs: Text[] }

/** The folders of content with questions. Each may have a list of its own, about its own questions; one that is not there, or has no list, has no doubts. */
const SOURCES = ["resurse-crestine", "ebiblia"];
const listIn = (source: string) => `${CONTENT}/${source}/doubts.json`;

export async function doubts(): Promise<Doubt[]> {
  const found: Doubt[] = [];
  for (const source of SOURCES.filter((s) => existsSync(listIn(s)))) {
    const by = new Map((await collection(source)).map((q) => [q.id, q as Done]));
    for (const { id, kind, why, ...proposed } of (await Bun.file(listIn(source)).json()) as Listed[]) {
      const now = by.get(id);
      if (!now) throw new Error(`${listIn(source)} has ${id}, which is no question of theirs`);
      found.push({ id, kind, why, proposal: question.parse(slide({ ...now, ...proposed })) });
    }
  }
  return found;
}
