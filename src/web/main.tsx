import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/commit-mono/latin-400.css';
import './styles.css';
import { Component, lazy, StrictMode, Suspense, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router';
import type { Session } from '../core/api';
import { api } from './client';
import { useTitle } from './hooks';
import { Landing } from './pages/Landing';
import { SessionProvider, useSession } from './session';
import { REPO_URL } from './site';

// Loaded when first opened, so that the start page stays light.
const tools = () => import('./tools/pages');
const account = () => import('./pages/account');
const ErrorsPage = lazy(() => tools().then((m) => ({ default: m.ErrorsPage })));
const ExplainPage = lazy(() => tools().then((m) => ({ default: m.ExplainPage })));
const DocsPage = lazy(() => tools().then((m) => ({ default: m.DocsPage })));
const DiffPage = lazy(() => tools().then((m) => ({ default: m.DiffPage })));
const RepoPage = lazy(() => tools().then((m) => ({ default: m.RepoPage })));
const AuthPage = lazy(() => account().then((m) => ({ default: m.AuthPage })));
const HistoryPage = lazy(() => account().then((m) => ({ default: m.HistoryPage })));
const AccountPage = lazy(() => account().then((m) => ({ default: m.AccountPage })));

const NAV = [
  ['/errors', 'Errors'],
  ['/explain', 'Explain'],
  ['/docs', 'Docs'],
  ['/diff', 'Diff'],
  ['/repo', 'Repo'],
];

function Header() {
  const { session, loading, setSession, refresh } = useSession();
  const signOut = () => api<Session>('POST', '/logout').then(setSession, refresh);
  return (
    <header className="top">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Link className="brand" to="/">
        <img src="/favicon.svg" alt="" width="26" height="26" /> DevPilot AI
      </Link>
      <nav className="tabs" aria-label="Tools">
        {NAV.map(([to, name]) => (
          <NavLink key={to} to={to}>
            {name}
          </NavLink>
        ))}
      </nav>
      <nav className="who" aria-label="Account">
        {loading ? null : session?.user ? (
          <>
            <NavLink to="/history">History</NavLink>
            <NavLink to="/account">Account</NavLink>
            <button type="button" className="link" onClick={() => void signOut()}>
              Sign out
            </button>
          </>
        ) : (
          session && <NavLink to="/login">Sign in</NavLink>
        )}
      </nav>
    </header>
  );
}

class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="narrow" id="main">
        <h1>This page stopped working</h1>
        <p>
          Reload to start again. If it keeps happening,{' '}
          <a href={`${REPO_URL}/issues`}>report it on GitHub</a> with what you pasted, after
          removing anything private.
        </p>
        <button type="button" className="button" onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}

function NotFound() {
  useTitle('Page not found');
  return (
    <main className="narrow" id="main">
      <h1>Page not found</h1>
      <p>
        Check the address, or <Link to="/">go to the start page</Link>.
      </p>
    </main>
  );
}

function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a cleanup function.
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <Header />
      <Crash key={pathname.split('/')[1]}>
        <Suspense fallback={<main className="narrow" id="main" aria-busy="true" />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/errors" element={<ErrorsPage />} />
            <Route path="/explain" element={<ExplainPage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="/diff" element={<DiffPage />} />
            <Route path="/repo" element={<RepoPage />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/signup" element={<AuthPage mode="signup" />} />
            <Route path="/history/:id?" element={<HistoryPage />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </Crash>
      <footer className="foot">
        <span>DevPilot AI is open source under the MIT licence.</span>
        <a href={REPO_URL}>Source code</a>
        <a href={`${REPO_URL}/issues`}>Report a problem</a>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <App />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
