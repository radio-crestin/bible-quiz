/** Which card of the first page's hand the mouse has chosen (home.css: .up). A chosen card moves aside and up, and what was behind it shows where it lay. Asking only which card is under the mouse would make two cards take turns under a mouse that hardly moves; so it goes by where the cards lie at rest, and by what the mouse has been on since. */
export interface Chosen {
  card?: number;
  /** The mouse has been on it since it moved: what it goes to from there is meant. */
  felt?: boolean;
  /** Chosen where it showed from behind this one, which lies over it again. */
  behind?: number;
}
/** What is under the mouse: the places where the cards lie at rest, the upper one first, and the card that is seen there now. */
export interface Under { places: number[]; seen?: number }

/** What is chosen once the mouse has moved. `still`: the chosen card has come to where it goes. `far`: the mouse has left the spot where it chose it; until then it only trembles, maybe at the edge of two cards. */
export function choose(now: Chosen, { places, seen }: Under, still: boolean, far = true): Chosen {
  const { card } = now, place = places[0];
  if (place === undefined) return card !== undefined && seen === card ? now : {}; // on the part that stands out
  if (card === undefined) return { card: place };
  if (far && now.behind === place && places.includes(card)) return now;
  if (far && place !== card) return { card: place };
  if (seen === card) return still ? { ...now, felt: true } : now;
  if (!far) return now;
  return now.felt && seen !== undefined ? { card: seen, behind: card } : now;
}
