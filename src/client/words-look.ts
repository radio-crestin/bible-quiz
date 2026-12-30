/** The words that came with the new look: [Romanian, English]. */
export const LOOK = {
  menu: ["Meniu", "Menu"],
  tabPlay: ["Joacă", "Play"],
  tabResults: ["Rezultate", "Results"],
  tabMake: ["Creează", "Create"],
  tabAccount: ["Cont", "Account"],
  heroTitle: ["Jocul biblic în direct", "The live Bible game"],
  heroLead: ["Cu prietenii, online sau singur. Fără cont.", "With friends, online or on your own. No account needed."],
  gameCode: ["Codul jocului", "Game code"],
  enterGame: ["Intră în joc", "Join the game"],
  pickOne: ["Alege un concurs", "Pick a quiz"],
  panelLead: ["Fă un concurs nou, importă unul dintr-un fișier sau copiază unul gata făcut.", "Make a new quiz, import one from a file, or copy a ready one."],
  musicLoudHint: ["Și sunetul din timpul întrebărilor", "Also the sound during questions"],
  effectsLoud: ["Volumul efectelor", "Effects volume"],
  effectsLoudHint: ["Răspunsuri, clasament, câștigători", "Answers, leaderboard, winners"],
  aloneMusicHint: ["Cât aștepți, cât te gândești și la final", "While you wait, while you think, and at the end"],
  aloneEffectsHint: ["Întrebări și răspunsuri", "Questions and answers"],
  iPhoneSilent: ["Dacă iPhone-ul e pe silențios, nu se aude nimic.", "On an iPhone set to silent, nothing is heard."],
  goTo: ["Intră pe", "Go to"],
  soundPanel: ["Sunet și muzică", "Sound and music"],
  placeOf: ["{n} din {all}", "{n} of {all}"],
  noPlaceYet: ["Încă niciun loc", "No place yet"],
  toQuestion: ["Înapoi la întrebare", "Back to the question"],
  whoChose: ["Cine ce a ales", "Who chose what"],
  noAnswer: ["Fără răspuns", "No answer"],
  nobody: ["Nimeni", "Nobody"],
  answeredOf: ["Au răspuns {n} din {all}", "{n} of {all} answered"],
  youWon: ["Ai câștigat!", "You won!"],
  inARow: ["{n} la rând", "{n} in a row"],
  hitsRight: ["corecte", "right"],
} as const satisfies Record<string, readonly [string, string]>;

/** Puts numbers into a text that says where they go. */
export const fill = (text: string, what: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, name: string) => String(what[name]));
/** "s-au", "Beer-Șeba", "Ioan 3:16-18": a line never ends inside one. */
export const whole = (text: string) => text.replace(/(\p{L})-(?=\p{L})|(\d)-(?=\d)/gu, "$1$2-\u2060");
