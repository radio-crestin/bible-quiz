import type { Question } from "../shared/quiz";
import type { Text } from "../shared/text";
import type { Picked } from "./api";

/** `own`: added by the person themselves, so it stays when the rest is chosen again. `wrote`: it is their own question, whole, and not one of ours. */
export type Item = Picked & { own?: boolean; wrote?: Question };
export interface Draft {
  wish: string; title: Text; list: Item[];
  /** Questions they took out: they don't come back. */
  out: string[];
  said: { few?: [number, number]; none?: boolean };
  /** They gave it a name themselves. */
  named?: boolean;
  asked: boolean;
  /** A question they have begun to write. */
  writing?: Question;
  /** To be done as soon as the page opens: the wish was sent on another one; or they pressed Create, or wanted to write a question, and had to sign in first. */
  next?: "choose" | "create" | "write";
}
export const EMPTY: Draft = { wish: "", title: { ro: "", en: "" }, list: [], out: [], said: {}, asked: false };

/**
 * What was chosen, until it is saved: whoever looks at another page in between, or loads this one again, finds it again.
 * It is the account's own, and is gone with the browser's tab. What somebody chose before they signed in ("") is theirs once they do.
 */
const LEFT = "bq:make";
export const left = {
  of(by: string): Draft {
    try {
      const kept = JSON.parse(sessionStorage.getItem(LEFT) ?? "null") as { by: string; draft: Draft } | null;
      return kept && (kept.by === by || !kept.by) ? { ...EMPTY, ...kept.draft } : EMPTY;
    } catch {
      return EMPTY;
    }
  },
  keep(by: string, draft: Draft) { try { sessionStorage.setItem(LEFT, JSON.stringify({ by, draft })); } catch { /* it lasts as long as the page, then */ } },
  drop() { try { sessionStorage.removeItem(LEFT); } catch { /* nothing was kept */ } },
};
/** A new wish, sent from another page: /make goes on with it. */
export const asked = (wish: string) => left.keep("", { ...EMPTY, wish, next: "choose" });
