import type { Country } from "../shared/battle";
import type { Text } from "../shared/text";

/** A map as scripts/make/maps.ts drew it, 1000 units long. `at`: the middle of a region, and `room`: how far its border is from there. `base`: where the towers of a base stand, wholly inside it: between their feet, and how large they are drawn. */
export interface Shapes { w: number; h: number; regions: { name: string | Text; at: [number, number]; room: number; base: [x: number, y: number, by: number]; d: string }[] }

/** Only the map that is played for is loaded. The files are found when the first one is asked for: see pictures.ts. In the app all of them are in the app: lands.native.ts. */
export function shapesOf(country: Country): Promise<Shapes> {
  const files = import.meta.glob<Shapes>("./lands/*.json", { import: "default" });
  return files[`./lands/${country}.json`]!();
}
