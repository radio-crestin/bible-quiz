import { describe, expect, test } from "bun:test";
import { quizSchema } from "../src/shared/quiz";
import { GUIDE, TOOLS } from "../src/worker/tools";
import { SITE } from "./support";

const json = (path: string) => Bun.file(path).json() as Promise<any>;
const [chatgpt, claude, forChatgpt, forClaude, registry] = await Promise.all(["plugin/plugin.json", "plugin/.claude-plugin/plugin.json", "plugin/mcp.json", "plugin/.mcp.json", "server.json"].map(json));
const HOME = "https://concurs.versete-biblice.ro";
const openai = chatgpt.extensions["com.openai"];

// developers.openai.com/plugins/deploy/submission-errors, "Final directory submission", read on 2026-12-28.
describe("the ChatGPT plugin", () => {
  test("keeps to the directory's limits", async () => {
    const { displayName, shortDescription, longDescription, developerName, category, capabilities, defaultPrompt, composerIcon, logo } = openai.interface;
    expect(chatgpt.name).toMatch(/^[a-z0-9][\w-]{0,63}$/i);
    for (const [text, most] of [[displayName, 30], [shortDescription, 30], [developerName, 80], ...capabilities.map((c: string) => [c, 120]), ...defaultPrompt.map((p: string) => [p, 128])]) {
      expect(text).toMatch(/^\S[^\n]*\S$/);
      expect(text.length).toBeLessThanOrEqual(most);
    }
    expect(longDescription.length).toBeWithin(100, 4001);
    expect(["Productivity", "Creativity", "Developer Tools", "Business & Operations", "Data & Analytics", "Communication", "Education & Research", "Security", "Finance", "Healthcare", "Travel", "Entertainment", "Other"]).toContain(category);
    expect(capabilities.length).toBeLessThanOrEqual(20);
    expect(new Set(defaultPrompt).size).toBeWithin(1, 4);
    for (const { subtitle, description } of Object.values<any>(openai.publication.translations)) {
      expect(subtitle.length).toBeLessThanOrEqual(30);
      expect(description.length).toBeLessThanOrEqual(4000);
    }
    for (const icon of [composerIcon, logo]) {
      const head = new DataView(await Bun.file(`plugin/${icon}`).arrayBuffer());
      expect([head.getUint32(16), head.getUint32(20)]).toEqual([512, 512]);
    }
  });

  test("says nothing about prices or other products, which the directory refuses", async () => {
    const files = ["plugin/plugin.json", "plugin/README.md", "plugin/skills/bible-quiz/SKILL.md", "plugin/.claude-plugin/plugin.json", "server.json"];
    const texts = [...(await Promise.all(files.map(async (path) => [path, await Bun.file(path).text()]))), ["the tools", JSON.stringify(TOOLS)], ["the guide", GUIDE]];
    const refused = /\b(free|prices?|pricing|paid|subscri\w+|trials?|discounts?|gratuit\w*|gratis|kahoot)\b/gi;
    expect(texts.flatMap(([where, text]) => (text!.match(refused) ?? []).map((word) => `${where}: ${word}`))).toEqual([]);
  });

  test("gives the reviewers five things that work and three that must not, with tools that exist", () => {
    const { positive, negative } = openai.review.test_cases;
    expect([positive.length, negative.length]).toEqual([5, 3]);
    expect(openai.publication.release_notes).toMatch(/\S/);
    const names = TOOLS.map((tool) => tool.name);
    for (const one of positive) for (const name of one.tools_triggered.split(", ")) expect(names).toContain(name);
    for (const one of [...positive, ...negative]) for (const field of ["description", "prompt", "expected_behavior"]) expect(one[field]).toMatch(/\S/);
  });

  test("has its demo recording on the site, in parts as Safari wants it", async () => {
    const film = openai.review.demo_recording_url.replace(HOME, SITE);
    const whole = await fetch(film), all = Buffer.from(await whole.arrayBuffer());
    expect([whole.status, whole.headers.get("content-type"), whole.headers.get("accept-ranges")]).toEqual([200, "video/mp4", "bytes"]);
    // Safari asks for two bytes first, and plays nothing if it gets them all.
    const size = all.length;
    for (const [range, from, to] of [["0-1", 0, 1], ["100-", 100, size - 1], ["-50", size - 50, size - 1], [`${size - 5}-${size + 99}`, size - 5, size - 1]] as const) {
      const part = await fetch(film, { headers: { range: `bytes=${range}` } });
      expect([part.status, part.headers.get("content-range")]).toEqual([206, `bytes ${from}-${to}/${size}`]);
      expect(Buffer.from(await part.arrayBuffer()).equals(all.subarray(from, to + 1))).toBe(true);
    }
    expect((await fetch(film, { headers: { range: `bytes=${size}-` } })).status).toBe(416);
  });

  test("is at /chatgpt-plugin.zip, whole and with nothing else", async () => {
    const file = Buffer.from(await (await fetch(`${SITE}/chatgpt-plugin.zip`)).arrayBuffer());
    const found: Record<string, Buffer> = {};
    for (let at = 0; file.readUInt32LE(at) === 0x04034b50; ) {
      const [size, name] = [file.readUInt32LE(at + 18), file.readUInt16LE(at + 26)];
      found[file.toString("utf8", at + 30, at + 30 + name)] = file.subarray(at + 30 + name, (at += 30 + name + size));
    }
    expect(Object.keys(found).sort()).toEqual(["LICENSE", "README.md", "assets/icon.png", "mcp.json", "plugin.json", "skills/bible-quiz/SKILL.md"]);
    for (const [path, bytes] of Object.entries(found)) expect(bytes.equals(Buffer.from(await Bun.file(`plugin/${path}`).arrayBuffer()))).toBe(true);
  });
});

