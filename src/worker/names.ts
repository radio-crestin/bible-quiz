import type { Names } from "../shared/protocol";
import type { Lang } from "../shared/text";

/** Nicknames for players and accounts: someone from the Bible and a number, "Miriam27". Nobody is asked for a real name. [Romanian, English]. */
export const PEOPLE: Record<keyof Names, [string, string][]> = {
  man: [
    ["Noe", "Noah"], ["Iona", "Jonah"], ["Moise", "Moses"], ["Aaron", "Aaron"], ["David", "David"], ["Solomon", "Solomon"], ["Samson", "Samson"], ["Ghedeon", "Gideon"],
    ["Iosua", "Joshua"], ["Caleb", "Caleb"], ["Daniel", "Daniel"], ["Ilie", "Elijah"], ["Elisei", "Elisha"], ["Iacov", "Jacob"], ["Isaac", "Isaac"], ["Avraam", "Abraham"],
    ["Iosif", "Joseph"], ["Beniamin", "Benjamin"], ["Zacheu", "Zacchaeus"], ["Petru", "Peter"], ["Andrei", "Andrew"], ["Ioan", "John"], ["Filip", "Philip"], ["Toma", "Thomas"],
    ["Matei", "Matthew"], ["Luca", "Luke"], ["Marcu", "Mark"], ["Pavel", "Paul"], ["Ștefan", "Stephen"], ["Timotei", "Timothy"], ["Sila", "Silas"], ["Barnaba", "Barnabas"],
    ["Samuel", "Samuel"], ["Natan", "Nathan"], ["Neemia", "Nehemiah"], ["Ezra", "Ezra"], ["Boaz", "Boaz"], ["Enoh", "Enoch"], ["Metusala", "Methuselah"], ["Iosia", "Josiah"],
    ["Ezechia", "Hezekiah"], ["Naaman", "Naaman"],
  ],
  woman: [
    ["Rut", "Ruth"], ["Estera", "Esther"], ["Debora", "Deborah"], ["Sara", "Sarah"], ["Rebeca", "Rebekah"], ["Rahela", "Rachel"], ["Lea", "Leah"], ["Maria", "Mary"],
    ["Marta", "Martha"], ["Lidia", "Lydia"], ["Priscila", "Priscilla"], ["Dorca", "Dorcas"], ["Miriam", "Miriam"], ["Ana", "Hannah"], ["Eva", "Eve"], ["Elisabeta", "Elizabeth"],
    ["Abigail", "Abigail"], ["Naomi", "Naomi"], ["Hulda", "Huldah"], ["Eunice", "Eunice"], ["Lois", "Lois"], ["Suzana", "Susanna"], ["Ioana", "Joanna"], ["Tabita", "Tabitha"],
  ],
};
const NUMBERS = 60;

/** A man's and a woman's name. The page shows the one that fits, so what the person answers there is not sent. */
export function twoNames(lang: Lang, taken: (name: string) => boolean = () => false): Names {
  const one = (people: [string, string][]) => {
    for (let tries = 0; ; tries++) {
      // In a room with nearly every name taken, the numbers go on higher.
      const number = 1 + Math.floor(Math.random() * (NUMBERS + Math.max(0, tries - 500)));
      const name = `${people[Math.floor(Math.random() * people.length)]![lang === "en" ? 1 : 0]}${number}`;
      if (!taken(name)) return name;
    }
  };
  return { man: one(PEOPLE.man), woman: one(PEOPLE.woman) };
}

const KNOWN = new Set(Object.values(PEOPLE).flat(2));
/** Whether the site itself gives this name: nobody types one. */
export const isOurs = (name: string) => {
  const [, who, number] = /^(\p{L}+)([1-9]\d?)$/u.exec(name) ?? [];
  return KNOWN.has(who!) && Number(number) <= NUMBERS;
};
