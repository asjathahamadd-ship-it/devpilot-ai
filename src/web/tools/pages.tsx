import { useDeferredValue, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { commitLine, reviewDiff } from '../../core/diff';
import { fetchRepo } from '../../core/github';
import { LANGUAGE_NAMES } from '../../core/language';
import {
  COMPLEX_AT,
  LONG_AT,
  outlineCode,
  type CodeSymbol,
  type Outline,
} from '../../core/outline';
import {
  checkRepo,
  detectStack,
  repoContext,
  type RepoCheck,
  type RepoSnapshot,
} from '../../core/repo';
import { parseTrace } from '../../core/trace';
import { CODE, DIFF, TRACES } from '../examples';
import { messageOf, plural, useKept, useTitle } from '../hooks';
import { AiPanel } from '../parts/AiPanel';
import { CodeInput, type CodeInputHandle } from '../parts/CodeInput';
import { TraceSummary } from '../parts/Route';
import { CopyButton, Facts, Notice } from '../parts/ui';

function ToolPage({
  title,
  intro,
  input,
  children,
}: {
  title: string;
  intro: string;
  input: ReactNode;
  children: ReactNode;
}) {
  useTitle(title);
  return (
    <main className="tool" id="main">
      <header className="tool-head">
        <h1>{title}</h1>
        <p>{intro}</p>
      </header>
      <div className="tool-grid">
        <div className="tool-in">{input}</div>
        <div className="tool-out">{children}</div>
      </div>
    </main>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

/* ---------- Errors ---------- */

export function ErrorsPage() {
  const [trace, setTrace] = useKept('errors:trace', '');
  const [code, setCode] = useKept('errors:code', '');
  const text = useDeferredValue(trace);
  const result = useMemo(() => (text.trim() ? parseTrace(text) : null), [text]);
  return (
    <ToolPage
      title="Find the cause of an error"
      intro="Paste a stack trace or error message. The route shows how the program got there, and which line of yours to open first."
      input={
        <>
          <CodeInput
            label="Error output"
            value={trace}
            onChange={setTrace}
            rows={14}
            placeholder="Paste the whole error, including the lines that start with “at” or “File”."
            example={{ text: TRACES.JavaScript }}
          />
          <CodeInput
            label="The code around that line (optional, makes the AI fix exact)"
            value={code}
            onChange={setCode}
            rows={8}
            loadable
            placeholder="Paste the function that failed."
          />
        </>
      }
    >
      <section>
        {result ? (
          <TraceSummary trace={result} />
        ) : text.trim() ? (
          <Empty>
            This does not look like a stack trace from JavaScript, Python, Java, Kotlin, C#, Go,
            Rust, PHP or Ruby. Check that you copied all of it. AI can still read it below.
          </Empty>
        ) : (
          <Empty>The line to open first appears here as soon as you paste an error.</Empty>
        )}
      </section>
      <AiPanel
        request={{ tool: 'errors', input: trace, context: code || undefined }}
        action="Suggest a fix"
        promise="Get the cause and a fix"
      />
    </ToolPage>
  );
}

/* ---------- Explain and Docs share the same input ---------- */

function useCode() {
  const [code, setCode] = useKept('code:text', '');
  const [filename, setFilename] = useKept('code:name', '');
  const ref = useRef<CodeInputHandle>(null);
  const text = useDeferredValue(code);
  const name = useDeferredValue(filename);
  const outline = useMemo(() => outlineCode(text, name), [text, name]);
  const input = (
    <>
      <CodeInput
        ref={ref}
        label="Code"
        value={code}
        onChange={(t, n) => {
          setCode(t);
          if (n !== undefined) setFilename(n);
        }}
        loadable
        placeholder="Paste code, drop a file here, or load one from GitHub."
        example={{ text: CODE, filename: 'rows.ts' }}
      />
      <label className="field">
        <span>File name (helps to detect the language)</span>
        <input
          type="text"
          value={filename}
          maxLength={200}
          placeholder="for example app.py"
          onChange={(e) => setFilename(e.target.value)}
        />
      </label>
    </>
  );
  return { code, filename, outline, input, goTo: (line: number) => ref.current?.goToLine(line) };
}

function SyntaxProblem({ outline, goTo }: { outline: Outline; goTo: (line: number) => void }) {
  if (!outline.syntaxError) return null;
  const { line, message } = outline.syntaxError;
  return (
    <Notice kind="warn">
      This code does not parse.{' '}
      <button type="button" className="link" onClick={() => goTo(line)}>
        Line {line}
      </button>
      : {message}
    </Notice>
  );
}

const isLong = (s: CodeSymbol) => s.kind !== 'class' && s.endLine - s.line + 1 > LONG_AT;

export function ExplainPage() {
  const { code, filename, outline, input, goTo } = useCode();
  const functions = outline.symbols.filter((s) => s.kind !== 'class');
  const heavy = functions.filter((s) => s.complexity >= COMPLEX_AT || isLong(s));
  return (
    <ToolPage
      title="Explain code"
      intro="See how a file is built before you read it: what it defines, what it needs, and which parts are hardest to follow."
      input={input}
    >
      <section className="stack">
        {!code.trim() ? (
          <Empty>The outline appears here as soon as there is code.</Empty>
        ) : (
          <>
            <Facts
              items={[
                ['Language', LANGUAGE_NAMES[outline.language]],
                [
                  'Lines',
                  `${outline.lines.toLocaleString('en')} (${outline.codeLines.toLocaleString('en')} with code)`,
                ],
                ['Functions', functions.length],
              ]}
            />
            <SyntaxProblem outline={outline} goTo={goTo} />
            {heavy.length > 0 && (
              <p>
                Hardest to follow:{' '}
                {heavy
                  .slice(0, 3)
                  .map((s) => s.name)
                  .join(', ')}
                . Consider splitting {heavy.length === 1 ? 'it' : 'them'} up.
              </p>
            )}
            {outline.symbols.length > 0 && (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Line</th>
                      <th>Length</th>
                      <th>
                        <abbr
                          title={`One plus the number of branches and loops. ${COMPLEX_AT} or more is hard to test.`}
                        >
                          Branching
                        </abbr>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {outline.symbols.map((s, i) => (
                      <tr key={i}>
                        <td>
                          <code>{s.name}</code> <span className="muted small">{s.kind}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="link"
                            onClick={() => goTo(s.line)}
                            aria-label={`Go to line ${s.line}`}
                          >
                            {s.line}
                          </button>
                        </td>
                        <td className={isLong(s) ? 'flag' : undefined}>{s.endLine - s.line + 1}</td>
                        <td className={s.complexity >= COMPLEX_AT ? 'flag' : undefined}>
                          {s.kind === 'class' ? '' : s.complexity}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {outline.imports.length > 0 && (
              <p>
                <strong>Uses</strong>{' '}
                {outline.imports.map((name, i) => (
                  <span key={name}>
                    {i > 0 && ', '}
                    <code>{name}</code>
                  </span>
                ))}
              </p>
            )}
            {outline.todos.length > 0 && (
              <div>
                <strong>Left to do</strong>
                <ul className="plain">
                  {outline.todos.map((t) => (
                    <li key={t.line}>
                      <button type="button" className="link" onClick={() => goTo(t.line)}>
                        Line {t.line}
                      </button>
                      : {t.text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {outline.method === 'pattern' && !outline.syntaxError && (
              <p className="muted small">
                For {LANGUAGE_NAMES[outline.language]} the outline comes from pattern matching, so
                unusual code may be missed.
              </p>
            )}
            {outline.method === 'none' && (
              <p className="muted small">
                An outline is not available for this language yet. AI can still explain it.
              </p>
            )}
          </>
        )}
      </section>
      <AiPanel
        request={{ tool: 'explain', input: code, filename: filename || undefined }}
        action="Explain this code"
        promise="Get a walkthrough in plain English"
      />
    </ToolPage>
  );
}

export function DocsPage() {
  const { code, filename, outline, input, goTo } = useCode();
  const missing = outline.symbols.filter((s) => !s.documented);
  const done = outline.symbols.length - missing.length;
  return (
    <ToolPage
      title="Write documentation"
      intro="Find the functions and classes that nobody has documented, then draft the comments in your language’s own format."
      input={input}
    >
      <section className="stack">
        {!code.trim() ? (
          <Empty>What is documented, and what is not, appears here as soon as there is code.</Empty>
        ) : outline.symbols.length === 0 ? (
          <>
            <SyntaxProblem outline={outline} goTo={goTo} />
            <Empty>No functions or classes were found in this code.</Empty>
          </>
        ) : (
          <>
            <SyntaxProblem outline={outline} goTo={goTo} />
            <p className="lead">
              {done} of {outline.symbols.length} documented
            </p>
            <meter
              min={0}
              max={outline.symbols.length}
              value={done}
              aria-label="Share that is documented"
            />
            {missing.length > 0 ? (
              <div>
                <strong>Without a doc comment</strong>
                <ul className="plain">
                  {missing.map((s, i) => (
                    <li key={i}>
                      <button type="button" className="link" onClick={() => goTo(s.line)}>
                        Line {s.line}
                      </button>{' '}
                      <code>{s.name}</code> <span className="muted small">{s.kind}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>Everything here has a doc comment.</p>
            )}
          </>
        )}
      </section>
      <AiPanel
        request={{ tool: 'docs', input: code, filename: filename || undefined }}
        action="Write the comments"
        promise="Get your code back with comments added"
      />
    </ToolPage>
  );
}

/* ---------- Diff ---------- */

export function DiffPage() {
  const [diff, setDiff] = useKept('diff:text', '');
  const text = useDeferredValue(diff);
  const review = useMemo(() => (text.trim() ? reviewDiff(text) : null), [text]);
  const stops = review?.findings.filter((f) => f.level === 'stop').length ?? 0;
  return (
    <ToolPage
      title="Review a change before you commit"
      intro="Catch leaked keys, debug code and unresolved conflicts, then get the commit message and pull request text."
      input={
        <CodeInput
          label="Diff"
          value={diff}
          onChange={setDiff}
          placeholder={'Run this in your project and paste the result:\n\n  git diff --staged'}
          example={{ text: DIFF }}
        />
      }
    >
      <section className="stack">
        {!text.trim() ? (
          <Empty>Problems in the changed lines appear here as soon as you paste a diff.</Empty>
        ) : !review ? (
          <Empty>
            This is not a diff. Run “git diff” or “git diff --staged” and paste everything it
            prints.
          </Empty>
        ) : (
          <>
            <p className="lead">
              {stops
                ? `Do not commit this yet: ${plural(stops, 'serious problem')}`
                : review.findings.length
                  ? `${plural(review.findings.length, 'thing')} to look at`
                  : 'No problems found by the checks'}
            </p>
            {review.findings.length > 0 && (
              <ul className="findings">
                {review.findings.map((f, i) => (
                  <li key={i} className={`finding finding-${f.level}`}>
                    <strong>{f.title}</strong>
                    {f.file && (
                      <code>
                        {f.file}
                        {f.line && `:${f.line}`}
                      </code>
                    )}
                    <span>{f.detail}</span>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <strong>{plural(review.files.length, 'file')} changed</strong>
              <ul className="plain">
                {review.files.map((f, i) => (
                  <li key={i}>
                    <code>{f.path}</code>{' '}
                    <span className="small">
                      {f.binary ? (
                        'binary'
                      ) : (
                        <>
                          <span className="plus">+{f.additions}</span>{' '}
                          <span className="minus">−{f.deletions}</span>
                        </>
                      )}
                      {f.status !== 'modified' && ` ${f.status}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <strong>A plain commit message</strong>
              <div className="copy-line">
                <code>{commitLine(review.commit)}</code>
                <CopyButton text={commitLine(review.commit)} />
              </div>
            </div>
          </>
        )}
      </section>
      <AiPanel
        request={{ tool: 'diff', input: diff }}
        action="Review and write it"
        promise="Get a review, commit message and pull request"
      />
    </ToolPage>
  );
}

/* ---------- Repo ---------- */

const GROUPS: [RepoCheck['status'], string][] = [
  ['fix', 'Fix first'],
  ['improve', 'Worth improving'],
  ['pass', 'In good shape'],
];

export function RepoPage() {
  const [url, setUrl] = useKept('repo:url', '');
  const [repo, setRepo] = useKept<RepoSnapshot | null>('repo:data', null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const checks = useMemo(() => (repo ? checkRepo(repo) : []), [repo]);

  const load = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setRepo(await fetchRepo(url));
    } catch (err) {
      setRepo(null);
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  useTitle('Check a repository');
  return (
    <main className="tool tool-single" id="main">
      <header className="tool-head">
        <h1>Check a repository</h1>
        <p>
          Is it ready to share? This looks for exposed keys, missing basics and files that should
          not be there. Public GitHub repositories only.
        </p>
      </header>
      <form className="inline-form repo-form" onSubmit={load}>
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="github.com/owner/repo"
          aria-label="Repository address"
          autoCapitalize="off"
          spellCheck={false}
        />
        <button type="submit" disabled={busy || !url.trim()}>
          {busy ? 'Checking' : 'Check'}
        </button>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      {repo && (
        <>
          <section className="stack" aria-live="polite">
            <h2 className="repo-name">{repo.name}</h2>
            <Facts
              items={[
                ['Built with', detectStack(repo.files).join(', ') || 'Not detected'],
                ['Files', repo.files.length.toLocaleString('en')],
                ['To fix first', checks.filter((c) => c.status === 'fix').length],
              ]}
            />
            {repo.truncated && (
              <Notice kind="warn">
                This repository is very large, and GitHub returned only part of the file list. Some
                results may be wrong.
              </Notice>
            )}
            {GROUPS.map(([status, title]) => {
              const group = checks.filter((c) => c.status === status);
              if (!group.length) return null;
              return (
                <div key={status}>
                  <h3>{title}</h3>
                  <ul className="findings">
                    {group.map((c) => (
                      <li
                        key={c.id}
                        className={`finding finding-${status === 'fix' ? 'stop' : status === 'improve' ? 'check' : 'ok'}`}
                      >
                        <strong>{c.title}</strong>
                        <span>{c.detail}</span>
                        {c.paths && (
                          <ul className="plain paths">
                            {c.paths.slice(0, 8).map((p) => (
                              <li key={p}>
                                <code>{p}</code>
                              </li>
                            ))}
                            {c.paths.length > 8 && <li>and {c.paths.length - 8} more</li>}
                          </ul>
                        )}
                        {c.action && <span>{c.action}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            <p className="muted small">
              The check reads the file list and up to 14 setup files. It does not read your source
              code or git history.
            </p>
          </section>
          <AiPanel
            request={{ tool: 'readme', input: repoContext(repo) }}
            action="Draft a README"
            promise="Get a README based on what is in the repo"
          />
        </>
      )}
    </main>
  );
}
