export interface RiskyFile {
  reason: string;
  /** `secret` files can leak access. `clutter` files only bloat the repo. */
  kind: 'secret' | 'clutter';
}

export function riskyFile(path: string): RiskyFile | null {
  const name = path.split('/').pop() ?? path;
  if (/^\.env(?:\..+)?$/.test(name) && !/\.(?:example|sample|template|dist|defaults?)$/.test(name))
    return { kind: 'secret', reason: 'Environment file, which usually holds passwords or keys' };
  if (/\.(?:jks|keystore|p12|pfx)$/i.test(name) && name !== 'debug.keystore')
    return { kind: 'secret', reason: 'Signing key store' };
  if (/\.(?:pem|key|ppk)$/i.test(name) || /^id_(?:rsa|dsa|ecdsa|ed25519)$/.test(name))
    return { kind: 'secret', reason: 'Possible private key' };
  if (/^(?:service-?account.*|credentials|client_secret.*)\.json$/i.test(name))
    return { kind: 'secret', reason: 'Service credentials' };
  if (
    /(?:^|\/)(?:node_modules|__pycache__|\.venv|venv|\.gradle)\//.test(path) ||
    /\.pyc$/.test(name)
  )
    return { kind: 'clutter', reason: 'Generated or installed files' };
  if (/^(?:\.DS_Store|Thumbs\.db|npm-debug\.log)$/.test(name))
    return { kind: 'clutter', reason: 'System file' };
  return null;
}

export const isTestPath = (path: string) =>
  /(?:^|\/)(?:tests?|__tests__|spec|specs|androidTest|e2e)\//i.test(path) ||
  /(?:[._-](?:test|spec)\.\w+|(?:^|\/)test_[^/]+\.py|_test\.(?:go|py|rb|dart)|Tests?\.(?:java|kt|cs|swift))$/.test(
    path,
  );

export const isDocPath = (path: string) =>
  /\.(?:md|mdx|rst|txt|adoc)$/i.test(path) || /^docs?\//i.test(path);

export const isCodePath = (path: string) =>
  /\.(?:[cm]?[jt]sx?|py|java|kts?|go|rs|cs|c|cc|cpp|h|hpp|php|swift|rb|dart|vue|svelte|scala)$/i.test(
    path,
  );
