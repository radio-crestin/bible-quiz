import type { Country } from "../shared/battle";
import type { Shapes } from "./lands";

export type { Shapes };
/** The maps, in the app itself: each is read only when it is played for. */
const LANDS: Record<Country, () => unknown> = {
  AT: () => require("./lands/AT.json"),
  AU: () => require("./lands/AU.json"),
  BE: () => require("./lands/BE.json"),
  BG: () => require("./lands/BG.json"),
  BR: () => require("./lands/BR.json"),
  CA: () => require("./lands/CA.json"),
  CH: () => require("./lands/CH.json"),
  CZ: () => require("./lands/CZ.json"),
  DE: () => require("./lands/DE.json"),
  ES: () => require("./lands/ES.json"),
  FI: () => require("./lands/FI.json"),
  FR: () => require("./lands/FR.json"),
  GB: () => require("./lands/GB.json"),
  GR: () => require("./lands/GR.json"),
  HR: () => require("./lands/HR.json"),
  HU: () => require("./lands/HU.json"),
  IE: () => require("./lands/IE.json"),
  IT: () => require("./lands/IT.json"),
  MD: () => require("./lands/MD.json"),
  NL: () => require("./lands/NL.json"),
  NO: () => require("./lands/NO.json"),
  NZ: () => require("./lands/NZ.json"),
  PL: () => require("./lands/PL.json"),
  PT: () => require("./lands/PT.json"),
  RO: () => require("./lands/RO.json"),
  RS: () => require("./lands/RS.json"),
  SE: () => require("./lands/SE.json"),
  SK: () => require("./lands/SK.json"),
  UA: () => require("./lands/UA.json"),
  US: () => require("./lands/US.json"),
  world: () => require("./lands/world.json"),
};
export const shapesOf = async (country: Country) => LANDS[country]() as Shapes;
