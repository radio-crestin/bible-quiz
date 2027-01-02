import { address, inStoreApp } from "./route";

interface Screens { currentScreen: Place; screens: Place[] }
interface Place { availLeft: number; availTop: number; availWidth: number; availHeight: number }
declare global {
  interface Window { getScreenDetails?: () => Promise<Screens> }
  interface Screen { isExtended?: boolean }
}

/** Opens the big screen in its own window, on the projector itself where the browser lets us place it. False: it was blocked. */
export async function openProjector(code: string): Promise<boolean> {
  let at = { availLeft: 80, availTop: 60, availWidth: Math.min(1280, screen.availWidth - 100), availHeight: Math.min(760, screen.availHeight - 100) };
  if (screen.isExtended && window.getScreenDetails) {
    try {
      const { screens, currentScreen } = await window.getScreenDetails();
      at = screens.find((s) => s !== currentScreen) ?? at;
    } catch {
      // Not allowed: it opens here, and is moved by hand.
    }
  }
  const place = `popup,left=${at.availLeft},top=${at.availTop},width=${at.availWidth},height=${at.availHeight}`;
  const opened = window.open(address(`/screen/${code}`), `bible-quiz-${code}-${Date.now()}`, place);
  opened?.focus();
  return opened !== null || inStoreApp; // the app opens it in the phone's browser, and has no window to show for it
}
