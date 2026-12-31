import { readdirSync } from "node:fs";
import { subjectOf } from "../shared/subjects";

/** The pictures of the ready quizzes under an address that stays the same: the pages' own copies get another name with each change, and a chat or a search keeps what it was told. */
const FOLDER = `${import.meta.dir}/../client/pictures`;
const drawn = new Set(readdirSync(FOLDER));

/** Where the picture of what a quiz is about is; null for a quiz that somebody made, which has none. */
export const pictureFor = (quizId: string) => (drawn.has(`${subjectOf(quizId)}.webp`) ? `/pictures/${subjectOf(quizId)}.webp` : null);
export const pictureFile = (name: string) => (drawn.has(name) ? Bun.file(`${FOLDER}/${name}`) : null);
