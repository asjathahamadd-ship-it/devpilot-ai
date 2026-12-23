import { describe, expect, it } from 'vitest';
import { fetchFile, fetchRepo, parseRepoUrl } from '../../src/core/github';
import { checkRepo, detectStack, repoContext, type RepoSnapshot } from '../../src/core/repo';

const repo = (over: Partial<RepoSnapshot> = {}): RepoSnapshot => ({
  name: 'me/app',
  description: 'An app',
  license: 'MIT',
  truncated: false,
  files: [
    'README.md',
    'LICENSE',
    'CONTRIBUTING.md',
    '.gitignore',
    'package.json',
    'package-lock.json',
    'src/a.ts',
    'tests/a.test.ts',
    '.github/workflows/ci.yml',
  ].map((path) => ({ path, size: 10 })),
  contents: { 'README.md': `# App\n## Install\n${'word '.repeat(80)}`, 'package.json': '{}' },
  ...over,
});
const failing = (r: RepoSnapshot) =>
  checkRepo(r)
    .filter((c) => c.status !== 'pass')
    .map((c) => c.id);

describe('checkRepo', () => {
  it('passes a well-kept repo', () => expect(failing(repo())).toEqual([]));

  it('finds signing keys, passwords, clutter and missing basics', () => {
    const checks = checkRepo(
      repo({
        license: null,
        description: '',
        files: [
          'README.md',
          'app/build.gradle.kts',
          'keystore/app.jks',
          'pc/__pycache__/x.cpython-313.pyc',
          'app/src/main/A.kt',
          'app/src/androidTest/java/x/ExampleInstrumentedTest.java',
        ].map((path) => ({ path, size: 1 })),
        contents: { 'README.md': '# Hi', 'app/build.gradle.kts': 'x\nstorePassword = "abc12345"' },
      }),
    );
    const by = Object.fromEntries(checks.map((c) => [c.id, c]));
    expect(by['secret-files'].paths).toEqual(['keystore/app.jks (signing key store)']);
    expect(by.secrets.paths).toEqual(['app/build.gradle.kts:2 (hard-coded credential)']);
    expect(JSON.stringify(checks)).not.toContain('abc12345');
    expect(checks[0].status).toBe('fix');
    for (const id of [
      'readme',
      'license',
      'tests',
      'ci',
      'gitignore',
      'clutter',
      'contributing',
      'description',
    ])
      expect(by[id].status, id).not.toBe('pass');
  });

  it('allows .env.example but not .env', () => {
    const files = repo().files;
    expect(failing(repo({ files: [...files, { path: '.env.example', size: 1 }] }))).toEqual([]);
    expect(failing(repo({ files: [...files, { path: '.env.local', size: 1 }] }))).toEqual([
      'secret-files',
    ]);
  });

  it('describes the stack and builds bounded context', () => {
    expect(detectStack(repo().files)).toEqual(['Node.js']);
    expect(repoContext(repo({ contents: { a: 'x'.repeat(99_999) } })).length).toBeLessThanOrEqual(
      40_000,
    );
  });
});

describe('github', () => {
  it.each([
    ['https://github.com/a/b', 'b'],
    ['github.com/a/b.git', 'b'],
    ['a/b.js', 'b.js'],
    ['https://github.com/a/b/tree/main/src?x=1', 'b'],
    ['git@github.com:a/b.git', 'b'],
  ])('parses %s', (url, name) => expect(parseRepoUrl(url)).toEqual({ owner: 'a', repo: name }));
  it.each(['', 'hello', 'https://gitlab.com/a/b', 'a/..'])('rejects "%s"', (url) =>
    expect(parseRepoUrl(url)).toBeNull(),
  );

  const fake = (routes: Record<string, () => Response>) =>
    (async (url: string) =>
      (routes[url] ?? (() => new Response('', { status: 404 })))()) as unknown as typeof fetch;

  it('loads a repo', async () => {
    const snap = await fetchRepo(
      'a/b',
      fake({
        'https://api.github.com/repos/a/b': () =>
          Response.json({
            full_name: 'a/b',
            description: null,
            default_branch: 'dev/x',
            license: { spdx_id: 'NOASSERTION' },
          }),
        'https://api.github.com/repos/a/b/git/trees/dev%2Fx?recursive=1': () =>
          Response.json({
            truncated: false,
            tree: [
              { path: 'src', type: 'tree' },
              { path: 'README.md', type: 'blob', size: 5 },
              { path: 'package.json', type: 'blob', size: 5 },
            ],
          }),
        'https://raw.githubusercontent.com/a/b/dev/x/README.md': () => new Response('# hi'),
      }),
    );
    expect(snap).toEqual({
      name: 'a/b',
      description: '',
      license: null,
      truncated: false,
      files: [
        { path: 'README.md', size: 5 },
        { path: 'package.json', size: 5 },
      ],
      contents: { 'README.md': '# hi' }, // a file that fails to load is skipped
    });
  });

  it('explains failures in plain words', async () => {
    await expect(fetchRepo('a/none', fake({}))).rejects.toThrow(/public/);
    await expect(
      fetchRepo(
        'a/b',
        fake({
          'https://api.github.com/repos/a/b': () =>
            new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
        }),
      ),
    ).rejects.toThrow(/60 lookups/);
    await expect(
      fetchRepo('a/b', (async () => {
        throw new TypeError('x');
      }) as unknown as typeof fetch),
    ).rejects.toThrow(/connection/);
  });

  it('loads one file', async () => {
    const f = fake({
      'https://raw.githubusercontent.com/a/b/main/src/my%20app.py': () => new Response('x = 1'),
    });
    expect(await fetchFile('https://github.com/a/b/blob/main/src/my%20app.py#L3', f)).toEqual({
      name: 'my app.py',
      text: 'x = 1',
    });
    await expect(fetchFile('https://evil.com/a/b/blob/main/x', f)).rejects.toThrow(
      /address of a file/,
    );
  });
});
