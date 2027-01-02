import { openAuthSessionAsync } from "expo-web-browser";
import { SITE } from "../../app/site";
import { APP_SCHEME } from "../shared/app";
import { Failed, call } from "./api";

export const WAYS = { google: "Google", apple: "Apple" };
export type Way = keyof typeof WAYS;

/** To Google or Apple, in the phone's own browser over the app, as they ask; it brings back a code that only this app can use: src/worker/in-app.ts. */
export async function enter(way: Way): Promise<boolean> {
  const { proof, check } = await call<{ proof: string; check: string }>("POST", "/api/auth/app/begin", {});
  const back = await openAuthSessionAsync(`${SITE}/api/app/sign-in/${way}?check=${check}`, `${APP_SCHEME}://signed-in`);
  if (back.type !== "success") return false; // closed, without signing in
  const says = new URLSearchParams(back.url.slice(back.url.indexOf("?") + 1)), error = says.get("error");
  if (error && ["access_denied", "user_cancelled_authorize"].includes(error)) return false;
  if (error) throw new Failed(error);
  await call("POST", "/api/auth/app/take", { code: says.get("code"), proof });
  return true;
}
