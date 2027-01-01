/**
 * Stands in for OpenRouter on this machine, with no model behind it: it finds the names of our tags in what was written, takes all the questions it is shown, and names the quiz with what was written.
 * `bun run dev` starts it, unless .local/secrets has an OPENROUTER_API_KEY. A wish with "broken" in it gets an error.
 */
import { plain } from "../../src/worker/find";
import { EVENTS, PEOPLE, TOPICS } from "../../src/worker/tags";

export const pretendAI = (port = 0) => Bun.serve({
  port, hostname: "127.0.0.1",
  async fetch(request) {
    const { messages, response_format } = (await request.json()) as { messages: { content: string }[]; response_format: { json_schema: { name: string } } };
    const { wish, questions } = JSON.parse(messages.at(-1)!.content) as { wish: string; questions?: string[] };
    await Bun.sleep(600); // as somebody would wait for the real one
    if (/broken/i.test(wish)) return Response.json({ error: { code: 502, message: "broken" } }, { status: 502 });
    const said = plain(wish), count = Number(/\d+/.exec(wish)?.[0] ?? 15);
    const about = [...PEOPLE.values(), ...EVENTS.values(), ...TOPICS.values()].filter((tag) => [tag.ro, tag.en].some((name) => said.includes(plain(name))));
    const named = wish.replace(/^\d+ (de )?(întrebări despre|questions about) /i, "").slice(0, 60); // it knows no other language
    const answer = response_format.json_schema.name === "places"
      ? { name: { ro: named, en: named }, searches: about.length ? [{ about: "", count, tags: about.slice(0, 3).map((tag) => tag.en), kind: "any", passages: [], words: [], sure: false }] : [] }
      : { fit: questions!.flatMap((line) => (/^\d/.test(line) ? [parseInt(line, 10)] : [])), near: [] };
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] });
  },
});
