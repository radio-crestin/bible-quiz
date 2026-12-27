import { hashPassword, verifyPassword } from "better-auth/crypto";
import { DurableObject } from "cloudflare:workers";

/**
 * Hashes passwords. It is a Durable Object only for its processor time: a good hash takes longer than
 * the 10 ms a Worker gets on Cloudflare's free plan, and an object gets 30 seconds. It keeps nothing.
 */
export class Vault extends DurableObject<Env> {
  hash(password: string): Promise<string> {
    return hashPassword(password);
  }

  verify(hash: string, password: string): Promise<boolean> {
    return verifyPassword({ hash, password });
  }
}
