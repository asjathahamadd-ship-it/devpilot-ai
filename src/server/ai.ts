import type { Config } from './config';

export interface AiRequest {
  system: string;
  prompt: string;
  signal: AbortSignal;
}
export interface Ai {
  model: string;
  /** Yields text as it arrives and returns whether the answer hit the length limit. */
  stream(req: AiRequest): AsyncGenerator<string, { cutOff: boolean }>;
}

export async function createAi(config: Config['ai']): Promise<Ai | null> {
  const { model, maxOutputTokens } = config;

  if (config.provider === 'anthropic') {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    // ANTHROPIC_BASE_URL is read by the SDK. Netlify's AI Gateway can provide it and the key.
    // The key is passed by name so that no other credential in the environment is used instead.
    const client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      authToken: null,
      maxRetries: 1,
      timeout: 55_000,
    });
    return {
      model,
      async *stream({ system, prompt, signal }) {
        const events = await client.messages.create(
          {
            model,
            system,
            max_tokens: maxOutputTokens,
            stream: true,
            messages: [{ role: 'user', content: prompt }],
          },
          { signal },
        );
        let cutOff = false;
        for await (const event of events) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta')
            yield event.delta.text;
          if (event.type === 'message_delta') cutOff = event.delta.stop_reason === 'max_tokens';
        }
        return { cutOff };
      },
    };
  }

  if (config.provider === 'openai') {
    const { default: OpenAI } = await import('openai');
    // Local servers such as Ollama need no key, but the SDK insists on a value.
    const client = new OpenAI({
      maxRetries: 1,
      timeout: 55_000,
      ...(config.openaiBaseUrl && !process.env.OPENAI_API_KEY ? { apiKey: 'not-needed' } : {}),
    });
    const isOpenAi = !config.openaiBaseUrl || /openai\.com|netlify/.test(config.openaiBaseUrl);
    return {
      model,
      async *stream({ system, prompt, signal }) {
        const chunks = await client.chat.completions.create(
          {
            model,
            stream: true,
            // Compatible servers mostly know only the older name for this setting.
            ...(isOpenAi
              ? { max_completion_tokens: maxOutputTokens }
              : { max_tokens: maxOutputTokens }),
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: prompt },
            ],
          },
          { signal },
        );
        let cutOff = false;
        for await (const chunk of chunks) {
          const choice = chunk.choices[0];
          if (choice?.delta?.content) yield choice.delta.content;
          if (choice?.finish_reason === 'length') cutOff = true;
        }
        return { cutOff };
      },
    };
  }

  if (config.provider === 'mock') {
    return {
      model,
      async *stream({ prompt }) {
        const text = `**This is a test response.** No AI model was called.\n\nThe server received ${prompt.length} characters.`;
        for (const word of text.split(/(?<= )/)) {
          await new Promise((r) => setTimeout(r, 15));
          yield word;
        }
        return { cutOff: false };
      },
    };
  }
  return null;
}
