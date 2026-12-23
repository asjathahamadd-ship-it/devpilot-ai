import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAi } from '../../src/server/ai';
import { loadConfig } from '../../src/server/config';

/** A stand-in for the provider, so the real SDKs are tested without a key or a bill. */
let server: Server;
let url: string;
let events: string[];
let status: number;
let seen: { path?: string; body: Record<string, unknown>; headers: IncomingMessage['headers'] };

beforeEach(async () => {
  status = 200;
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen = { path: req.url, body: JSON.parse(raw), headers: req.headers };
    res.writeHead(status, {
      'content-type': status === 200 ? 'text/event-stream' : 'application/json',
    });
    res.end(status === 200 ? events.join('') : '{"error":{"message":"no","type":"x"}}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  server.close();
});

async function run(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const ai = (await createAi(loadConfig(env).ai))!;
  const stream = ai.stream({ system: 'S', prompt: 'P', signal: AbortSignal.timeout(5000) });
  let text = '';
  for (;;) {
    const step = await stream.next();
    if (step.done) return { text, ...step.value };
    text += step.value;
  }
}
const sse = (data: unknown, event?: string) =>
  `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`;

describe('Anthropic', () => {
  const env = () => ({ ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: url });
  it('streams text and notices a cut-off answer', async () => {
    const e = (data: { type: string } & Record<string, unknown>) => sse(data, data.type);
    events = [
      e({
        type: 'message_start',
        message: {
          id: 'm',
          type: 'message',
          role: 'assistant',
          content: [],
          model: 'x',
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      }),
      e({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
      e({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } }),
      e({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } }),
      e({ type: 'content_block_stop', index: 0 }),
      e({
        type: 'message_delta',
        delta: { stop_reason: 'max_tokens' },
        usage: { output_tokens: 2 },
      }),
      e({ type: 'message_stop' }),
    ];
    expect(await run(env())).toEqual({ text: 'Hello', cutOff: true });
    expect(seen).toMatchObject({
      path: '/v1/messages',
      body: { model: 'claude-haiku-5-5', system: 'S', max_tokens: 2500 },
    });
    expect(seen.headers.authorization ?? seen.headers['x-api-key']).toContain('test-key');
  });
  it('passes on the status of a rejected key', async () => {
    status = 401;
    await expect(run(env())).rejects.toMatchObject({ status: 401 });
  });
});

describe('OpenAI-compatible servers', () => {
  it('streams text without a key, as Ollama needs', async () => {
    events = [
      sse({ choices: [{ index: 0, delta: { content: 'Hi' } }] }),
      sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }),
      'data: [DONE]\n\n',
    ];
    expect(
      await run({ AI_PROVIDER: 'openai', OPENAI_BASE_URL: `${url}/v1`, AI_MODEL: 'local' }),
    ).toEqual({ text: 'Hi', cutOff: false });
    expect(seen).toMatchObject({
      path: '/v1/chat/completions',
      body: { model: 'local', max_tokens: 2500, stream: true },
    });
  });
});
