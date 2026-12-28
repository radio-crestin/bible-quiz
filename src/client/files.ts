import { FORMAT } from "../shared/limits";
import type { Quiz } from "../shared/quiz";
import { pick } from "../shared/text";
import { Failed } from "./api";
import { lang } from "./words";

export const newQuiz = () => ({ format: FORMAT, title: { ro: "", en: "" }, slides: [newQuestion()] });
export const newQuestion = (): Quiz["slides"][number] => ({
  type: "question", id: crypto.randomUUID(), text: { ro: "", en: "" }, showText: true, seconds: 20, points: "normal", reference: { ro: "", en: "" },
  options: [0, 1, 2, 3].map(() => ({ text: { ro: "", en: "" }, correct: false })),
});
export const newInfo = (): Quiz["slides"][number] => ({ type: "info", text: { ro: "", en: "" }, body: { ro: "", en: "" } });

/** Saves a quiz as a file, in the form that Import, MCP and the plugin all read. */
export function download(quiz: Quiz) {
  const name = (pick(quiz.title, lang.value) || "quiz").normalize("NFD").replace(/[^\w ]/g, "").trim().toLowerCase().replace(/ +/g, "-") || "quiz";
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(quiz, null, 2)], { type: "application/json" }));
  link.download = `${name}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Lets the person choose a JSON file and reads it: null when they chose none. */
export function choose(): Promise<unknown> {
  return new Promise((ok, no) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.oncancel = () => ok(null);
    input.onchange = async () => {
      try {
        const file = input.files?.[0];
        ok(file ? JSON.parse(await file.text()) : null);
      } catch {
        no(new Failed("invalid", { path: [], code: "json" }));
      }
    };
    input.click();
  });
}
