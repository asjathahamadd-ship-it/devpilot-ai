# Deployment

## Netlify

The repository is ready for Netlify. `netlify.toml` holds the build settings, and the database is created on the first deploy because `@netlify/database` is installed.

1. In Netlify, choose **Add new project**, then **Import an existing project**, and pick the GitHub repository.
2. Leave the build settings as they are, and deploy.
3. Open `/api/health` on your new address. It should answer `{"ok":true}`.

New projects on Netlify's credit-based plans can start private. If visitors are asked to sign in to Netlify, change the project's visibility.

### AI on Netlify

Netlify's [AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/) can supply the key, so you may not need one of your own. It becomes active after the first production deploy, and uses your Netlify credits. To use your own account instead, add `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` as a secret environment variable.

**Set low limits before you share the address.** AI answers and production deploys draw on the same monthly credits. For the free plan, start with:

| Variable                  | Value |
| ------------------------- | ----- |
| `AI_DAILY_LIMIT_PER_USER` | `5`   |
| `AI_DAILY_LIMIT_TOTAL`    | `15`  |

Changes to variables take effect on the next deploy. Set `AI_PROVIDER=none` to turn AI off.

## Any server with Node.js

```bash
npm ci
npm run build:all
NODE_ENV=production DATABASE_URL=postgres://... npm start
```

- Migrations run when the server starts.
- Without `DATABASE_URL` the embedded database is used. That is fine for one person, but back up `DATA_DIR` and run only one copy.
- Put a proxy with HTTPS in front, and set `TRUST_PROXY=true` so that rate limits see the visitor's address.
- Point your uptime check at `/api/health`.

## If something is wrong

| What you see                                 | What to check                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| "AI is not set up on this server"            | No key was found, or `AI_PROVIDER=none`                                    |
| "The AI key on this server was rejected"     | The key is wrong or has expired                                            |
| You are signed out straight after signing in | The site is not on HTTPS. Set `COOKIE_SECURE=false` for local testing only |
| Sign-in fails with "Something went wrong"    | The database. Read the server or function log                              |
