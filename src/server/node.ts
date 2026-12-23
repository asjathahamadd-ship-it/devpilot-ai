import { existsSync } from 'node:fs';
import { serve, type HttpBindings } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { SECURITY_HEADERS } from '../../security-headers';
import { createAi } from './ai';
import { createApp } from './app';
import { loadConfig } from './config';
import { openDb } from './db';

const config = loadConfig(process.env);
const db = await openDb({ url: config.databaseUrl, dataDir: config.dataDir });
const ai = await createAi(config.ai);
const api = createApp({ db, ai, config });

const server = new Hono<{ Bindings: HttpBindings }>();
server.all('/api/*', (c) => {
  // Anyone can send this header, so it is read only when a proxy you control sets it.
  const forwarded = config.trustProxy
    ? c.req.header('x-forwarded-for')?.split(',').pop()?.trim()
    : '';
  return api.fetch(c.req.raw, { ip: forwarded || c.env.incoming.socket.remoteAddress });
});
if (existsSync('dist/index.html')) {
  server.use(async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.header(name, value);
  });
  server.use(serveStatic({ root: 'dist' }));
  server.get('*', serveStatic({ path: 'dist/index.html' }));
}

serve({ fetch: server.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`DevPilot AI is running at http://${config.host}:${info.port}`);
  console.log(`Database: ${config.databaseUrl ? 'Postgres' : `embedded (${config.dataDir})`}`);
  console.log(
    `AI: ${ai ? `${config.ai.provider}, ${ai.model}` : 'off (set a key in .env to turn it on)'}`,
  );
});
