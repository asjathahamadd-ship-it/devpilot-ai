import { createHash, randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import {
  MAX_INPUT,
  MIN_PASSWORD,
  TOOLS,
  type Run,
  type RunEvent,
  type RunSummary,
  type Session,
  type User,
} from '../core/api';
import { redact } from '../core/secrets';
import type { Ai } from './ai';
import type { Config } from './config';
import type { Db } from './db';
import { giveBack, sweep, take, used } from './limits';
import { hashPassword, verifyPassword } from './passwords';
import { buildPrompt, titleFor } from './prompts';

export interface Deps {
  db: Db;
  ai: Ai | null;
  config: Pick<Config, 'ai' | 'allowSignups' | 'secureCookies'>;
}
type Env = { Bindings: { ip?: string }; Variables: { user: User | null } };

const COOKIE = 'devpilot_session';
const SESSION_DAYS = 30;
const DAY = 86_400;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 503, message: string): never => {
  throw new HTTPException(status, { message });
};

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address.'));
const newPassword = z
  .string()
  .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters for the password.`)
  .max(200, 'That password is too long.');
const Signup = z.object({ email, password: newPassword });
const Login = z.object({ email, password: z.string().max(200) });
const ChangePassword = z.object({ current: z.string().max(200), next: newPassword });
const RunBody = z.object({
  tool: z.enum(TOOLS),
  input: z
    .string()
    .max(
      MAX_INPUT,
      `The text is too long. The limit is ${MAX_INPUT.toLocaleString('en')} characters.`,
    )
    .refine((s) => s.trim(), 'There is nothing to analyse yet.'),
  filename: z.string().max(200).optional(),
  context: z
    .string()
    .max(MAX_INPUT / 2, 'The related code is too long.')
    .optional(),
  question: z.string().max(500, 'Keep the question under 500 characters.').optional(),
  save: z.boolean().default(true),
});

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const result = schema.safeParse(await c.req.json().catch(() => null));
  if (!result.success) {
    const issue = result.error.issues[0];
    fail(
      400,
      issue.code === 'custom' ||
        issue.code === 'too_small' ||
        issue.code === 'too_big' ||
        issue.code === 'invalid_format'
        ? issue.message
        : 'The request is not valid.',
    );
  }
  return result.data as z.infer<T>;
}

export function createApp({ db, ai, config }: Deps) {
  const app = new Hono<Env>().basePath('/api');
  const secure = config.secureCookies;
  const cookie = { httpOnly: true, sameSite: 'Lax', path: '/', secure } as const;

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
    // Log the error itself, never the request, because requests hold people's code.
    console.error(`${c.req.method} ${c.req.path} failed:`, err.message);
    return c.json({ error: 'Something went wrong on the server. Try again in a moment.' }, 500);
  });
  app.notFound((c) => c.json({ error: 'Not found.' }, 404));

  app.use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    // Other sites cannot add this header without permission, so forged requests stop here.
    if (!['GET', 'HEAD'].includes(c.req.method) && c.req.header('x-devpilot') !== '1')
      fail(403, 'This request did not come from the app.');
    await next();
  });
  app.use(
    bodyLimit({ maxSize: 512 * 1024, onError: () => fail(400, 'The request is too large.') }),
  );

  const loadUser = async (c: Context<Env>): Promise<User | null> => {
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const rows = await db.query<User>(
      `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha(token)],
    );
    return rows[0] ?? null;
  };
  const requireUser = async (c: Context<Env>): Promise<User> =>
    (await loadUser(c)) ?? fail(401, 'Sign in to continue.');

  const startSession = async (c: Context<Env>, userId: string) => {
    const token = randomBytes(32).toString('base64url');
    await db.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))',
      [sha(token), userId, SESSION_DAYS],
    );
    setCookie(c, COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * DAY });
  };
  /** Addresses are hashed, and the row disappears when the window ends. */
  const limitIp = async (c: Context<Env>, action: string, limit: number, seconds: number) => {
    if (!(await take(db, `${action}:ip:${sha(c.env?.ip ?? 'unknown')}`, limit, seconds)))
      fail(429, 'Too many attempts. Wait a while and try again.');
  };

  const today = () => new Date().toISOString().slice(0, 10);
  const userKey = (id: string) => `ai:user:${id}:${today()}`;
  const totalKey = () => `ai:total:${today()}`;

  const session = async (user: User | null): Promise<Session> => ({
    user: user && { id: user.id, email: user.email },
    ai: {
      available: ai !== null,
      model: ai?.model ?? null,
      dailyLimit: config.ai.dailyPerUser,
      remaining: user
        ? Math.max(0, config.ai.dailyPerUser - (await used(db, userKey(user.id))))
        : null,
    },
  });

  app.get('/health', async (c) => {
    await db.query('SELECT 1');
    return c.json({ ok: true });
  });
  app.get('/session', async (c) => c.json(await session(await loadUser(c))));

  app.post('/signup', async (c) => {
    if (!config.allowSignups) fail(403, 'New accounts are turned off on this server.');
    const input = await body(c, Signup);
    await limitIp(c, 'signup', 5, 3600);
    const rows = await db.query<User>(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id, email',
      [input.email, await hashPassword(input.password)],
    );
    if (!rows[0]) fail(409, 'There is already an account with this email. Sign in instead.');
    await startSession(c, rows[0].id);
    return c.json(await session(rows[0]), 201);
  });

  app.post('/login', async (c) => {
    const input = await body(c, Login);
    await limitIp(c, 'login', 30, 900);
    if (!(await take(db, `login:email:${sha(input.email)}`, 10, 900)))
      fail(429, 'Too many attempts for this account. Try again in 15 minutes.');
    const [user] = await db.query<User & { password_hash: string }>(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [input.email],
    );
    if (!(await verifyPassword(input.password, user?.password_hash)))
      fail(401, 'The email or password is not correct.');
    await sweep(db);
    await startSession(c, user.id);
    return c.json(await session(user));
  });

  app.post('/logout', async (c) => {
    const token = getCookie(c, COOKIE);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
    deleteCookie(c, COOKIE, cookie);
    return c.json(await session(null));
  });

  const checkPassword = async (user: User, password: string) => {
    if (!(await take(db, `confirm:${user.id}`, 10, 900)))
      fail(429, 'Too many attempts. Try again in 15 minutes.');
    const [row] = await db.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [user.id],
    );
    if (!(await verifyPassword(password, row?.password_hash)))
      fail(403, 'The current password is not correct.');
  };

  app.post('/account/password', async (c) => {
    const user = await requireUser(c);
    const input = await body(c, ChangePassword);
    await checkPassword(user, input.current);
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
      user.id,
      await hashPassword(input.next),
    ]);
    // Sign out everywhere, then start again here.
    await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    await startSession(c, user.id);
    return c.json({ ok: true });
  });

  app.post('/account/delete', async (c) => {
    const user = await requireUser(c);
    const input = await body(c, z.object({ password: z.string().max(200) }));
    await checkPassword(user, input.password);
    await db.query('DELETE FROM users WHERE id = $1', [user.id]);
    deleteCookie(c, COOKIE, cookie);
    return c.json(await session(null));
  });

  app.get('/runs', async (c) => {
    const user = await requireUser(c);
    const rows = await db.query<RunSummary>(
      `SELECT id, tool, title, created_at AS "createdAt" FROM runs
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [user.id],
    );
    return c.json(rows);
  });
  const runId = (c: Context<Env>) =>
    z.uuid().safeParse(c.req.param('id')).data ?? fail(404, 'That item no longer exists.');
  app.get('/runs/:id', async (c) => {
    const user = await requireUser(c);
    const [run] = await db.query<Run>(
      `SELECT id, tool, title, input, output, model, created_at AS "createdAt"
       FROM runs WHERE id = $1 AND user_id = $2`,
      [runId(c), user.id],
    );
    return c.json(run ?? fail(404, 'That item no longer exists.'));
  });
  app.delete('/runs/:id', async (c) => {
    const user = await requireUser(c);
    await db.query('DELETE FROM runs WHERE id = $1 AND user_id = $2', [runId(c), user.id]);
    return c.json({ ok: true });
  });
  app.delete('/runs', async (c) => {
    const user = await requireUser(c);
    await db.query('DELETE FROM runs WHERE user_id = $1', [user.id]);
    return c.json({ ok: true });
  });

  app.post('/run', async (c) => {
    const user = await requireUser(c);
    const raw = await body(c, RunBody);
    if (!ai) return fail(503, 'AI is not set up on this server. The checks above still work.');

    const mine = userKey(user.id);
    const total = totalKey();
    const count = await take(db, mine, config.ai.dailyPerUser, DAY);
    if (!count)
      return fail(
        429,
        `You have used your ${config.ai.dailyPerUser} AI answers for today. The checks still work, and the count resets at midnight UTC.`,
      );
    if (!(await take(db, total, config.ai.dailyTotal, DAY))) {
      await giveBack(db, mine);
      return fail(
        429,
        'This server has reached its AI limit for today. The checks still work, and the count resets at midnight UTC.',
      );
    }

    // Secrets are removed before anything is sent to the AI provider or saved.
    const parts = {
      input: redact(raw.input),
      context: redact(raw.context ?? ''),
      question: redact(raw.question ?? ''),
    };
    const run = {
      ...raw,
      input: parts.input.text,
      context: parts.context.text,
      question: parts.question.text,
    };
    const redacted = parts.input.count + parts.context.count + parts.question.count;

    return streamSSE(c, async (stream) => {
      const send = (event: RunEvent) => stream.writeSSE({ data: JSON.stringify(event) });
      const stop = new AbortController();
      stream.onAbort(() => stop.abort());
      let output = '';
      try {
        await send({ type: 'start', model: ai.model, redacted });
        const chunks = ai.stream({ ...buildPrompt(run), signal: stop.signal });
        let step = await chunks.next();
        for (; !step.done; step = await chunks.next()) {
          output += step.value;
          await send({ type: 'text', text: step.value });
        }
        if (stop.signal.aborted) return;
        if (!output.trim()) throw new Error('The model returned no text');
        let id: string | null = null;
        if (run.save) {
          const rows = await db.query<{ id: string }>(
            'INSERT INTO runs (user_id, tool, title, input, output, model) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
            [user.id, run.tool, titleFor(run), run.input, output, ai.model],
          );
          id = rows[0].id;
        }
        await send({
          type: 'done',
          id,
          remaining: Math.max(0, config.ai.dailyPerUser - count),
          cutOff: step.value.cutOff,
        });
      } catch (err) {
        if (stop.signal.aborted) return;
        // Nobody pays for an answer that never arrived.
        if (!output) await Promise.all([giveBack(db, mine), giveBack(db, total)]);
        const status = (err as { status?: number }).status;
        console.error('AI request failed:', status ?? '', (err as Error).name);
        await send({
          type: 'error',
          message:
            status === 429 || status === 529
              ? 'The AI service is busy. Try again in a minute.'
              : status === 401 || status === 403
                ? 'The AI key on this server was rejected. The owner needs to check it.'
                : 'The AI service did not finish the answer. Try again.',
        });
      }
    });
  });

  return app;
}
