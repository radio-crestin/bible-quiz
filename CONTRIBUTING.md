# How to help

Thank you for wanting to make Bible Quiz better. You can write in Romanian or in English.

**A wrong question?** You need no GitHub account. While you play, press the button that reports a mistake and write the answer you think is right.

**Something doesn't work, or you have an idea?** Open an issue. For a problem, say what you did, what you expected, what happened, and on which phone or browser.

**A security problem?** Don't write it in an issue. See [SECURITY.md](SECURITY.md).

## Change the code

1. For anything bigger than a small fix, open an issue first, so that nobody works for nothing.
2. Start the site on your computer: the [README](README.md) says how.
3. Make the change on a branch of your own. One change in each pull request is the easiest to read.
4. Run `bun run check` and `bun run test:full`. A bug you fix gets a test that fails without the fix.
5. A new screen, a new way to play or a change in how something looks goes into the app for iPhone and Android as well, in the same pull request. [A few minutes](docs/app.md#a-new-screen-or-a-new-way-to-play) show whether it is right there.
6. Open the pull request: what changes for people who play, and how you checked it. For something on screen, add a picture of a phone and of a computer.

**Good to know**

- Everything people read is in Romanian and in English: `src/client/words.ts` and the files beside it.
- We keep as little as possible about players, and many of them are children. A change that would keep or send more needs an issue first.
- Never put a password, a key, or anybody's address or email in the code, in a test or in a picture. Tests use `example.com`.
- Questions come only from sources that allow it, with their name: see [what you may use](docs/licences.md).

What you send is under the same [MIT licence](LICENSE) as the code, and has to be yours to give.
