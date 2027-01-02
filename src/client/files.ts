import { FORMAT, USUAL_POINTS } from "../shared/limits";
import type { Quiz } from "../shared/quiz";
import { pick } from "../shared/text";
import { lang, t } from "./words";

export const newQuiz = () => ({ format: FORMAT, title: { ro: "", en: "" }, slides: [newQuestion()] });
export const newQuestion = (): Quiz["slides"][number] => ({
  type: "question", id: crypto.randomUUID(), text: { ro: "", en: "" }, showText: true, points: USUAL_POINTS, reference: { ro: "", en: "" },
  options: [0, 1, 2, 3].map(() => ({ text: { ro: "", en: "" }, correct: false })),
});
export const newInfo = (): Quiz["slides"][number] => ({ type: "info", text: { ro: "", en: "" }, body: { ro: "", en: "" } });

export const newVideo = (): Quiz["slides"][number] => ({ type: "video", text: { ro: "", en: "" } });

/** The windows for files, with all that reads them. They come only when asked for: who just plays never loads them. */
export const fileWindows = () => import("./pages/files");
export type FileWindows = Awaited<ReturnType<typeof fileWindows>>;

export function save(file: Blob, name: string) {
  const link = document.createElement("a");
  const at = URL.createObjectURL(file);
  link.href = `${at}#${encodeURIComponent(name)}`; // the Android app is told only the address, and finds the name there: app/android
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(at), 10_000);
}
export const fileName = (quiz: Quiz) => (pick(quiz.title, lang.value) || t.untitled).normalize("NFD").replace(/[^\w ]/g, "").trim().toLowerCase().replace(/ +/g, "-") || "bible";
