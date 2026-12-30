import { Refused } from "./quizzes";

/** Work that is heavy for the database, a few at a time. The rest wait in line; when it is long already, whoever comes is told to try later. */
export function line(most: number, waiting: number) {
  let busy = 0;
  const next: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy >= most) {
      if (next.length >= waiting) throw new Refused("slow");
      await new Promise<void>((go) => next.push(go));
    } else busy++;
    try {
      return await work();
    } finally {
      const after = next.shift();
      if (after) after(); // it takes this place
      else busy--;
    }
  };
}
