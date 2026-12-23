export interface SecretFinding {
  type: string;
  line: number;
  /** Safe to display: only the first few characters are kept. */
  preview: string;
  start: number;
  end: number;
}

interface Rule {
  type: string;
  re: RegExp;
  /** Capture group holding the secret itself. 0 means the whole match. */
  group?: number;
  /** Generic rules also match placeholders, which are then filtered out. */
  generic?: boolean;
}

const RULES: Rule[] = [
  {
    type: 'Private key',
    re: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g,
  },
  { type: 'AWS access key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    type: 'GitHub token',
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g,
  },
  { type: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { type: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { type: 'OpenAI API key', re: /\bsk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g },
  { type: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}/g },
  { type: 'Slack token', re: /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g },
  { type: 'Stripe secret key', re: /\b[rs]k_live_[A-Za-z0-9]{16,}\b/g },
  { type: 'npm token', re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  {
    type: 'JSON web token',
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  },
  {
    type: 'Password in a connection URL',
    re: /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"'`]+:([^\s@"'`/]+)@/gi,
    group: 1,
    generic: true,
  },
  {
    type: 'Hard-coded credential',
    re: /(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|access[_-]?token|private[_-]?key)["']?\s*(?:=>|:=|=|:)\s*["'`]([^"'`\s]{6,})["'`]/gi,
    group: 1,
    generic: true,
  },
];

const PLACEHOLDER =
  /^(?:\$\{?|\{\{|<|%|#\{|process\.|env[.(]|os\.)|^(?:x+|\*+|\.+)$|your[_-]?|example|placeholder|change[_-]?me|redacted|dummy|^(?:password|secret|string|undefined|null|true|false)$|^[a-z]+-password$/i;

export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) line++;
  return line;
}

export function findSecrets(text: string): SecretFinding[] {
  const found: SecretFinding[] = [];
  for (const rule of RULES) {
    for (const match of text.matchAll(rule.re)) {
      const value = rule.group ? match[rule.group] : match[0];
      if (!value || (rule.generic && PLACEHOLDER.test(value))) continue;
      const start =
        rule.group === undefined ? match.index : match.index + match[0].lastIndexOf(value);
      const end = start + value.length;
      // Specific rules come first, so an overlapping generic hit adds nothing.
      if (found.some((f) => start < f.end && end > f.start)) continue;
      const preview = value.startsWith('-----')
        ? 'private key block'
        : `${value.slice(0, value.length >= 16 ? 4 : 1)}…`;
      found.push({ type: rule.type, line: lineAt(text, start), preview, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Replaces every detected secret, keeping line numbers intact. */
export function redact(text: string): { text: string; count: number } {
  const found = findSecrets(text);
  let out = '';
  let pos = 0;
  for (const f of found) {
    const newlines = text.slice(f.start, f.end).split('\n').length - 1;
    out += `${text.slice(pos, f.start)}[REDACTED ${f.type}]${'\n'.repeat(newlines)}`;
    pos = f.end;
  }
  return { text: out + text.slice(pos), count: found.length };
}
