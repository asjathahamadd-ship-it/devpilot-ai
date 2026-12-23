import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '../core/api';
import { api } from './client';

interface SessionState {
  /** Null while loading, or when the server cannot be reached. */
  session: Session | null;
  loading: boolean;
  setSession: (s: Session) => void;
  setRemaining: (n: number) => void;
  refresh: () => Promise<void>;
}
const Context = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  // The checks still work without a server, so a failure only turns AI and history off.
  const refresh = useCallback(
    () =>
      api<Session>('GET', '/session')
        .then(setSession, () => setSession(null))
        .finally(() => setLoading(false)),
    [],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const setRemaining = useCallback(
    (remaining: number) => setSession((s) => s && { ...s, ai: { ...s.ai, remaining } }),
    [],
  );
  return (
    <Context.Provider value={{ session, loading, setSession, setRemaining, refresh }}>
      {children}
    </Context.Provider>
  );
}

export function useSession(): SessionState {
  const value = useContext(Context);
  if (!value) throw new Error('useSession needs a SessionProvider');
  return value;
}
