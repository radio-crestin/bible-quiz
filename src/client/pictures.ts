import { subjectOf } from "./subjects";

const FILES = import.meta.glob<string>("./pictures/*.webp", { eager: true, query: "?url", import: "default" });

/** The picture of what a ready quiz is about. The quizzes that people make have none. */
export const pictureOf = (quizId: string): string | undefined => FILES[`./pictures/${subjectOf(quizId)}.webp`];
