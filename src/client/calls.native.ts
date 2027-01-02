/** Notifications, for who wants one: src/worker/push.ts sends it. The phone asks for the permission only as somebody presses for one, and the app knows nothing of their phone before. */
import * as Notes from "expo-notifications";
import { AppState, Linking, Platform } from "react-native";
import type { Phone } from "../shared/protocol";
import { follow } from "../../app/follow";
import { siteFacts } from "./api";
import { t } from "./words";

const system = Platform.OS as Phone["system"];
export const canCall = async () => (await siteFacts()).calls.includes(system);

export async function phoneHere(): Promise<Phone | null> {
  if (system === "android") await Notes.setNotificationChannelAsync("games", { name: t.callsName, importance: Notes.AndroidImportance.HIGH });
  let { granted, canAskAgain } = await Notes.getPermissionsAsync();
  if (!granted && canAskAgain) ({ granted } = await Notes.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }));
  return granted ? { system, token: String((await Notes.getDevicePushTokenAsync()).data) } : null;
}
export const openSettings = () => void Linking.openSettings();

// Whoever looks at the app sees for themselves that the game starts.
Notes.setNotificationHandler({ handleNotification: async () => { const shown = AppState.currentState !== "active"; return { shouldShowBanner: shown, shouldShowList: shown, shouldPlaySound: shown, shouldSetBadge: false }; } });
/** A tap on one opens the page it is about, also when it is what opens the app. */
const opened = (one: Notes.NotificationResponse | null) => {
  const { data } = one?.notification.request.content ?? {}, { link } = (data ?? {}) as { link?: unknown };
  if (typeof link === "string" && /^\/(en\/)?\d{6}$/.test(link)) follow(link);
};
void Notes.getLastNotificationResponseAsync().then((one) => { opened(one); if (one) Notes.clearLastNotificationResponse(); });
Notes.addNotificationResponseReceivedListener(opened);
