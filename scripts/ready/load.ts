/** All the ready quizzes: those made from the questions of Resurse Creștine, and no others (the first twelve are in content/removed). */
import type { Ready } from "../../src/worker/shelf";
import { collection, compose } from "./compose";

export const everyReady = async (): Promise<Ready[]> => compose(await collection()).map(({ id, quiz }) => ({ id, quiz }));
