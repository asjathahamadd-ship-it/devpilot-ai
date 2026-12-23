import { isCodePath, isTestPath, riskyFile } from './files';
import { findSecrets } from './secrets';

export interface RepoSnapshot {
  name: string;
  description: string;
  license: string | null;
  files: { path: string; size: number }[];
  /** Text of the few files the check needs to read. */
  contents: Record<string, string>;
  truncated: boolean;
}
export interface RepoCheck {
  id: string;
  status: 'pass' | 'improve' | 'fix';
  title: string;
  detail: string;
  /** Shown only when there is something to do. */
  action?: string;
  paths?: string[];
}

const ECOSYSTEMS: { manifest: RegExp; name: string; locks: RegExp | null }[] = [
  {
    manifest: /(?:^|\/)package\.json$/,
    name: 'Node.js',
    locks:
      /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|npm-shrinkwrap\.json)$/,
  },
  { manifest: /(?:^|\/)Cargo\.toml$/, name: 'Rust', locks: /(?:^|\/)Cargo\.lock$/ },
  { manifest: /(?:^|\/)go\.mod$/, name: 'Go', locks: /(?:^|\/)go\.sum$/ },
  { manifest: /(?:^|\/)composer\.json$/, name: 'PHP', locks: /(?:^|\/)composer\.lock$/ },
  { manifest: /(?:^|\/)Gemfile$/, name: 'Ruby', locks: /(?:^|\/)Gemfile\.lock$/ },
  {
    manifest: /(?:^|\/)(?:pyproject\.toml|requirements\.txt|setup\.py)$/,
    name: 'Python',
    locks: null,
  },
  { manifest: /(?:^|\/)build\.gradle(?:\.kts)?$/, name: 'Gradle', locks: null },
  { manifest: /(?:^|\/)pom\.xml$/, name: 'Maven', locks: null },
];

const KEY_FILE =
  /^(?:readme(?:\.\w+)?|\.gitignore|package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|composer\.json|gemfile|pom\.xml|(?:[^/]+\/)?build\.gradle(?:\.kts)?|docker-compose\.ya?ml|config\.(?:json|js|ts|py|ya?ml)|(?:[^/]+\/)?settings\.py|gradle\.properties)$/i;

/** Which files are worth downloading. Kept small so a check costs only a few requests. */
export const keyFiles = (files: RepoSnapshot['files']) =>
  files
    .filter((f) => KEY_FILE.test(f.path) && f.size < 200_000)
    .map((f) => f.path)
    .slice(0, 14);

