import { call } from "./api";

/** Who else can say who somebody is, by the name that everybody knows. */
export const WAYS = { google: "Google", apple: "Apple" };
export type Way = keyof typeof WAYS;

/**
 * To Google or Apple: to sign in, or (`link-social`) to add it to the account of who is signed in now. The browser leaves this page for them, and they bring it back to where `asks` says.
 * Whether somebody is signed in when this is over: only in the app for phones, which stays where it is (ways.native.ts).
 */
export async function enter(way: Way, path: "sign-in/social" | "link-social", asks: Record<string, string>): Promise<boolean> {
  const { url } = await call<{ url: string }>("POST", `/api/auth/${path}`, { provider: way, ...asks });
  location.assign(url);
  return false;
}
