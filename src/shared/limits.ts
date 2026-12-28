/** Apart from quiz.ts, so that the pages can read them without the schema's code. */
export const FORMAT = "bible-quiz/1";
export const LIMITS = { slides: 100, options: 4, title: 80, question: 240, option: 90, body: 600, report: 200, bytes: 250_000, points: 5000 };
/** The most a right answer earns, where the quiz does not say. */
export const USUAL_POINTS = 1000;
/** How files from before said it. */
export const POINTS_ONCE = { normal: USUAL_POINTS, double: 2 * USUAL_POINTS, none: 0 };

/** 1000, also written 1.000, 1,000 or 1 000. */
export const whole = (cell: string) => {
  const digits = /^\d{1,3}([.,\s]\d{3})+$/.test(cell) ? cell.replace(/\D/g, "") : cell;
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
};
