import { z } from 'zod';

const blank = (v: unknown) => (v === '' ? undefined : v);
const count = (fallback: number) =>
  z.preprocess(blank, z.coerce.number().int().min(0).default(fallback));
const text = z.preprocess(blank, z.string().optional());

const Env = z.object({
  DATABASE_URL: text,
  DATA_DIR: z.preprocess(blank, z.string().default('.data')),
  PORT: count(8787),
  HOST: z.preprocess(blank, z.string().default('127.0.0.1')),
  AI_PROVIDER: z.preprocess(blank, z.enum(['anthropic', 'openai', 'mock', 'none']).optional()),
  AI_MODEL: text,
  AI_MAX_OUTPUT_TOKENS: count(2500),
  AI_DAILY_LIMIT_PER_USER: count(20),
  AI_DAILY_LIMIT_TOTAL: count(200),
  ANTHROPIC_API_KEY: text,
  OPENAI_API_KEY: text,
  OPENAI_BASE_URL: text,
  ALLOW_SIGNUPS: z.preprocess(blank, z.enum(['true', 'false']).default('true')),
  COOKIE_SECURE: z.preprocess(blank, z.enum(['true', 'false']).optional()),
  TRUST_PROXY: z.preprocess(blank, z.enum(['true', 'false']).default('false')),
  NODE_ENV: text,
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined>) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    // Names only. Never print the values, because some of them are secrets.
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ');
    throw new Error(`These environment variables are not valid: ${names}. See .env.example.`);
  }
  const e = parsed.data;
  const provider =
    e.AI_PROVIDER ?? (e.ANTHROPIC_API_KEY ? 'anthropic' : e.OPENAI_API_KEY ? 'openai' : 'none');
  const defaults = { anthropic: 'claude-haiku-5-5', openai: 'gpt-6-luna', mock: 'mock', none: '' };
  return {
    databaseUrl: e.DATABASE_URL,
    dataDir: e.DATA_DIR,
    port: e.PORT,
    host: e.HOST,
    ai: {
      provider,
      model: e.AI_MODEL ?? defaults[provider],
      maxOutputTokens: e.AI_MAX_OUTPUT_TOKENS,
      dailyPerUser: e.AI_DAILY_LIMIT_PER_USER,
      dailyTotal: e.AI_DAILY_LIMIT_TOTAL,
      openaiBaseUrl: e.OPENAI_BASE_URL,
    },
    allowSignups: e.ALLOW_SIGNUPS === 'true',
    secureCookies: e.COOKIE_SECURE ? e.COOKIE_SECURE === 'true' : e.NODE_ENV === 'production',
    trustProxy: e.TRUST_PROXY === 'true',
  };
}
