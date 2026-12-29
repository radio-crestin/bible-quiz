/** Answers kept in memory for as long as their max-age says. */
export function remembered() {
  const kept = new Map<string, { said: string; until: number }>();
  return {
    async match(key: string): Promise<Response | undefined> {
      const it = kept.get(key);
      return it && it.until > Date.now() ? new Response(it.said) : undefined;
    },
    async put(key: string, answer: Response): Promise<void> {
      const seconds = Number(/max-age=(\d+)/.exec(answer.headers.get("cache-control") ?? "")?.[1] ?? 0);
      kept.set(key, { said: await answer.text(), until: Date.now() + seconds * 1000 });
    },
  };
}
