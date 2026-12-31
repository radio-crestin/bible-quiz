/**
 * Stands in for OpenRouter on this machine, with no model behind it: it finds the names of our tags in what was written, and takes the first questions it is shown.
 * `bun run dev` starts it, unless .local/secrets has an OPENROUTER_API_KEY. A wish with "broken" in it gets an error.
 */
import { plain } from "../../src/worker/find";
import { EVENTS, PEOPLE, TOPICS } from "../../src/worker/tags";

export const pretendAI = (port = 0) => Bun.serve({
  port, hostname: "127.0.0.1",
  async fetch(request) {
    const { messages, response_format } = (await request.json()) as { messages: { content: string }[]; response_format: { json_schema: { name: string } } };
    const { wish, count, questions } = JSON.parse(messages.at(-1)!.content) as { wish: string; count?: number; questions?: string[] };
    await Bun.sleep(600); // as somebody would wait for the real one
    if (/broken/i.test(wish)) return Response.json({ error: { code: 502, message: "broken" } }, { status: 502 });
    const said = plain(wish);
    const about = [...PEOPLE.values(), ...EVENTS.values(), ...TOPICS.values()].filter((tag) => [tag.ro, tag.en].some((name) => said.includes(plain(name))));
    const answer = response_format.json_schema.name === "searches"
      ? { count: Number(/\d+/.exec(wish)?.[0] ?? 15), searches: about.slice(0, 4).map((tag) => ({ tags: [tag.en], bible: "", category: "any", words: "" })) }
      : { numbers: questions!.slice(0, count).map((_, i) => i + 1) };
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] });
  },
});
