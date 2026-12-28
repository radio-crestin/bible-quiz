/** The keys that move a presentation on: of its host, and of the big screen. */
export function isNext(e: KeyboardEvent): boolean {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) return false;
  const on = (what: string) => Boolean((e.target as Element).closest?.(what));
  if (on("select")) return false; // a list to choose from takes them all for itself
  return e.key === "ArrowRight" || e.key === "PageDown" || !on("button, a, input");
}
