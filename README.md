# DevPilot AI

Open-source tools that help you find the cause of an error, understand code, document it, review a change, and check a repository before you share it.

Every tool gives a real answer **without AI and without an account**, worked out in your browser. If you sign in, AI adds an explanation, a fix or a draft on top.

![The error tool showing the route from the start of the program to the line that failed](docs/screenshots/home.png)

## What it does

| Tool        | Straight away, in your browser                                                                                         | With AI                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Errors**  | Finds the first line of _your_ code in a stack trace, follows chained errors to the original, and explains common ones | Cause, fix, and how to confirm it            |
| **Explain** | Outline of functions and classes, how much each one branches, imports and to-dos                                       | Walkthrough in the order the code runs       |
| **Docs**    | Lists what has no doc comment                                                                                          | Your code back with comments added           |
| **Diff**    | Finds leaked keys, debug code, conflict markers and missing tests in the changed lines                                 | Review, commit message and pull request text |
| **Repo**    | Checks a public GitHub repo for exposed keys, licence, README, tests, CI and clutter                                   | README drafted from what is in the repo      |

Stack traces: JavaScript and TypeScript, Python, Java, Kotlin, Android logcat, C#, Go, Rust, PHP and Ruby.
Outlines: JavaScript and TypeScript use a full parser. Python, Java, Kotlin, Go, Rust, C#, C, C++, PHP and Swift use pattern matching, which can miss unusual code.

<table>
<tr>
<td><img src="docs/screenshots/diff.png" alt="Diff review warning about a hard-coded password"></td>
<td><img src="docs/screenshots/explain.png" alt="Code outline with line numbers and branching"></td>
</tr>
</table>

## Run it

You need [Node.js 22](https://nodejs.org) or newer.

```bash
git clone https://github.com/asjathahamadd-ship-it/devpilot-ai.git
cd devpilot-ai
npm install
npm run dev
```

Open http://localhost:5173. There is nothing to configure: accounts and history use an embedded database in `.data/`, and AI stays off until you add a key.

### Turn on AI

Copy `.env.example` to `.env`, set **one** of these, and restart.

| Provider                                          | Settings                                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Anthropic                                         | `ANTHROPIC_API_KEY=...`                                                                                 |
| OpenAI                                            | `OPENAI_API_KEY=...`                                                                                    |
| [Ollama](https://ollama.com), on your own machine | `AI_PROVIDER=openai`, `OPENAI_BASE_URL=http://localhost:11434/v1`, `AI_MODEL=<a model you have pulled>` |
| Fake answers, for development                     | `AI_PROVIDER=mock`                                                                                      |

`.env` is ignored by git. Every setting is explained in [.env.example](.env.example).

### Run it for real

```bash
npm run build:all
NODE_ENV=production npm start
```

This serves the app and the API on port 8787. Put HTTPS in front of it, because sign-in cookies are sent only over HTTPS in production. For Netlify, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Privacy and security

- **Checks run in your browser.** They send nothing to the DevPilot server. The Repo tool asks GitHub directly.
- **AI runs only when you press the button.** The text goes to the server, then to the provider the server owner chose.
- **Known kinds of secrets are removed first**, on the server, before anything is sent or saved. This catches common formats, not every possible secret.
- **API keys stay on the server.** They are never sent to the browser.
- **Passwords** are stored as scrypt hashes, and sessions as hashes of random tokens.
- **Daily AI limits**, per person and for the whole server, protect the owner's bill.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Known limits

- There is no password reset or email verification yet.
- The Repo tool reads the file list and up to 14 setup files. It does not scan source code or git history.
- GitHub allows 60 lookups an hour from one address without an account.
- AI answers can be wrong. Check them before you use them.

## How it is built

React and Vite in the browser, a [Hono](https://hono.dev) API, and Postgres. The analysis lives in `src/core` as plain TypeScript with no dependency on the browser or the server. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the design and the reasons behind it.

| Command            | What it does                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `npm run dev`      | Starts the app and the API, and reloads on changes                                         |
| `npm test`         | Unit and API tests                                                                         |
| `npm run test:e2e` | Browser tests on desktop and phone sizes. Run `npx playwright install chromium` once first |
| `npm run check`    | Everything CI runs, except the browser tests                                               |

## Contributing

Bug reports are useful even without code. A stack trace that DevPilot reads wrongly makes a great first issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
