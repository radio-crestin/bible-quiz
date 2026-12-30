/** All the ready quizzes: those made from the questions of Resurse Creștine, then those from ebiblia.pro, and no others (the first twelve are in content/removed). */
import type { Ready } from "../../src/worker/shelf";
import { collection, compose } from "./compose";
import { ebiblia } from "./ebiblia";

export const everyReady = async (): Promise<Ready[]> => [...compose(await collection()), ...(await ebiblia())].map(({ id, quiz }) => ({ id, quiz }));
