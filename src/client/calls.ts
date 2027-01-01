import type { Phone } from "../shared/protocol";

/** Whether the phone in somebody's hand can be told something while the app is closed. Only in the app (calls.native.ts): a page tells nobody anything once it is closed. */
export const canCall = async () => false;
/** Asks the phone for the permission, where it was not given yet, and for what it is then told by. Null: it was refused. */
export const phoneHere = async (): Promise<Phone | null> => null;
/** Where the permission can be given after all. */
export const openSettings = () => {};
