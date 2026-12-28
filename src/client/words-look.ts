/** The words that came with the new look: [Romanian, English]. */
export const LOOK = {
  menu: ["Meniu", "Menu"],
  tabPlay: ["Joacă", "Play"],
  tabResults: ["Rezultate", "Results"],
  tabMake: ["Creează", "Create"],
  tabAccount: ["Cont", "Account"],
  heroTitle: ["Jocul biblic în direct", "The live Bible game"],
  heroLead: ["În sală, cu prietenii sau online. Fără cont.", "In one room, with friends or online. No account needed."],
  gameCode: ["Codul jocului", "Game code"],
  enterGame: ["Intră în joc", "Join the game"],
  pickOne: ["Alege un concurs", "Pick a quiz"],
  effectsLoud: ["Volumul efectelor", "Effects volume"],
} as const satisfies Record<string, readonly [string, string]>;
