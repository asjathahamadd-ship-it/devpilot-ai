# Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React interface] --> Core[Analysis core]
  end
  Core -- public repos --> GitHub
  UI -- only when AI is used --> API[Hono API]
  API --> Redact[Remove secrets]
  Redact --> AI[AI provider]
  API --> DB[(Postgres)]
```

## Main decisions

**Analysis runs in the browser.** `src/core` is plain TypeScript. It works without an account, costs nothing to run, and lets us say honestly that checks do not send your code anywhere. A browser test fails if a check calls the API.

**AI is an addition, not the product.** Finding the right frame in a stack trace is a parsing problem with a correct answer, so code does it. AI is used for what needs language: explaining, drafting and suggesting. The server repeats the analysis and gives the facts to the model, so the model does not have to count lines.

**The browser talks to GitHub directly.** GitHub limits lookups per address. If the server made them, all visitors would share one small allowance.

**One API, two hosts.** `src/server/app.ts` takes its database and AI provider as arguments. `node.ts` runs it as a normal server, `netlify/functions/api.mts` runs it on Netlify, and the tests run it with an in-memory database.

**Postgres everywhere.** Development uses [PGlite](https://pglite.dev), which is Postgres compiled to WebAssembly, so the same SQL runs in every environment and nobody has to install a database.

## An AI request

1. The browser sends the text to `POST /api/run`.
2. The server checks the session, the size, and both daily limits. A single SQL statement does the counting, so parallel requests cannot pass the limit.
3. Known secrets are replaced with a label such as `[REDACTED GitHub token]`.
4. The prompt is built from the task, the computed facts and the redacted text, which is marked as data.
5. The answer streams back as server-sent events. If the provider fails before any text arrives, the use is given back.
6. If the person chose to save it, the redacted input and the answer go into history.

The browser sanitises the answer before showing it. Scripts, images and non-web links are removed. Images are blocked because loading one can send data to another site.

## Accounts

- Passwords use scrypt with a random salt. An unknown email takes as long to check as a wrong password.
- The session cookie is `HttpOnly`, `SameSite=Lax` and `Secure` in production. The database holds only a hash of it.
- Requests that change something need an `x-devpilot` header, which other sites cannot add.
- Sign-up and sign-in are limited per address and per account.

## Tables

| Table      | Holds                                                             |
| ---------- | ----------------------------------------------------------------- |
| `users`    | Email and password hash                                           |
| `sessions` | Token hash and expiry                                             |
| `runs`     | Saved AI answers                                                  |
| `counters` | Daily AI use and rate limits. Expired rows are removed at sign-in |

Deleting a user deletes their sessions and runs.
