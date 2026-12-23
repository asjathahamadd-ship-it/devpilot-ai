import { useDeferredValue, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { parseTrace } from '../../core/trace';
import { TRACES } from '../examples';
import { useTitle } from '../hooks';
import { TraceSummary } from '../parts/Route';
import { CopyButton } from '../parts/ui';
import { REPO_URL } from '../site';

const TOOLS: [path: string, name: string, now: string, withAi: string][] = [
  [
    '/errors',
    'Find the cause of an error',
    'The line of yours to open first, the original error behind a chain, and what common errors mean',
    'The cause explained, a fix, and how to confirm it',
  ],
  [
    '/explain',
    'Explain code',
    'An outline with every function, how much it branches, what it imports and what is left to do',
    'A walkthrough in the order the code runs',
  ],
  [
    '/docs',
    'Write documentation',
    'A list of everything that has no doc comment',
    'Your code back with the comments written',
  ],
  [
    '/diff',
    'Review a change',
    'Leaked keys, debug code, conflict markers and missing tests in the lines you changed',
    'A review, a commit message and the pull request text',
  ],
  [
    '/repo',
    'Check a repository',
    'Exposed keys, missing licence, tests or README, and files that should not be there',
    'A README drafted from what is in the repo',
  ],
];

const SETUP = `git clone ${REPO_URL}.git
cd devpilot-ai
npm install
npm run dev`;

export function Landing() {
  useTitle('');
  const [text, setText] = useState(TRACES.JavaScript);
  const deferred = useDeferredValue(text);
  const trace = useMemo(() => (deferred.trim() ? parseTrace(deferred) : null), [deferred]);
  return (
    <main className="landing" id="main">
      <section className="hero">
        <h1>
          Paste the error. <br />
          See which line to open.
        </h1>
        <p className="hero-sub">
          DevPilot AI reads stack traces, code, diffs and repositories, and tells you what matters
          in them. This one is live, so try it with an error of your own.
        </p>
        <div className="demo">
          <div className="demo-in">
            <div className="bar">
              <label htmlFor="demo">Error output</label>
              <span className="bar-actions">
                {Object.entries(TRACES).map(([name, sample]) => (
                  <button
                    key={name}
                    type="button"
                    className="quiet"
                    aria-pressed={text === sample}
                    onClick={() => setText(sample)}
                  >
                    {name}
                  </button>
                ))}
              </span>
            </div>
            <textarea
              id="demo"
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              wrap="off"
              rows={12}
            />
          </div>
          <div className="demo-out">
            {trace ? (
              <TraceSummary trace={trace} />
            ) : (
              <p className="empty">Paste a stack trace to see its route.</p>
            )}
          </div>
        </div>
        <p className="muted">
          Nothing you paste here leaves this page. The check runs in your browser.
        </p>
      </section>

      <section>
        <h2>Five tools that work before you sign up</h2>
        <p>Each one gives you a real answer without AI. A free account adds AI on top.</p>
        <div className="tool-list">
          <div className="tool-row tool-row-head" aria-hidden="true">
            <span />
            <span>Straight away</span>
            <span>With AI</span>
          </div>
          {TOOLS.map(([path, name, now, withAi]) => (
            <div className="tool-row" key={path}>
              <Link to={path}>{name}</Link>
              <p>
                <span className="only-small">Straight away: </span>
                {now}.
              </p>
              <p>
                <span className="only-small">With AI: </span>
                {withAi}.
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="split">
        <div>
          <h2>Where your code goes</h2>
          <p>
            <strong>Checks stay in your browser.</strong> Stack traces, outlines, diff checks and
            repo checks never touch our server. Repo checks talk to GitHub directly.
          </p>
          <p>
            <strong>AI runs only when you press the button.</strong> The text then goes to the
            server and on to the AI provider. Known kinds of keys and passwords are removed first.
            That catches common formats, not every possible secret, so look before you send.
          </p>
          <p>
            <strong>History is yours.</strong> You choose whether an answer is saved, and you can
            delete one, all, or the whole account.
          </p>
        </div>
        <div>
          <h2>Run it yourself</h2>
          <p>
            DevPilot AI is open source under the MIT licence. It starts with no configuration, and
            works with Anthropic, OpenAI, or a model on your own machine through Ollama.
          </p>
          <div className="code-block">
            <div className="code-head">
              <span>Terminal</span>
              <CopyButton text={SETUP} />
            </div>
            <pre tabIndex={0}>{SETUP}</pre>
          </div>
          <p>
            <a href={REPO_URL}>View the source on GitHub</a>
          </p>
        </div>
      </section>
    </main>
  );
}
