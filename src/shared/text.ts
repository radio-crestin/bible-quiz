export type Lang = "ro" | "en";
export type Text = Record<Lang, string>;

/** The words in one language, or in the other one when they were not translated. */
export const pick = (text: Text, lang: Lang) => text[lang] || text[lang === "ro" ? "en" : "ro"];
export const filled = (text: Text) => Boolean(text.ro || text.en);

/** Without capitals and marks: what is typed finds what is written with them. */
export const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
