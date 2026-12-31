import { FORMAT, USUAL_POINTS } from "./limits";
import type { Question, Quiz } from "./quiz";
import type { Lang } from "./text";

/** A short whole quiz with every kind of slide and setting, in one language: what people download to see how a file is written. */
export function sample(lang: Lang): Quiz {
  const t = (ro: string, en: string) => (lang === "ro" ? { ro, en: "" } : { ro: "", en });
  const ask = (text: Quiz["title"], right: Quiz["title"][], wrong: Quiz["title"][], more: Partial<Question>): Question => ({
    type: "question", text, showText: true, options: [...right.map((text) => ({ text, correct: true })), ...wrong.map((text) => ({ text, correct: false }))],
    points: USUAL_POINTS, reference: { ro: "", en: "" }, ...more,
  });
  const same = (s: string) => t(s, s);
  return {
    format: FORMAT,
    title: t("Concurs de probă", "Sample quiz"),
    description: t("Modifică-l cum vrei, apoi importă-l pe site.", "Change it as you like, then bring it back to the site."),
    autoAdvance: true,
    slides: [
      { type: "info", text: t("Bine ați venit!", "Welcome!"), body: t("La răspunsurile corecte, primiți mai multe puncte dacă răspundeți repede.", "The faster you answer correctly, the more points you get.") },
      ask(t("De încălzire: câte cărți are Noul Testament?", "To warm up: how many books are in the New Testament?"), [same("27")], [same("39")], { seconds: 10, points: 0 }),
      ask(t("Cine a construit corabia?", "Who built the ark?"), [t("Noe", "Noah")], [t("Moise", "Moses"), t("Avraam", "Abraham"), t("David", "David")], { reference: t("Geneza 6:22", "Genesis 6:22"), explanation: t("Dumnezeu i-a spus lui Noe cum să facă o corabie, ca să scape de potop împreună cu familia lui.", "God told Noah how to build an ark, so that he and his family would be saved from the flood.") }),
      ask(t("Care dintre ei au fost printre cei doisprezece apostoli?", "Which of them were among the twelve apostles?"), [t("Petru", "Peter"), t("Andrei", "Andrew")], [t("Zacheu", "Zacchaeus"), t("Nicodim", "Nicodemus")], { seconds: 30, reference: t("Matei 10:2", "Matthew 10:2") }),
      ask(t("Cine a fost aruncat în groapa cu lei?", "Who was thrown into the lions' den?"), [t("Daniel", "Daniel")], [t("Iona", "Jonah"), t("Iosif", "Joseph")], { showText: false, reference: t("Daniel 6:16", "Daniel 6:16") }),
      ask(t("Câți ani a trăit Metusala?", "How many years did Methuselah live?"), [{ ro: "969", en: "969" }], [], { typed: "number", seconds: 45, points: 3000, reference: t("Geneza 5:27", "Genesis 5:27") }),
      ask(t("Pe ce munte a primit Moise cele zece porunci?", "On which mountain did Moses receive the Ten Commandments?"), [t("Sinai", "Sinai"), t("Muntele Sinai", "Mount Sinai")], [], { typed: "text", reference: t("Exodul 34:29", "Exodus 34:29") }),
    ],
  };
}
