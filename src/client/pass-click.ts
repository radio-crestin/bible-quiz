/** Clicks on `link` as somebody clicked elsewhere, with the keys they held: Ctrl or Cmd opens a new tab. */
export function passClick({ ctrlKey, metaKey, shiftKey, altKey }: MouseEvent, link: HTMLElement): void {
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey, altKey }));
}
