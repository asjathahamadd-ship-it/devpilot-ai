import { isCodePath, isDocPath, isTestPath, riskyFile } from './files';
import { findSecrets } from './secrets';

export interface DiffFile {
  path: string;
  oldPath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  additions: number;
  deletions: number;
  binary: boolean;
  added: { line: number; text: string }[];
}
export interface Finding {
  level: 'stop' | 'check';
  title: string;
  detail: string;
  file?: string;
  line?: number;
}
export interface DiffReview {
  files: DiffFile[];
  additions: number;
  deletions: number;
  findings: Finding[];
  commit: { type: string; scope: string; subject: string };
}

const clean = (p: string) =>
  p
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/\t.*$/, '')
    .replace(/^[abciow]\//, '');

export function parseDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  let newLine = 0;
  const start = (path: string, oldPath = path) => {
    file = {
      path,
      oldPath,
      status: 'modified',
      additions: 0,
      deletions: 0,
      binary: false,
      added: [],
    };
    files.push(file);
  };

  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    // Counting hunk lines matters: a removed line "-- x" looks just like a "--- x" header.
    if (file && (oldLeft > 0 || newLeft > 0)) {
      const f: DiffFile = file;
      if (line.startsWith('+')) {
        f.additions++;
        f.added.push({ line: newLine++, text: line.slice(1) });
        newLeft--;
      } else if (line.startsWith('-')) {
        f.deletions++;
        oldLeft--;
      } else if (!line.startsWith('\\')) {
        newLine++;
        oldLeft--;
        newLeft--;
      }
      continue;
    }
    const git = /^diff --git (?:"?a\/)(.+?)"? "?b\/(.+?)"?$/.exec(line);
    if (git) {
      start(git[2], git[1]);
      continue;
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      if (!file) start('unknown file');
      oldLeft = Number(hunk[1] ?? 1);
      newLeft = Number(hunk[3] ?? 1);
      newLine = Number(hunk[2]);
      continue;
    }
    if (line.startsWith('--- ')) {
      const old = clean(line.slice(4));
      const current = file as DiffFile | null;
      // A plain diff has no "diff --git" line, so this header starts the file.
      if (!current || current.additions || current.deletions) start(old);
      if (old === '/dev/null') file!.status = 'added';
    } else if (line.startsWith('+++ ') && file) {
      const next = clean(line.slice(4));
      if (next === '/dev/null') (file as DiffFile).status = 'deleted';
      else (file as DiffFile).path = next;
    } else if (file) {
      const f: DiffFile = file;
      if (line.startsWith('new file mode')) f.status = 'added';
      else if (line.startsWith('deleted file mode')) f.status = 'deleted';
      else if (line.startsWith('rename from ')) {
        f.status = 'renamed';
        f.oldPath = line.slice(12);
      } else if (/^Binary files|^GIT binary patch/.test(line)) f.binary = true;
    }
  }
  return files;
}

