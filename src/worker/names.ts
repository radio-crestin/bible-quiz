import type { Lang } from "../shared/text";

/** Names for players and accounts: someone from the Bible and a number, "Miriam 27". Nobody is asked for a real name. [Romanian, English]. */
const WHO: [string, string][] = [
  ["Noe", "Noah"], ["Iona", "Jonah"], ["Moise", "Moses"], ["Aaron", "Aaron"], ["David", "David"], ["Solomon", "Solomon"], ["Samson", "Samson"], ["Ghedeon", "Gideon"],
  ["Iosua", "Joshua"], ["Caleb", "Caleb"], ["Daniel", "Daniel"], ["Ilie", "Elijah"], ["Elisei", "Elisha"], ["Rut", "Ruth"], ["Estera", "Esther"], ["Debora", "Deborah"],
  ["Sara", "Sarah"], ["Rebeca", "Rebekah"], ["Rahela", "Rachel"], ["Lea", "Leah"], ["Iacov", "Jacob"], ["Isaac", "Isaac"], ["Avraam", "Abraham"], ["Iosif", "Joseph"],
  ["Beniamin", "Benjamin"], ["Zacheu", "Zacchaeus"], ["Petru", "Peter"], ["Andrei", "Andrew"], ["Ioan", "John"], ["Filip", "Philip"], ["Toma", "Thomas"], ["Matei", "Matthew"],
  ["Luca", "Luke"], ["Marcu", "Mark"], ["Pavel", "Paul"], ["Ștefan", "Stephen"], ["Maria", "Mary"], ["Marta", "Martha"], ["Lidia", "Lydia"], ["Timotei", "Timothy"],
  ["Sila", "Silas"], ["Barnaba", "Barnabas"], ["Priscila", "Priscilla"], ["Dorca", "Dorcas"], ["Miriam", "Miriam"], ["Ana", "Hannah"], ["Samuel", "Samuel"], ["Natan", "Nathan"],
  ["Neemia", "Nehemiah"], ["Ezra", "Ezra"], ["Boaz", "Boaz"], ["Enoh", "Enoch"], ["Metusala", "Methuselah"], ["Iosia", "Josiah"], ["Ezechia", "Hezekiah"], ["Naaman", "Naaman"],
];
const NUMBERS = 60;

export function randomName(lang: Lang, taken: (name: string) => boolean = () => false): string {
  for (let tries = 0; ; tries++) {
    // In a room with nearly every name taken, the numbers go on higher.
    const number = 1 + Math.floor(Math.random() * (NUMBERS + Math.max(0, tries - 500)));
    const name = `${WHO[Math.floor(Math.random() * WHO.length)]![lang === "en" ? 1 : 0]} ${number}`;
    if (!taken(name)) return name;
  }
}
