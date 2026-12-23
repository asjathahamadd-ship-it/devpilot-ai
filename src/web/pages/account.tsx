import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { MIN_PASSWORD, type Run, type RunSummary, type Session, type Tool } from '../../core/api';
import { api } from '../client';
import { messageOf, useTitle } from '../hooks';
import { Markdown } from '../parts/Markdown';
import { CopyButton, Notice } from '../parts/ui';
import { useSession } from '../session';

const TOOL_NAMES: Record<Tool, string> = {
  errors: 'Error',
  explain: 'Explanation',
  docs: 'Documentation',
  diff: 'Diff review',
  readme: 'README',
};

export function AuthPage({ mode }: { mode: 'signup' | 'login' }) {
  const signup = mode === 'signup';
  useTitle(signup ? 'Create an account' : 'Sign in');
  const { session, setSession } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/errors';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const next = await api<Session>('POST', signup ? '/signup' : '/login', {
        email: data.get('email'),
        password: data.get('password'),
      });
      setSession(next);
      navigate(from, { replace: true });
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  if (session?.user && !busy) return <Navigate to={from} replace />;
  return (
    <main className="narrow" id="main">
      <h1>{signup ? 'Create an account' : 'Sign in'}</h1>
      {signup && (
        <p>An account is needed only for AI answers and history. Every check works without one.</p>
      )}
      <form className="stack" onSubmit={submit} key={mode}>
        <label className="field">
          <span>Email</span>
          <input name="email" type="email" autoComplete="email" required maxLength={254} />
        </label>
        <label className="field">
          <span>Password{signup && ` (${MIN_PASSWORD} characters or more)`}</span>
          <input
            name="password"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            minLength={signup ? MIN_PASSWORD : undefined}
            maxLength={200}
            required
          />
        </label>
        {signup && (
          <Notice>
            There is no password reset by email yet, so keep the password somewhere safe.
          </Notice>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        <button className="button" disabled={busy}>
          {signup ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <p>
        {signup ? 'Already have an account? ' : 'New here? '}
        <Link to={signup ? '/login' : '/signup'} state={{ from }}>
          {signup ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
    </main>
  );
}

function useNeedsUser() {
  const { session, loading } = useSession();
  const { pathname } = useLocation();
  if (loading) return { gate: <main className="narrow" id="main" /> };
  if (!session?.user) return { gate: <Navigate to="/login" state={{ from: pathname }} replace /> };
  return { gate: null };
}

export function HistoryPage() {
  useTitle('History');
  const { gate } = useNeedsUser();
  return gate ?? <History />;
}

function History() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api<RunSummary[]>('GET', '/runs').then(setRuns, (e) => setError(messageOf(e)));
  }, []);
  useEffect(() => {
    if (!id) return;
    let current = true;
    api<Run>('GET', `/runs/${id}`).then(
      (r) => current && setRun(r),
      (e) => current && setError(messageOf(e)),
    );
    return () => {
      current = false;
    };
  }, [id]);

  const remove = async (target?: string) => {
    setError('');
    try {
      await api('DELETE', target ? `/runs/${target}` : '/runs');
      setRuns((list) => (target ? (list?.filter((r) => r.id !== target) ?? null) : []));
      setConfirming(false);
      navigate('/history');
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const open = id && run?.id === id ? run : null;

  return (
    <main className="tool" id="main">
      <header className="tool-head">
        <h1>History</h1>
        <p>Your last 100 saved AI answers. Only you can see them.</p>
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      {runs?.length === 0 && (
        <p className="empty">
          Nothing saved yet. <Link to="/errors">Find the cause of an error</Link> to get your first
          answer.
        </p>
      )}
      {!!runs?.length && (
        <div className="history">
          <nav aria-label="Saved answers">
            <ul>
              {runs.map((r) => (
                <li key={r.id}>
                  <Link to={`/history/${r.id}`} aria-current={r.id === id ? 'page' : undefined}>
                    <span className="history-title">{r.title}</span>
                    <span className="muted small">
                      {TOOL_NAMES[r.tool]},{' '}
                      {new Date(r.createdAt).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {confirming ? (
              <p>
                Delete all of it for good?{' '}
                <button type="button" className="quiet danger" onClick={() => void remove()}>
                  Delete all
                </button>{' '}
                <button type="button" className="quiet" onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </p>
            ) : (
              <button type="button" className="quiet danger" onClick={() => setConfirming(true)}>
                Delete all history
              </button>
            )}
          </nav>
          <div>
            {open ? (
              <article>
                <div className="run-row">
                  <CopyButton text={open.output} label="Copy answer" />
                  <button
                    type="button"
                    className="quiet danger"
                    onClick={() => void remove(open.id)}
                  >
                    Delete
                  </button>
                  <span className="muted small">Written by {open.model}</span>
                </div>
                <Markdown text={open.output} />
                <details>
                  <summary>What you sent</summary>
                  <pre className="sent">{open.input}</pre>
                </details>
              </article>
            ) : (
              !id && <p className="empty">Choose an answer to read it again.</p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export function AccountPage() {
  useTitle('Account');
  const { gate } = useNeedsUser();
  return gate ?? <Account />;
}

function Account() {
  const { session, setSession } = useSession();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const act = (fn: (data: FormData) => Promise<void>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError('');
    setMessage('');
    try {
      await fn(new FormData(form));
      form.reset();
    } catch (err) {
      setError(messageOf(err));
    }
  };
  const change = act(async (d) => {
    await api('POST', '/account/password', { current: d.get('current'), next: d.get('next') });
    setMessage('Password changed. Your other devices were signed out.');
  });
  const remove = act(async (d) =>
    setSession(await api<Session>('POST', '/account/delete', { password: d.get('password') })),
  );

  return (
    <main className="narrow" id="main">
      <h1>Account</h1>
      <p>Signed in as {session?.user?.email}</p>
      {message && (
        <p role="status" className="notice notice-info">
          {message}
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <form className="stack" onSubmit={change}>
        <h2>Change password</h2>
        <label className="field">
          <span>Current password</span>
          <input
            name="current"
            type="password"
            autoComplete="current-password"
            required
            maxLength={200}
          />
        </label>
        <label className="field">
          <span>New password ({MIN_PASSWORD} characters or more)</span>
          <input
            name="next"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            maxLength={200}
          />
        </label>
        <button className="button">Change password</button>
      </form>
      <form className="stack" onSubmit={remove}>
        <h2>Delete account</h2>
        <p>This deletes your account and all saved history straight away. It cannot be undone.</p>
        <label className="field">
          <span>Password, to confirm</span>
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={200}
          />
        </label>
        <button className="button button-danger">Delete my account</button>
      </form>
    </main>
  );
}
