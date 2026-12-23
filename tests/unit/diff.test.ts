import { describe, expect, it } from 'vitest';
import { commitLine, parseDiff, reviewDiff } from '../../src/core/diff';

const diff = `diff --git a/src/auth/login.ts b/src/auth/login.ts
index 111..222 100644
--- a/src/auth/login.ts
+++ b/src/auth/login.ts
@@ -10,3 +10,5 @@ export function login() {
 context
--- a removed SQL comment
+console.log(user)
+const apiKey = "q8Zr2LmN0pXv"
+// console.log(commented)
 context
diff --git a/.env b/.env
new file mode 100644
--- /dev/null
+++ b/.env
@@ -0,0 +1 @@
+A=1
diff --git a/old.txt b/old.txt
deleted file mode 100644
--- a/old.txt
+++ /dev/null
@@ -1 +0,0 @@
-bye
`;

describe('parseDiff', () => {
  it('counts lines and keeps real line numbers', () => {
    const files = parseDiff(diff);
    expect(files.map((f) => [f.path, f.status, f.additions, f.deletions])).toEqual([
      ['src/auth/login.ts', 'modified', 3, 1],
      ['.env', 'added', 1, 0],
      ['old.txt', 'deleted', 0, 1],
    ]);
    expect(files[0].added.map((l) => l.line)).toEqual([11, 12, 13]);
  });

  it('reads plain diffs, renames and binary files', () => {
    expect(
      parseDiff(
        '--- a.py\t2024\n+++ a.py\t2024\n@@ -1 +1 @@\n-x\n+y\n--- b.py\n+++ b.py\n@@ -1 +1 @@\n-x\n+y',
      ).map((f) => f.path),
    ).toEqual(['a.py', 'b.py']);
    expect(
      parseDiff(
        'diff --git a/a.ts b/b.ts\nsimilarity index 100%\nrename from a.ts\nrename to b.ts',
      )[0],
    ).toMatchObject({ status: 'renamed', path: 'b.ts', oldPath: 'a.ts' });
    expect(
      parseDiff('diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ')[0].binary,
    ).toBe(true);
  });
});

describe('reviewDiff', () => {
  it('puts blocking problems first, with their location', () => {
    const { findings } = reviewDiff(diff)!;
    expect(findings.map((f) => [f.level, f.title, f.file, f.line])).toEqual([
      ['stop', 'Hard-coded credential', 'src/auth/login.ts', 12],
      ['stop', 'Sensitive file added', '.env', undefined],
      ['check', 'console.log left in', 'src/auth/login.ts', 11],
    ]);
    expect(JSON.stringify(findings)).not.toContain('q8Zr2LmN0pXv');
  });

  it('notices code without tests', () => {
    const lines = Array.from({ length: 25 }, (_, i) => `+const v${i} = ${i};`).join('\n');
    const body = `diff --git a/src/a.ts b/src/a.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/a.ts\n@@ -0,0 +1,25 @@\n${lines}`;
    expect(reviewDiff(body)!.findings.map((f) => f.title)).toContain('No test changes');
  });

  it('drafts a commit line from the files', () => {
    const one = (path: string) =>
      reviewDiff(
        `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-x\n+y`,
      )!.commit;
    expect(commitLine(one('README.md'))).toBe('docs: update README.md');
    expect(commitLine(one('src/auth/login.ts'))).toBe('Update login.ts');
    expect(commitLine(one('tests/auth/login.test.ts'))).toBe('test(auth): update login.test.ts');
  });

  it('returns null when the text is not a diff', () => expect(reviewDiff('hello')).toBeNull());
});
