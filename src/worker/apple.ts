import { type KeyObject, createPrivateKey, sign } from "node:crypto";

const APPLE = "https://appleid.apple.com";
/** What a developer account at Apple gives for signing in with it: docs/deploy.md. */
export interface Apple { id: string; team: string; keyId: string; key: KeyObject }

/** Apple sign-in is there once the site has all four. A key that can't be read is as none, and the log says so: the site itself has to start. */
export function appleOf({ APPLE_CLIENT_ID: id, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: key }: Record<string, string | undefined>, team: string): Apple | undefined {
  if (!id || !keyId || !key || !team) return;
  try {
    return { id, team, keyId, key: createPrivateKey(key.replaceAll("\\n", "\n")) };
  } catch {
    console.error("APPLE_PRIVATE_KEY can't be read, so nobody can sign in with Apple");
  }
}

const part = (of: object) => Buffer.from(JSON.stringify(of)).toString("base64url");
/** Apple takes no lasting password from a site, but a word signed with its key. Each is made as it is needed, and good for five minutes. */
export function appleSecret({ id, team, keyId, key }: Apple, now = Math.floor(Date.now() / 1000)): string {
  const said = `${part({ alg: "ES256", kid: keyId })}.${part({ iss: team, iat: now, exp: now + 300, aud: APPLE, sub: id })}`;
  return `${said}.${sign("sha256", Buffer.from(said), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** Tells Apple that somebody has deleted their account here, as it asks of every site: the site then leaves the list in their account there. */
export async function leaveApple(apple: Apple, token: string): Promise<void> {
  const body = new URLSearchParams({ client_id: apple.id, client_secret: appleSecret(apple), token, token_type_hint: "refresh_token" });
  const { ok, status } = await fetch(`${APPLE}/auth/revoke`, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
  if (!ok) throw new Error(`Apple did not end a sign-in: ${status}`);
}