const LEFTOVERS: [RegExp, RegExp, string][] = [
  [/\.[cm]?[jt]sx?$|\.vue$|\.svelte$/, /^\s*debugger\b/, 'debugger statement'],
  [/\.[cm]?[jt]sx?$|\.vue$|\.svelte$/, /\bconsole\.(?:log|debug|trace)\(/, 'console.log left in'],
  [/\.[cm]?[jt]sx?$/, /\b(?:describe|it|test)\.only\(/, '.only() makes every other test skip'],
  [/\.py$/, /\b(?:breakpoint\(\)|i?pdb\.set_trace\(\))/, 'Python breakpoint'],
  [/\.rb$/, /\bbinding\.(?:pry|irb)\b/, 'Ruby breakpoint'],
  [/\.php$/, /\b(?:var_dump|dd)\(/, 'Debug output'],
  [/\.(?:java|kt)$/, /\.printStackTrace\(\)/, 'printStackTrace() instead of logging'],
  [/\.rs$/, /\bdbg!\(/, 'dbg!() left in'],
];

export function reviewDiff(text: string): DiffReview | null {
  const files = parseDiff(text);
  if (!files.length) return null;
  const findings: Finding[] = [];

  for (const f of files) {
    if (f.status === 'deleted') continue;
    const risky = riskyFile(f.path);
    if (risky && f.status !== 'modified')
      findings.push({
        level: risky.kind === 'secret' ? 'stop' : 'check',
        title:
          risky.kind === 'secret' ? 'Sensitive file added' : 'File that should not be committed',
        detail: `${risky.reason}. Remove it and add it to .gitignore.`,
        file: f.path,
      });
    const body = f.added.map((l) => l.text).join('\n');
    for (const s of findSecrets(body))
      findings.push({
        level: 'stop',
        title: s.type,
        detail: `Starts with ${s.preview} Remove it, and replace the key if this was ever pushed.`,
        file: f.path,
        line: f.added[s.line - 1]?.line,
      });
    for (const { line, text: t } of f.added) {
      if (/^(?:<{7} |>{7} |={7}$)/.test(t))
        findings.push({
          level: 'stop',
          title: 'Merge conflict marker',
          detail: 'This conflict was not resolved.',
          file: f.path,
          line,
        });
      for (const [path, re, title] of LEFTOVERS)
        if (path.test(f.path) && !/^\s*(?:\/\/|#|\*)/.test(t) && re.test(t))
          findings.push({
            level: 'check',
            title,
            detail: t.trim().slice(0, 120),
            file: f.path,
            line,
          });
      const todo = /\b(?:TODO|FIXME|HACK)\b.*/.exec(t);
      if (todo && isCodePath(f.path))
        findings.push({
          level: 'check',
          title: 'New to-do comment',
          detail: todo[0].slice(0, 120),
          file: f.path,
          line,
        });
    }
  }

  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);
  const newCode = files
    .filter((f) => isCodePath(f.path) && !isTestPath(f.path))
    .reduce((n, f) => n + f.additions, 0);
  if (newCode >= 20 && !files.some((f) => isTestPath(f.path)))
    findings.push({
      level: 'check',
      title: 'No test changes',
      detail: `${newCode} lines of code added, and no test file was touched.`,
    });
  if (additions + deletions > 600)
    findings.push({
      level: 'check',
      title: 'Large change',
      detail: `${additions + deletions} changed lines are hard to review. Consider splitting it.`,
    });

  findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'stop' ? -1 : 1));
  return { files, additions, deletions, findings, commit: suggestCommit(files) };
}

/** A starting point based only on which files changed. The AI draft reads the change itself. */
function suggestCommit(files: DiffFile[]): DiffReview['commit'] {
  const every = (test: (p: string) => boolean) => files.every((f) => test(f.path));
  const type = every(isTestPath)
    ? 'test'
    : every(isDocPath)
      ? 'docs'
      : every((p) => /^\.github\/|^\.gitlab-ci/.test(p))
        ? 'ci'
        : every((p) =>
              /(?:^|\/)(?:package(?:-lock)?\.json|[\w.-]+\.lock|pnpm-lock\.yaml|requirements.*\.txt|go\.(?:mod|sum)|Dockerfile|build\.gradle(?:\.kts)?)$/.test(
                p,
              ),
            )
          ? 'build'
          : files.some((f) => f.status === 'added' && isCodePath(f.path) && !isTestPath(f.path))
            ? 'feat'
            : 'change';

  const dirs = files.map((f) => f.path.split('/').slice(0, -1));
  const common: string[] = [];
  for (let i = 0; dirs[0]?.[i] && dirs.every((d) => d[i] === dirs[0][i]); i++)
    common.push(dirs[0][i]);
  const scope =
    common.filter((d) => !/^(?:src|lib|app|main|java|kotlin|packages|\.github)$/.test(d)).pop() ??
    '';

  const verbs = { added: 'add', deleted: 'remove', renamed: 'rename', modified: 'update' } as const;
  const main = [...files].sort((a, b) => b.additions + b.deletions - a.additions - a.deletions)[0];
  const name = main.path.split('/').pop()!;
  const more = files.length - 1;
  const subject = `${verbs[main.status]} ${name}${more ? ` and ${more} other file${more > 1 ? 's' : ''}` : ''}`;
  return { type, scope, subject };
}

export const commitLine = ({ type, scope, subject }: DiffReview['commit']) =>
  type === 'change'
    ? `${subject[0].toUpperCase()}${subject.slice(1)}`
    : `${type}${scope ? `(${scope})` : ''}: ${subject}`;
