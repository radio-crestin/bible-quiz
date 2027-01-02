import { Linking } from "react-native";
import { go } from "../src/client/route";
import { isOurs } from "./follow";
import { SITE } from "./site";

/** The page of the site that a link names, if the app has it. */
const pageIn = (link?: string | null) => {
  const to = link?.startsWith(`${SITE}/`) ? link.slice(SITE.length) : link?.startsWith("concurs:") ? link.replace(/^concurs:\/*/, "/") : null;
  return to && isOurs(to) ? to : null;
};
/** Opened by a link to a game, or shown one while it is open. */
export function openedBy() {
  const open = (link?: string | null) => { const page = pageIn(link); if (page) go(page); };
  void Linking.getInitialURL().then(open, () => {});
  Linking.addEventListener("url", ({ url }) => open(url));
}
