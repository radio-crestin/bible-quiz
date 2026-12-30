/** What GitHub said is remembered this long, in seconds; that it did not answer, or said something else, for a shorter time. */
export const KNOWN = 600, UNSURE = 60;

/**
 * Where the site's code can be read, or null while nobody but its owners can: GitHub then says that the page is not there.
 * The site asks, not the visitor's browser, so GitHub learns nothing about who visits. Any doubt is a no: a link to nothing is worse than none.
 */
export async function sourceOf(repo: string, cache: { match(key: string): Promise<Response | undefined>; put(key: string, answer: Response): Promise<void> }, ask: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init)): Promise<string | null> {
  if (!repo) return null;
  const key = `${repo}?open`; // a name in this cache only: nothing is asked there
  const known = await cache.match(key);
  if (known) return (await known.text()) === "yes" ? repo : null;
  const status = await ask(repo, { method: "HEAD", redirect: "manual", headers: { "user-agent": "link-check" }, signal: AbortSignal.timeout(3000) }).then((r) => r.status, () => 0);
  const seconds = status === 200 || status === 404 ? KNOWN : UNSURE;
  await cache.put(key, new Response(status === 200 ? "yes" : "no", { headers: { "cache-control": `max-age=${seconds}` } }));
  return status === 200 ? repo : null;
}
