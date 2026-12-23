import { getDatabase } from '@netlify/database';
import type { Config, Context } from '@netlify/functions';
import { createAi } from '../../src/server/ai';
import { createApp } from '../../src/server/app';
import { loadConfig } from '../../src/server/config';
import { fromPool } from '../../src/server/pool';

const start = async () => {
  const settings = loadConfig({ ...process.env, COOKIE_SECURE: 'true' });
  return createApp({
    db: fromPool(getDatabase().pool),
    ai: await createAi(settings.ai),
    config: settings,
  });
};
let app: ReturnType<typeof start> | undefined;

export default async (req: Request, context: Context) => {
  // A failed start is not kept, so the next request tries again.
  app ??= start().catch((err) => {
    app = undefined;
    throw err;
  });
  return (await app).fetch(req, { ip: context.ip });
};

export const config: Config = { path: '/api/*' };
