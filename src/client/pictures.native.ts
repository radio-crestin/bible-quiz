import { SUBJECTS } from "../../app/.made/pictures";
import { subjectOf } from "../shared/subjects";

/** The pictures of the ready quizzes come from the site, by the address that stays the same: src/worker/pictures.ts. The phone keeps them. */
export const pictureOf = (quizId: string): string | undefined => (SUBJECTS.includes(subjectOf(quizId)) ? `/pictures/${subjectOf(quizId)}.webp` : undefined);
