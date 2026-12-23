import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/server/config';

describe('loadConfig', () => {
  it('works with nothing set, and treats blank values as missing', () => {
    expect(loadConfig({ AI_PROVIDER: '', PORT: '' })).toMatchObject({
      port: 8787,
      ai: { provider: 'none' },
    });
  });
  it('picks the provider from the key', () => {
    expect(loadConfig({ ANTHROPIC_API_KEY: 'k' }).ai.provider).toBe('anthropic');
    expect(loadConfig({ OPENAI_API_KEY: 'k', AI_MODEL: 'm' }).ai).toMatchObject({
      provider: 'openai',
      model: 'm',
    });
  });
  it('names the bad variable without printing its value', () => {
    expect(() => loadConfig({ AI_PROVIDER: 'my-secret-key' })).toThrow(/AI_PROVIDER/);
    expect(() => loadConfig({ AI_PROVIDER: 'my-secret-key' })).not.toThrow(/my-secret-key/);
  });
});
