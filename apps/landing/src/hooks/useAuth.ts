import { useCallback, useEffect, useState } from 'react';

import { getAuth } from '../lib/auth/client';
import { workosRedirectUri } from '../lib/auth/workos';

export interface AuthUser {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profilePictureUrl: string | null;
}

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in' | 'error';

export function formatAuthDisplayName(user: AuthUser): string {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return fullName || user.email || 'Signed in';
}

export function useAuth() {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    getAuth()
      .then((auth) => {
        if (!active) return;
        const found = auth.getUser();
        if (found) {
          setUser({
            id: found.id,
            email: found.email ?? null,
            firstName: found.firstName ?? null,
            lastName: found.lastName ?? null,
            profilePictureUrl: found.profilePictureUrl ?? null,
          });
          setStatus('signed-in');
        } else {
          setUser(null);
          setStatus('signed-out');
        }
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setStatus('signed-out');
      });

    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const auth = await getAuth();
      await auth.signIn();
    } catch {
      setBusy(false);
      setErrorMessage('Could not start sign-in. Please try again.');
    }
  }, []);

  const signOut = useCallback(async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const auth = await getAuth();
      auth.signOut({
        returnTo: workosRedirectUri(window.location.origin, import.meta.env.BASE_URL),
      });
    } catch {
      setBusy(false);
      setErrorMessage('Could not sign out right now.');
    }
  }, []);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    try {
      const auth = await getAuth();
      return await auth.getAccessToken();
    } catch {
      return null;
    }
  }, []);

  return {
    status,
    user,
    busy,
    errorMessage,
    signIn,
    signOut,
    getAccessToken,
  };
}
