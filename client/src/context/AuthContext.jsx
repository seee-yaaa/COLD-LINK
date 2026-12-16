import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  coldlinkApi,
  getStoredToken,
  getStoredUser,
  setStoredSession,
  setUnauthorizedHandler
} from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getStoredToken());
  const [initializing, setInitializing] = useState(() => Boolean(getStoredToken()));

  const clearSession = useCallback(() => {
    setStoredSession(null, null);
    setUser(null);
    setToken('');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    const storedToken = getStoredToken();
    if (!storedToken) {
      setInitializing(false);
      return;
    }

    coldlinkApi
      .me()
      .then((res) => {
        if (!active) return;
        if (res?.user) {
          setStoredSession(res.user, storedToken);
          setUser(res.user);
          setToken(storedToken);
        } else {
          clearSession();
        }
      })
      .catch(() => {
        if (active) clearSession();
      })
      .finally(() => {
        if (active) setInitializing(false);
      });

    return () => {
      active = false;
    };
  }, [clearSession]);

  const login = useCallback(async (credentials) => {
    const res = await coldlinkApi.login(credentials);
    setStoredSession(res.user, res.token);
    setUser(res.user);
    setToken(res.token);
    return res.user;
  }, []);

  const register = useCallback(async (payload) => {
    const res = await coldlinkApi.register(payload);
    setStoredSession(res.user, res.token);
    setUser(res.user);
    setToken(res.token);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await coldlinkApi.logout();
      }
    } catch {
      // Clear local session even if token already expired or server unreachable
    } finally {
      clearSession();
    }
  }, [clearSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        initializing,
        isAuthenticated: Boolean(user && token),
        login,
        register,
        logout,
        clearSession
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
