import type { Text } from "./text";

const WORD_MS = 330; // aloud or slowly, from a small screen or from far away

/** How long these words take to read, in the longer of the two languages: people in one game may each have another. Whoever asks adds the time to look up, and the most it may be. */
export const readingMs = (texts: Text[]): number => {
  const words = (lang: "ro" | "en") => texts.reduce((n, text) => n + (text[lang].match(/\S+/g)?.length ?? 0), 0);
  return WORD_MS * Math.max(words("ro"), words("en"));
};
