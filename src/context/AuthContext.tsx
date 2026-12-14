import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AuthContext } from './useAuth';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';

export interface AuthContextValue {
  user: User | null;
  loading: boolean;
  /**
   * Goes up on every sign-in event for the same account (token refresh about once an hour,
   * the session restored when a tab comes back, account details updated). RoleContext reads
   * the role again on each, so a promotion or demotion reaches an open tab without a reload.
   */
  sessionVersion: number;
  signOut: () => Promise<void>;
}

/**
 * The signed-in account. Sign-in is email and password for every role (db/037): there is
 * no authenticator step, and what someone may do comes from their role (RoleContext).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionVersion, setSessionVersion] = useState(0);

  // The signed-in account's id, to tell a background event for the same person (token
  // refresh, tab focus) from a different person signing in.
  const userIdRef = useRef<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      userIdRef.current = session?.user?.id ?? null;
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Supabase sends TOKEN_REFRESHED about once an hour, and SIGNED_IN again when a tab
      // comes back and the session is restored. For the same account these keep the same
      // user object, so AuthGuard doesn't swap the app for the spinner and reload every
      // table (proved 2026-11-12: a new object → spinner → 25 table fetches → pages
      // remounted). Only a different account, or signing out, replaces it.
      const next = session?.user ?? null;
      const sameAccount = !!next && next.id === userIdRef.current;
      userIdRef.current = next?.id ?? null;
      setUser((prev) => (sameAccount && prev && event !== 'USER_UPDATED' ? prev : next));
      // getSession() above already handles the first session.
      if (event === 'INITIAL_SESSION') return;
      if (sameAccount) setSessionVersion((v) => v + 1);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, sessionVersion, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
