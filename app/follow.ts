import { openBrowserAsync } from "expo-web-browser";
import { Linking } from "react-native";
import { address, go } from "../src/client/route";
import { pageOf } from "../src/shared/address";
import { PAGES } from "../src/client/app";
import { leaves } from "./browser";
import { SITE } from "./site";

/** Whether the app has a screen of its own for this page. What it has none for, as the editor, opens in the phone's browser, over the app. */
export const isOurs = (page: string) => { const at = pageOf(page.replace(/[?#].*$/, "")).replace(/\/+$/, "") || "/"; return PAGES.some(([pattern]) => pattern.test(at)); };
/** Where a link leads. */
export function follow(href: string) {
  const to = href.startsWith("/") ? href : href.startsWith(`${SITE}/`) ? href.slice(SITE.length) : null;
  if (to && isOurs(to)) return go(to);
  if (/^(mailto|tel|sms|whatsapp):/.test(href)) return void Linking.openURL(href).catch(() => {});
  void openBrowserAsync(to ? SITE + address(to) : href).catch(() => Linking.openURL(href)).catch(() => {});
}
leaves.to = follow;
