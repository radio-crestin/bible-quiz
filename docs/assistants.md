# ChatGPT, Claude and other assistants

The site is an MCP server at `https://<your site>/mcp`. Whoever connects an assistant signs in and allows it; it then works on that person's quizzes only, and learns nothing else about them. In Chrome, the page itself offers the same tools through web MCP, which Chrome is still trying out: `src/client/webmcp.ts` has it as Chrome does now (`document.modelContext`) and as the draft of 2026-12-23 does (`window.toolManager`). It works for whoever turns on `chrome://flags/#enable-webmcp-testing`, and for every visitor with Chrome once the site has a token of [the origin trial](https://developer.chrome.com/origintrials/#/view_trial/4163014905550602241), one for each domain, with commas, in `WEBMCP_TRIAL` (`src/settings.ts`). The trial goes until Chrome 166.

For a quiz on a subject two calls are enough: `search_questions` with `closest` (places in the Bible, words and tags that the assistant thinks of itself) gives the nearest questions, short, and `create_quiz` takes a title and their ids. No model of ours is asked, so it costs nothing and takes some hundredths of a second.

`plugin/` is the plugin for both: ChatGPT reads `plugin.json` and `mcp.json`, Claude reads `.claude-plugin/plugin.json` and `.mcp.json`, and the guide in `skills/` is the same. Each build packs ChatGPT's file at `/chatgpt-plugin.zip`. With this repository, Claude Code installs it by `/plugin install bible-quiz --marketplace radio-crestin/bible-quiz`.

## In the directories
[directories.md](directories.md) has each step and each answer for ChatGPT's and Claude's. For a new version, put a new number in `plugin/plugin.json`, `plugin/.claude-plugin/plugin.json` and `server.json`, and deploy first.

The open MCP registry, which other directories copy from, takes `server.json`: `mcp-publisher login http --domain concurs.versete-biblice.ro --private-key <the key>`, then `mcp-publisher publish`. The open half of the key is `MCP_REGISTRY_PROOF` in `src/settings.ts`; if the key is lost, make a new pair and deploy.
