import { HOME_LEAD } from "../shared/listed";

/** The words that came with the new look: [Romanian, English]. */
export const LOOK = {
  menu: ["Meniu", "Menu"],
  tabPlay: ["Joacă", "Play"],
  tabResults: ["Rezultate", "Results"],
  tabAccount: ["Cont", "Account"],
  heroLead: HOME_LEAD,
  haveCode: ["Am un cod de joc", "I have a game code"],
  haveCodeShort: ["Am un cod", "I have a code"],
  gameCode: ["Codul jocului", "Game code"],
  enterGame: ["Intră în joc", "Join the game"],
  pickOne: ["Alege un joc existent", "Pick an existing game"],
  musicLoudHint: ["Și sunetul din timpul întrebărilor", "Also the sound during questions"],
  effectsLoud: ["Volumul efectelor", "Effects volume"],
  effectsLoudHint: ["Răspunsuri, clasament, câștigători", "Answers, leaderboard, winners"],
  aloneMusicHint: ["Cât te gândești, între întrebări și la final", "While you think, between questions, and at the end"],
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
