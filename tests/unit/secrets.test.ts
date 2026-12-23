import { describe, expect, it } from 'vitest';
import { findSecrets, redact } from '../../src/core/secrets';

// Built at run time so that no scanner mistakes these fixtures for real keys.
const fake = {
  aws: `AKIA${'ABCDEFGH12345678'}`,
  github: `ghp_${'a1B2'.repeat(9)}`,
  anthropic: `sk-ant-${'x9Y8'.repeat(8)}`,
  openai: `sk-proj-${'k3L4'.repeat(8)}`,
};

describe('findSecrets', () => {
  it.each(Object.entries(fake))('finds a %s key and never shows it in full', (_, value) => {
    const [hit, ...rest] = findSecrets(`line one\nconst k = "${value}"`);
    expect(rest).toEqual([]);
    expect(hit.line).toBe(2);
    expect(hit.preview).not.toContain(value.slice(0, 8));
  });

  it('finds hard-coded passwords in config and code', () => {
    expect(findSecrets('storePassword = "hunter2hunter2"')[0].type).toBe('Hard-coded credential');
    expect(findSecrets('{"password": "s3cr3tvalue"}')).toHaveLength(1);
    expect(findSecrets('DB=postgres://app:Tr0ub4dor@db.host/x')[0].type).toMatch(/connection URL/);
  });

  it.each([
    'password = "${DB_PASSWORD}"',
    'apiKey: "your-api-key"',
    'apiKey = process.env.API_KEY',
    'password: "changeme"',
    'const secret = "xxxxxxxx"',
    "isNew ? 'new-password' : 'current-password'",
    'postgres://user:<password>@host/db',
    'https://example.com:8080/path',
  ])('ignores placeholder %s', (text) => expect(findSecrets(text)).toEqual([]));
});

describe('redact', () => {
  it('removes the value and keeps the line count', () => {
    const key = ['-----BEGIN PRIVATE', 'KEY-----\nabc\ndef\n-----END PRIVATE', 'KEY-----'].join(
      ' ',
    );
    const input = `a\n${key}\nb = "${fake.github}"\nend`;
    const out = redact(input);
    expect(out.count).toBe(2);
    expect(out.text).not.toContain('abc');
    expect(out.text).not.toContain(fake.github);
    expect(out.text.split('\n')).toHaveLength(input.split('\n').length);
  });
});
