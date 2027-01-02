import { SITE } from "./site";

/** The few pictures that are in the app itself. */
const OWN: Record<string, number> = { "/logo.svg": require("./pictures/logo.png"), "/icon-192.png": require("./pictures/logo.png"), "/icon.svg": require("./pictures/logo.png") };
/** Where the phone finds a picture that a page names. */
export const localPicture = (src: string) => OWN[src] ?? { uri: src.startsWith("/") ? SITE + src : src };
