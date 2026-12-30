/** The questions that are wrong or doubtful by the Bible text, each with what is proposed in its place (content/doubts.json), as the site shows a question. The site's owner decides about them in the admin. */
import type { Doubt, Kind } from "../../src/worker/doubts";
import type { Text } from "../../src/shared/text";
import { question } from "../../src/shared/quiz";
import { CONTENT, type Done, type Words, collection, slide } from "./compose";

export interface Listed { id: string; kind: Kind; why: Text; ro: Words; en: Words; right: number[]; refs: Text[] }
export const listed = async (): Promise<Listed[]> => Bun.file(`${CONTENT}/doubts.json`).json();

export async function doubts(): Promise<Doubt[]> {
  const by = new Map([...(await collection()), ...(await collection("ebiblia"))].map((q) => [q.id, q as Done]));
  return (await listed()).map(({ id, kind, why, ...proposed }) => {
    const now = by.get(id);
    if (!now) throw new Error(`content/doubts.json has ${id}, which is no question of ours`);
    return { id, kind, why, proposal: question.parse(slide({ ...now, ...proposed })) };
  });
}
