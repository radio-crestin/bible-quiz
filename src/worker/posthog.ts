import { z } from "zod";
import { GAME_STEPS, PAGES, QUIZ_STEPS, type Step, WAYS } from "../shared/steps";

/** What a page may tell, word for word: anything more is refused. */
const visit = z.uuidv7();
export const told = z.union([
  z.strictObject({ step: z.literal("page visited"), page: z.enum(PAGES), visit }),
  z.strictObject({ step: z.enum(QUIZ_STEPS), visit }),
  z.strictObject({ step: z.enum(GAME_STEPS), way: z.enum(WAYS), visit }),
]);

/** Whoever's browser asks not to be followed is not counted. */
export const mayCount = (headers: Headers) => headers.get("sec-gpc") !== "1" && headers.get("dnt") !== "1";
/** Nor are programs that open pages by themselves. */
export const isVisitor = (headers: Headers) => !/bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(headers.get("user-agent") ?? "");

const EVERY_MS = 5000, TOGETHER = 200, MOST = 5000, PATIENCE_MS = 5000;
type Send = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Passes the steps on to PostHog, some at a time. The site does it, not the visitor's browser: so PostHog learns no internet address, and a page waits for nothing and runs no script of theirs.
 * What PostHog doesn't take is let go: a count is not worth a retry, nor memory.
 */
export class PostHog {
  private waiting: object[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private well = true;

  /** `site`: the only address whose steps are passed on. Without `url` or `token` none are. */
  constructor(private readonly to: { url: string; token: string; site: string }, private readonly send: Send = (url, init) => fetch(url, init)) {}

  /** Whether steps told at this address go anywhere. */
  takes(origin: string) {
    return Boolean(this.to.url && this.to.token) && origin === this.to.site;
  }

  add(step: Step, visit: string, at = new Date()) {
    if (this.waiting.length >= MOST) return;
    const { site } = this.to;
    this.waiting.push({
      event: step.step === "page visited" ? "$pageview" : step.step, // PostHog's own name, which its web reports ask for
      distinct_id: visit, timestamp: at.toISOString(),
      properties: {
        $session_id: visit,
        ...("page" in step && { $current_url: site + step.page, $host: new URL(site).host, $pathname: step.page }),
        ...("way" in step && { way: step.way }),
        $process_person_profile: false, // no profile of anybody
        $geoip_disable: true, // the address it comes from is our server's
      },
    });
    if (this.waiting.length >= TOGETHER) void this.flush();
    else this.timer ??= setTimeout(() => void this.flush(), EVERY_MS);
  }

  /** All that waits, now. It never fails. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const batch = this.waiting.splice(0);
    if (!batch.length) return;
    const why = await this.send(`${this.to.url}/batch/`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ api_key: this.to.token, batch }), signal: AbortSignal.timeout(PATIENCE_MS),
    }).then(async (r) => (await r.body?.cancel(), r.ok ? "" : `it answered ${r.status}`), (error) => String(error));
    if (why && this.well) console.error(`PostHog takes no steps: ${why}`); // once, not every few seconds while it is down
    this.well = !why;
  }
}
