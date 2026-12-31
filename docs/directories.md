# Sending Bible Quiz to the directories

Everything the forms ask for, ready to copy. Both need an account that only you have, so nobody else can press Submit for you.

## 1. ChatGPT and Codex
At [platform.openai.com/plugins](https://platform.openai.com/plugins), on a computer. It is free. You need an OpenAI account whose identity is verified ([settings](https://platform.openai.com/settings/organization/general): as yourself, or as Radio Creștin): the plugin is listed under that name.

1. Download [chatgpt-plugin.zip](https://concurs.versete-biblice.ro/chatgpt-plugin.zip). Don't unpack it.
2. Press **Upload new or existing plugin**, choose your identity, then the file. The texts, the icon and the eight review examples are read from it. If the plugin is already there, open it and press **Upload plugin to fix issues**. The check of the skill can take up to two hours; go on meanwhile.
3. Open **MCPs** and choose `bible-quiz`. The box **Domain verification** shows a token that proves the site is yours, and [this address](https://concurs.versete-biblice.ro/.well-known/openai-apps-challenge) already shows the same one. Leave **Challenge Base URL** blank and let the page verify the domain. If the box ever shows another token, it goes in `OPENAI_CHALLENGE` in `src/settings.ts`, and goes online with the next version.
4. Press **Connect**, sign in on the site and allow it. The scan of the tools starts by itself.
5. For the reviewers, make a new account on the site, only for them. In it, open a public quiz and press **Copy to my quizzes**, so that the account isn't empty. Then, in ChatGPT's page, open **Metadata & Skills**, **Review information**, **Review details**, write the account's email and password there and press **Save details**. Login address: `https://concurs.versete-biblice.ro/login`. No code or email confirmation is asked for.
   The film for the reviewers is already in the file: [plugin-demo.mp4](https://concurs.versete-biblice.ro/plugin-demo.mp4). It shows a GPT model at work with the tools, not ChatGPT's own window. If OpenAI wants to see that, record your screen while you try the five examples in ChatGPT, and send them that link.
6. Press **Submit for review**. OpenAI writes to you by email. Once it is approved, press **Publish**.

If it asks why each tool is marked as it is:

| Tool | Changes something? | Can destroy something? | Reaches outside the site? |
|---|---|---|---|
| `list_quizzes`, `get_quiz`, `search_questions`, `list_question_tags` | No, they only read | No | No |
| `create_quiz`, `add_slides` | Yes, they save a new quiz or new slides | No, what was there stays | No, only the person's own quizzes |
| `update_quiz` | Yes | Yes, it replaces the whole quiz | No, only the person's own quizzes |
| `delete_quiz` | Yes | Yes, the quiz can't be brought back | No, only the person's own quizzes |

## 2. Claude
At [claude.ai/directory/manage](https://claude.ai/directory/manage): **Submit new**, then **MCP connector**. You need a paid Claude plan (Pro, Max or Ultra; in a Team, its owner).

| Asked for | Answer |
|---|---|
| Server address | `https://concurs.versete-biblice.ro/mcp` |
| Name | Bible Quiz |
| One line | Make live Bible quizzes in Romanian and English, then play them with a whole room. |
| Description | Bible Quiz is a live game: the questions show on a big screen and everyone answers on their phone. Say the theme, who it is for and how many questions you want. Claude writes the quiz in Romanian and in English, with the right answers and their Bible verses, and saves it in your account at concurs.versete-biblice.ro, where you press Start. It looks first through the thousands of questions of the public quizzes, and writes what is missing. It can also find the public quizzes, read your own, add questions, change a quiz and delete one. It works only on your own quizzes, after you sign in and allow it, and it never sees your email or password. |
| Categories | Education (and Entertainment or Games, if there is one) |
| Documentation | `https://concurs.versete-biblice.ro/assistants` |
| Privacy policy | `https://concurs.versete-biblice.ro/privacy` |
| Support | `contact@radiocrestin.ro` |
| Icon | [icon-512.png](https://concurs.versete-biblice.ro/icon-512.png) |
| Use cases | Make a quiz on a theme for a church, a youth group or Sunday school. Add harder questions to a quiz, worth more points. Check a quiz for missing verses, or translate it. |
| Needed before connecting | A free account at concurs.versete-biblice.ro |
| Reads or writes | Both |
| Company | Radio Creștin, `https://concurs.versete-biblice.ro` |
| Sign-in | Required. OAuth, with automatic registration (DCR) |
| Whose API | Our own. No health data, no sponsored content |
| Tested | Yes: every tool was run with the MCP Inspector |

Then read and tick the seven statements, and **Submit**. Once it is approved, press **Publish**.

The plugin in `plugin/` can be listed beside it (**Plugin bundle**), which adds the guide for writing good questions. For that, Claude's directory wants its files in a public GitHub repository. The connector alone has all the tools, and the short form of the guide.

## 3. The open MCP registry
Other directories copy from it, among them Glama and mcp.directory. Nobody has to press anything: see [assistants.md](assistants.md).
