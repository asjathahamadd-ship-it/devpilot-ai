# Security

Please do not open a public issue for a vulnerability.

Use **Report a vulnerability** under the repository's **Security** tab. Include the steps to reproduce it and what an attacker could do. You will be credited in the fix unless you prefer not to be.

This is a small project without a guaranteed response time. Only the latest version on `main` receives fixes.

## Useful to know

- `src/core/secrets.ts` finds common formats only. A secret that it misses is a bug worth reporting, and can go in a normal issue if you use a made-up value.
- Pasted text can try to give the AI instructions. The prompt marks it as data, the AI has no tools or access to anything, and its answer is sanitised before display. A way to make an answer run code or load an outside resource is a vulnerability.
- Run the server behind HTTPS. Set `TRUST_PROXY=true` only behind a proxy that you control, because otherwise anyone can avoid the rate limits.
