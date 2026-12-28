export type Lang = "ro" | "en";
export type Text = Record<Lang, string>;

/** The words in one language, or in the other one when they were not translated. */
export const pick = (text: Text, lang: Lang) => text[lang] || text[lang === "ro" ? "en" : "ro"];
export const filled = (text: Text) => Boolean(text.ro || text.en);