test("ChatGPT, Claude and the open registry are given the same version, and the addresses that the site itself gives", async () => {
  expect([claude.version, registry.version]).toEqual([chatgpt.version, chatgpt.version]);
  const { url, extensions } = forChatgpt.mcpServers["bible-quiz"];
  expect([url, forClaude.mcpServers["bible-quiz"].url, registry.remotes[0].url]).toEqual(Array(3).fill(`${HOME}/mcp`));
  const server = (await (await fetch(`${SITE}/.well-known/oauth-authorization-server/api/auth`)).json()) as any;
  const { authorizationUrl, tokenUrl, registrationUrl } = extensions["com.openai"].auth;
  expect([authorizationUrl, tokenUrl, registrationUrl]).toEqual([server.authorization_endpoint, server.token_endpoint, server.registration_endpoint].map((at) => at.replace(SITE, HOME)));
  expect(registry.description.length).toBeLessThanOrEqual(100);
});

test("the pages that the directories link to say what they should without any script, in both languages", async () => {
  const { websiteURL, supportURL, privacyPolicyURL, termsOfServiceURL } = openai.interface;
  expect(claude.privacyPolicyUrl).toBe(privacyPolicyURL);
  for (const [url, en, ro] of [[supportURL, "Create a quiz with ChatGPT or Claude", "Creează un concurs folosind ChatGPT sau Claude"], [privacyPolicyURL, "Privacy policy", "Politica de confidențialitate"], [termsOfServiceURL, "Terms of use", "Termeni de folosire"]]) {
    for (const [languages, title] of [["", en], ["en-GB,en;q=0.9,ro;q=0.5", en], ["ro-RO,ro;q=0.9,en;q=0.8", ro]]) {
      const page = await (await fetch(url.replace(HOME, SITE), { headers: { "accept-language": languages! } })).text();
      expect(page).toContain(`<h1>${title}</h1>`);
      expect(page).toContain("contact@radiocrestin.ro");
      expect(page).toContain(`<title>${title}`);
      expect(page).not.toMatch(/\{(site|mail|controller)\}|undefined/);
      const places = [...page.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
      expect(new Set(places).size).toBe(places.length);
      expect([...page.matchAll(/href="#([^"]+)"/g)].map(([, to]) => to).filter((to) => !places.includes(to))).toEqual([]); // the list of what is on it leads there
      if (url === privacyPolicyURL) expect(page.match(/href="#/g)!.length).toBeGreaterThan(10);
    }
  }
  expect(await (await fetch(supportURL.replace(HOME, SITE))).text()).toContain(`<code>${SITE}/mcp</code>`); // the address that its steps speak of
  const home = await (await fetch(websiteURL.replace(HOME, SITE))).text();
  expect(home).toContain("<h1>Jocuri biblice pentru tine și prietenii tăi</h1>"); // the game itself is drawn by the browser; what it is can be read before
});

test("the proofs for the directories are plain text, and missing until there is one", async () => {
  const proof = await fetch(`${SITE}/.well-known/mcp-registry-auth`);
  expect(proof.headers.get("content-type")).toStartWith("text/plain");
  expect(await proof.text()).toMatch(/^v=MCPv1; k=ed25519; p=[\w+/]{43}=$/);
  const challenge = await fetch(`${SITE}/.well-known/openai-apps-challenge`);
  if (challenge.status !== 404) expect(await challenge.text()).toMatch(/^\S+$/);
});

test("the quiz shown in the plugin's guide is a right one, and the guide speaks to any assistant", async () => {
  const guide = await Bun.file("plugin/skills/bible-quiz/SKILL.md").text();
  expect(guide).not.toMatch(/Claude|ChatGPT/);
  expect(quizSchema.safeParse(JSON.parse(guide.match(/```json\n([\s\S]*?)```/)![1]!)).success).toBe(true);
});
