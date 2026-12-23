# Contributing

Thank you for helping. You need Node.js 22 or newer, and nothing else.

```bash
npm install
npm run dev     # http://localhost:5173
npm test
```

Set `AI_PROVIDER=mock` in `.env` to work on the AI screens without a key. Answers are fake and free.

## Good first changes

**A stack trace is read wrongly.** Add it to `tests/unit/trace.test.ts` with the result you expect, watch it fail, then fix the parser in `src/core/trace.ts`. Remove private paths and names first.

**A common error has no explanation.** Add it to `src/core/hints.ts`. Say what the error means, why it happens and what to check. The first match wins, so keep specific rules above general ones.

**A new language for outlines.** Add it to `src/core/language.ts` and `src/core/outline.ts`, with a test.

**A new kind of secret.** Add a rule to `src/core/secrets.ts`. Build the test value at run time, as the other tests do, so that scanners do not mistake it for a real key.

## Where things are

| Folder       | Contents                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `src/core`   | Analysis. No browser, server or network code, except `github.ts`, which takes `fetch` as an argument |
| `src/server` | API, accounts, limits and AI providers                                                               |
| `src/web`    | React interface                                                                                      |
| `netlify`    | Netlify function and database migrations                                                             |
| `tests`      | `unit`, `api` and `e2e`                                                                              |

## Database changes

Add a new file to `netlify/database/migrations`, named with a timestamp and a short description. Never edit a migration that has been released.

## Before you open a pull request

1. Run `npm run check`. If you changed the interface, also run `npm run test:e2e`.
2. Add a test for anything that could break again.
3. Keep one topic per pull request, and say why the change is needed.
4. If the interface changed, include a picture.

By contributing you agree that your work is released under the MIT licence, and to follow the [code of conduct](CODE_OF_CONDUCT.md).
