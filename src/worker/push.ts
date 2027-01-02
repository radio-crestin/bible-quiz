/**
 * A word to somebody's phone while the app is closed: straight to Apple's and Google's own services, and through nobody else. Only to who asked for it in the app, and only about what they asked:
 * today that the game they wait for starts (`call` in src/worker/room.ts). Whatever comes later goes the same way: `tell`.
 * What each needs is in docs/deploy.md. Without it the site says so (/api/site), and the app offers nothing of the kind.
 */
import { type KeyObject, createPrivateKey, sign } from "node:crypto";
import { type ClientHttp2Session, connect } from "node:http2";
import { APP } from "../shared/app";
import type { Phone } from "../shared/protocol";
import type { Apple } from "./apple";

/** `link`: the page that a tap opens. `of`: what it is about, so that a newer word takes the place of the one before. `until`: when it is of no use any more, and is not brought. */
export interface Word { title: string; body: string; link: string; of: string; until: number }
/** What a phone's system gives the app is asked for as it is, and nothing else: Apple's goes into an address. */
export const isPhone = (phone: unknown): phone is Phone => { const { system, token } = (phone ?? {}) as Partial<Phone>; return typeof token === "string" && (system === "ios" ? /^[\da-f]{32,400}$/i : system === "android" ? /^[\w:-]{20,1000}$/ : /^(?!)/).test(token); };
/** "gone": the app is not on that phone any more, or its person took the permission back. */
export type Told = "told" | "gone" | "failed";
interface Firebase { project_id: string; client_email: string; private_key: string; token_uri: string }

const part = (of: object) => Buffer.from(JSON.stringify(of)).toString("base64url");
const signed = (head: object, says: object, hash: string, key: KeyObject | { key: KeyObject; dsaEncoding: "ieee-p1363" }) => { const all = `${part(head)}.${part(says)}`; return `${all}.${sign(hash, Buffer.from(all), key).toString("base64url")}`; };
const PASS_MS = 45 * 60_000; // both take a pass for an hour, and Apple wants no new one within twenty minutes

export class Push {
  private readonly google?: Firebase & { key: KeyObject };
  private line?: ClientHttp2Session;
  private passes = new Map<"ios" | "android", { pass: Promise<string>; at: number }>();
  /** `apple`: the key that signs in with Apple is good for this too, once it says so at Apple. `firebase`: a service account's key, as Firebase gives it. */
  constructor(private readonly apple: Apple | undefined, firebase: string | undefined, private readonly at = { apple: "https://api.push.apple.com", google: "https://fcm.googleapis.com" }) {
    if (!firebase) return;
    try {
      const its = JSON.parse(firebase) as Firebase;
      this.google = { ...its, key: createPrivateKey(its.private_key) };
    } catch {
      console.error("FIREBASE_KEY can't be read, so no Android phone hears anything"); // and never what is in it
    }
  }
  get phones(): Phone["system"][] { return [...(this.apple ? ["ios" as const] : []), ...(this.google ? ["android" as const] : [])]; }

  /** Nobody waits for it, and it never throws. */
  async tell({ system, token }: Phone, word: Word): Promise<Told> {
    try {
      return await (system === "ios" ? this.byApple(token, word) : this.byGoogle(token, word));
    } catch (error) {
      console.error(`a word to a phone (${system}) was not taken: ${(error as Error).message}`);
      return "failed";
    }
  }

  private pass(system: "ios" | "android", make: () => Promise<string>): Promise<string> {
    const known = this.passes.get(system), now = Date.now();
    if (known && now - known.at < PASS_MS) return known.pass;
    const pass = make();
    this.passes.set(system, { pass, at: now });
    pass.catch(() => this.passes.delete(system));
    return pass;
  }

  /** https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns: over HTTP/2 alone, on one line for all. */
  private async byApple(token: string, { title, body, link, of, until }: Word): Promise<Told> {
    const { apple } = this;
    if (!apple) return "failed";
    const pass = await this.pass("ios", async () => signed({ alg: "ES256", kid: apple.keyId }, { iss: apple.team, iat: Math.floor(Date.now() / 1000) }, "sha256", { key: apple.key, dsaEncoding: "ieee-p1363" }));
    if (!this.line || this.line.closed || this.line.destroyed) {
      const line = (this.line = connect(this.at.apple));
      line.on("error", () => line.destroy());
      line.on("goaway", () => line.close());
      line.setTimeout(10 * 60_000, () => line.close());
      line.unref?.();
    }
    const asked = this.line.request({
      ":method": "POST", ":path": `/3/device/${token}`, authorization: `bearer ${pass}`, "apns-topic": APP, "apns-push-type": "alert", "apns-priority": "10", "apns-expiration": String(Math.floor(until / 1000)), "apns-collapse-id": of,
    });
    const said = new Promise<{ status: number; why: string }>((ok, no) => {
      let status = 0, why = "";
      asked.setEncoding("utf8");
      asked.on("response", (headers) => void (status = Number(headers[":status"])));
      asked.on("data", (more) => void (why += more));
      asked.on("end", () => ok({ status, why }));
      asked.on("error", no);
      asked.setTimeout(10_000, () => (asked.close(), no(new Error("no answer"))));
    });
    asked.end(JSON.stringify({ aps: { alert: { title, body }, sound: "default" }, link }));
    const { status, why } = await said;
    if (status === 200) return "told";
    if (status === 410 || /BadDeviceToken|DeviceTokenNotForTopic/.test(why)) return "gone";
    if (status === 403) this.passes.delete("ios");
    throw new Error(`${status} ${/"reason":"(\w+)"/.exec(why)?.[1] ?? ""}`);
  }

  /** https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages */
  private async byGoogle(token: string, { title, body, link, of, until }: Word): Promise<Told> {
    const { google } = this;
    if (!google) return "failed";
    const pass = await this.pass("android", async () => {
      const now = Math.floor(Date.now() / 1000), assertion = signed({ alg: "RS256", typ: "JWT" }, { iss: google.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: google.token_uri, iat: now, exp: now + 3600 }, "sha256", google.key);
      const answer = await fetch(google.token_uri, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10_000) });
      if (!answer.ok) throw new Error(`no pass: ${answer.status}`);
      return ((await answer.json()) as { access_token: string }).access_token;
    });
    const message = { token, notification: { title, body }, data: { link }, android: { priority: "HIGH", ttl: `${Math.max(0, Math.round((until - Date.now()) / 1000))}s`, collapse_key: of, notification: { tag: of, channel_id: "games" } } };
    const answer = await fetch(`${this.at.google}/v1/projects/${google.project_id}/messages:send`, { method: "POST", headers: { authorization: `Bearer ${pass}`, "content-type": "application/json" }, body: JSON.stringify({ message }), signal: AbortSignal.timeout(10_000) });
    if (answer.ok) return "told";
    const why = await answer.text();
    if (answer.status === 404 || /UNREGISTERED/.test(why)) return "gone";
    if (answer.status === 401) this.passes.delete("android");
    throw new Error(String(answer.status));
  }
}
