/** From the usual size (1) down to `least`, the first with which it fits; `least` when none does. */
export function largest(set: (part: number) => void, fits: () => boolean, least = 0.5): number {
  let part = 1;
  for (set(part); part > least && !fits(); set(part)) part = Math.max(least, part - 0.03);
  return part;
}

/** The heights of rows that need so much each, in this room. What is left over goes to all alike; where there is not enough, the short ones have what they need and the long ones the same each. */
export function shares(needs: number[], room: number): number[] {
  let most = Infinity, left = room;
  [...needs].sort((a, b) => a - b).forEach((need, n) => {
    if (most === Infinity && need * (needs.length - n) > left) most = left / (needs.length - n);
    left -= need;
  });
  return needs.map((need) => Math.min(need, most) + Math.max(0, left) / needs.length);
}
