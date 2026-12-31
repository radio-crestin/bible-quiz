import { subjectOf } from "../shared/subjects";

/** Found when the first one is asked for, not as this file loads: only Vite's build knows import.meta.glob, and tests load pages without it. */
let files: Record<string, string> | undefined;
const all = () => (files ??= import.meta.glob<string>("./pictures/*.webp", { eager: true, query: "?url", import: "default" }));

/** The picture of what a ready quiz is about. The quizzes that people make have none. */
export const pictureOf = (quizId: string): string | undefined => all()[`./pictures/${subjectOf(quizId)}.webp`];
