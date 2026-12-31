/** All the ready quizzes: those made from the questions of Resurse Creștine, then those from ebiblia.pro, and the general ones, and no others (the first twelve are in content/removed). */
import type { Ready } from "../../src/worker/shelf";
import { collection, compose } from "./compose";
import { ebiblia } from "./ebiblia";
import { general } from "./general";

export async function everyReady(): Promise<Ready[]> {
  const all = await collection();
  return [...compose(all), ...(await ebiblia()), ...general(all)].map(({ id, quiz }) => ({ id, quiz }));
}
