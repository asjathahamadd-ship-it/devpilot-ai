import type { RunEvent, RunRequest } from '../core/api';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function send(method: string, path: string, body?: unknown, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      headers: { 'x-devpilot': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError('The server could not be reached. Check your connection and try again.', 0);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(
      data?.error ?? `The server answered with an error (${res.status}).`,
      res.status,
    );
  }
  return res;
}

export const api = async <T>(method: string, path: string, body?: unknown): Promise<T> =>
  (await send(method, path, body)).json() as Promise<T>;

export async function* runAi(request: RunRequest, signal: AbortSignal): AsyncGenerator<RunEvent> {
  const res = await send('POST', '/run', request, signal);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const parts = buffer.split('\n\n');
    buffer = parts.pop()!;
    for (const part of parts) {
      const data = part.split('\n').find((l) => l.startsWith('data: '));
      if (!data) continue;
      const event = JSON.parse(data.slice(6)) as RunEvent;
      finished ||= event.type === 'done' || event.type === 'error';
      yield event;
    }
  }
  if (!finished)
    yield {
      type: 'error',
      message: 'The connection closed before the answer was complete. Try again.',
    };
}