export function detectStack(files: RepoSnapshot['files']): string[] {
  const root = files.filter((f) => !/(?:^|\/)node_modules\//.test(f.path));
  return ECOSYSTEMS.filter((e) => root.some((f) => e.manifest.test(f.path))).map((e) => e.name);
}

export function checkRepo(repo: RepoSnapshot): RepoCheck[] {
  const paths = repo.files.map((f) => f.path);
  const has = (re: RegExp) => paths.some((p) => re.test(p));
  const checks: RepoCheck[] = [];
  const add = (
    id: string,
    ok: boolean,
    level: 'improve' | 'fix',
    title: string,
    good: string,
    bad: string,
    action: string,
    found?: string[],
  ) =>
    checks.push(
      ok
        ? { id, status: 'pass', title, detail: good }
        : {
            id,
            status: level,
            title,
            detail: bad,
            action,
            ...(found?.length ? { paths: found } : {}),
          },
    );

  const risky = paths.flatMap((p) => {
    const r = riskyFile(p);
    return r ? [{ path: p, ...r }] : [];
  });
  const secretFiles = risky.filter((r) => r.kind === 'secret');
  add(
    'secret-files',
    !secretFiles.length,
    'fix',
    'Key and password files',
    'None found in the file list.',
    `${secretFiles.length} file${secretFiles.length > 1 ? 's' : ''} that can hold keys or passwords ${secretFiles.length > 1 ? 'are' : 'is'} in the repo.`,
    'Replace the key first, because deleting the file does not remove it from git history. Then delete it and add it to .gitignore.',
    secretFiles.map((r) => `${r.path} (${r.reason.toLowerCase()})`),
  );

  const leaked = Object.entries(repo.contents).flatMap(([path, text]) =>
    findSecrets(text).map((s) => `${path}:${s.line} (${s.type.toLowerCase()})`),
  );
  add(
    'secrets',
    !leaked.length,
    'fix',
    'Secrets written in files',
    `None found in the ${Object.keys(repo.contents).length} setup files that were read.`,
    `${leaked.length} possible secret${leaked.length > 1 ? 's' : ''} in setup files.`,
    'Move the value to an environment variable or CI secret, and replace it wherever it was used.',
    leaked,
  );

  const readmePath = paths.find((p) => /^(?:\.github\/|docs\/)?readme(?:\.\w+)?$/i.test(p));
  const readme = readmePath ? (repo.contents[readmePath] ?? '') : '';
  const words = readme.split(/\s+/).filter(Boolean).length;
  add(
    'readme',
    !!readmePath && (words >= 60 || !readme),
    'fix',
    'README',
    readme ? `${words} words.` : 'Present.',
    readmePath ? `Only ${words} words.` : 'There is no README.',
    'Say what the project does, who it is for, and how to run it.',
  );
  if (readme && words >= 60) {
    add(
      'readme-setup',
      /^#+.*\b(?:install|setup|set up|getting started|quick ?start|usage|run|build|download)/im.test(
        readme,
      ),
      'improve',
      'Setup instructions',
      'The README has a setup section.',
      'The README has no setup or usage heading.',
      'Add the exact commands a new person needs.',
    );
  }

  add(
    'license',
    !!repo.license || has(/^(?:licen[cs]e|copying)(?:\.\w+)?$/i),
    'fix',
    'Licence',
    repo.license ? `Licensed under ${repo.license}.` : 'A licence file is present.',
    'There is no licence, so by default nobody else has permission to reuse the code.',
    'Add a LICENSE file. MIT and Apache-2.0 are common choices for open source.',
  );

  const code = paths.filter((p) => isCodePath(p) && !/(?:^|\/)(?:node_modules|vendor)\//.test(p));
  const tests = code.filter(
    (p) => isTestPath(p) && !/Example(?:Unit|Instrumented)?Test\.\w+$/.test(p),
  );
  if (code.length)
    add(
      'tests',
      tests.length > 0,
      'improve',
      'Tests',
      `${tests.length} test file${tests.length > 1 ? 's' : ''}.`,
      'No test files were found.',
      'Start with one test for the part that would hurt most if it broke.',
    );

  add(
    'ci',
    has(
      /^\.github\/workflows\/.+\.ya?ml$|^\.gitlab-ci\.yml$|^\.circleci\/|^azure-pipelines\.yml$|^Jenkinsfile$/,
    ),
    'improve',
    'Automatic checks',
    'A CI workflow is set up.',
    'No CI workflow was found.',
    'Add a GitHub Actions workflow that builds the project and runs the tests on every push.',
  );

  for (const e of ECOSYSTEMS) {
    if (!e.locks || !has(e.manifest)) continue;
    const needsLock = e.name !== 'Go' || /\brequire\b/.test(repo.contents['go.mod'] ?? '');
    if (needsLock)
      add(
        `lock-${e.name}`,
        has(e.locks),
        'improve',
        `${e.name} lock file`,
        'Present, so installs are repeatable.',
        'Missing, so two installs can give different versions.',
        'Commit the lock file that your package manager creates.',
      );
  }

  const clutter = risky.filter((r) => r.kind === 'clutter');
  add(
    'gitignore',
    has(/^\.gitignore$/),
    'improve',
    '.gitignore',
    'Present.',
    'Missing.',
    'Add one for your language. GitHub offers templates.',
  );
  if (clutter.length)
    add(
      'clutter',
      false,
      'improve',
      'Generated files',
      '',
      `${clutter.length} generated or system file${clutter.length > 1 ? 's are' : ' is'} in the repo.`,
      'Run "git rm -r --cached <path>" and add the path to .gitignore.',
      clutter.slice(0, 5).map((r) => r.path),
    );

  const large = repo.files.filter((f) => f.size > 5_000_000);
  if (large.length)
    add(
      'large',
      false,
      'improve',
      'Large files',
      '',
      `${large.length} file${large.length > 1 ? 's are' : ' is'} over 5 MB.`,
      'Use GitHub Releases or Git LFS for large files.',
      large.slice(0, 5).map((f) => `${f.path} (${(f.size / 1e6).toFixed(1)} MB)`),
    );

  add(
    'contributing',
    has(/^(?:\.github\/|docs\/)?contributing(?:\.\w+)?$/i),
    'improve',
    'Contributor guide',
    'Present.',
    'There is no CONTRIBUTING file.',
    'Explain how to run the project, run the tests and open a pull request.',
  );
  add(
    'description',
    !!repo.description,
    'improve',
    'Repository description',
    repo.description,
    'The repo has no description on GitHub.',
    'Add one sentence in the About box, so that people can find it.',
  );

  const order = { fix: 0, improve: 1, pass: 2 };
  return checks.sort((a, b) => order[a.status] - order[b.status]);
}

/** Compact, factual context for drafting a README. */
export function repoContext(repo: RepoSnapshot): string {
  const files = repo.files.filter((f) => riskyFile(f.path)?.kind !== 'clutter');
  const list = files
    .slice(0, 250)
    .map((f) => f.path)
    .join('\n');
  const contents = Object.entries(repo.contents)
    .map(([p, t]) => `--- ${p}\n${t.slice(0, 4000)}`)
    .join('\n\n');
  return `Repository: ${repo.name}\nDescription: ${repo.description || '(none)'}\nLicence: ${repo.license ?? '(none)'}\n\nFiles${files.length > 250 ? ` (first 250 of ${files.length})` : ''}:\n${list}\n\nKey files:\n${contents}`.slice(
    0,
    40_000,
  );
}
