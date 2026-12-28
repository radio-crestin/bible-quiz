import type { Lang } from "../shared/text";

/**
 * Names for players and accounts: someone, or something, from the Bible in a funny moment. Nobody is asked for a real name.
 * Any of the first goes with any of the second, in both languages: [Romanian, English].
 */
const WHO: [string, string][] = [
  ["Noe", "Noah"], ["Iona", "Jonah"], ["Moise", "Moses"], ["Aaron", "Aaron"], ["David", "David"], ["Solomon", "Solomon"], ["Samson", "Samson"], ["Ghedeon", "Gideon"],
  ["Iosua", "Joshua"], ["Caleb", "Caleb"], ["Daniel", "Daniel"], ["Ilie", "Elijah"], ["Elisei", "Elisha"], ["Rut", "Ruth"], ["Estera", "Esther"], ["Debora", "Deborah"],
  ["Sara", "Sarah"], ["Rebeca", "Rebekah"], ["Rahela", "Rachel"], ["Lea", "Leah"], ["Iacov", "Jacob"], ["Esau", "Esau"], ["Isaac", "Isaac"], ["Avraam", "Abraham"],
  ["Iosif", "Joseph"], ["Beniamin", "Benjamin"], ["Zacheu", "Zacchaeus"], ["Petru", "Peter"], ["Toma", "Thomas"], ["Matei", "Matthew"], ["Luca", "Luke"], ["Marcu", "Mark"],
  ["Marta", "Martha"], ["Lidia", "Lydia"], ["Timotei", "Timothy"], ["Sila", "Silas"], ["Barnaba", "Barnabas"], ["Priscila", "Priscilla"], ["Dorca", "Dorcas"], ["Miriam", "Miriam"],
  ["Ana", "Hannah"], ["Samuel", "Samuel"], ["Natan", "Nathan"], ["Neemia", "Nehemiah"], ["Ezra", "Ezra"], ["Boaz", "Boaz"], ["Enoh", "Enoch"], ["Metusala", "Methuselah"],
  ["Goliat", "Goliath"], ["Iosia", "Josiah"], ["Ezechia", "Hezekiah"], ["Naaman", "Naaman"], ["Cămila", "Camel"], ["Leul", "Lion"], ["Corbul", "Raven"], ["Porumbelul", "Dove"],
  ["Lăcusta", "Locust"], ["Broasca", "Frog"], ["Vulturul", "Eagle"], ["Prepelița", "Quail"], ["Furnica", "Ant"], ["Cocoșul", "Rooster"], ["Struțul", "Ostrich"], ["Albina", "Bee"],
  ["Vulpea", "Fox"], ["Ursul", "Bear"], ["Cerbul", "Deer"], ["Mielul", "Lamb"],
];
const HOW: [string, string][] = [
  ["pe role", "on skates"], ["pe trotinetă", "on a scooter"], ["pe bicicletă", "on a bike"], ["pe schiuri", "on skis"], ["pe sanie", "on a sled"], ["pe val", "on a wave"],
  ["în viteză", "at full speed"], ["în papuci", "in slippers"], ["în pijama", "in pyjamas"], ["în cizme", "in boots"], ["în adidași", "in sneakers"], ["în barcă", "in a boat"],
  ["în tren", "on a train"], ["în grabă", "in a hurry"], ["în vacanță", "on holiday"], ["la plajă", "at the beach"], ["la pescuit", "gone fishing"], ["la karaoke", "at karaoke"],
  ["la fotbal", "at football"], ["cu ochelari", "with glasses"], ["cu fular", "with a scarf"], ["cu pălărie", "with a hat"], ["cu umbrelă", "with an umbrella"], ["cu zmeu", "with a kite"],
  ["cu balon", "with a balloon"], ["cu chitară", "with a guitar"], ["cu tobă", "with a drum"], ["cu fluier", "with a whistle"], ["cu plăcinte", "with pies"], ["cu clătite", "with pancakes"],
  ["cu covrigi", "with pretzels"], ["cu miere", "with honey"], ["cu smochine", "with figs"], ["cu pepene", "with a melon"], ["cu popcorn", "with popcorn"], ["cu ceai", "with tea"],
  ["cu cacao", "with cocoa"], ["cu înghețată", "with ice cream"], ["cu hartă", "with a map"], ["fără hartă", "without a map"], ["cu busolă", "with a compass"], ["cu lanternă", "with a torch"],
];
export const LONGEST = 20; // letters: the projector's lists are drawn for this

const one = <T>(of: T[]) => of[Math.floor(Math.random() * of.length)]!;

export function randomName(lang: Lang, taken: (name: string) => boolean = () => false): string {
  const at = lang === "en" ? 1 : 0;
  for (let tries = 0; ; tries++) {
    // In a room with nearly every name taken, a number makes another one.
    const name = `${one(WHO)[at]} ${one(HOW)[at]}${tries > 500 ? ` ${tries - 499}` : ""}`;
    if (name.length <= LONGEST && !taken(name)) return name;
  }
}
