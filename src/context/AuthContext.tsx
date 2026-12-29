import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { apiRequest } from '../lib/api';
import type { AdminUser } from '../types/store';

interface AuthContextValue {
  token: string | null;
  admin: AdminUser | null;
  setSession: (token: string, admin: AdminUser) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Session token is kept strictly in React memory (never persisted to localStorage/sessionStorage)
export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [admin, setAdmin] = useState<AdminUser | null>(null);

  const setSession = useCallback((nextToken: string, nextAdmin: AdminUser) => {
    setToken(nextToken);
    setAdmin(nextAdmin);
  }, []);

  const logout = useCallback(async () => {
    if (token) {
      try {
        await apiRequest('/api/admin/auth/logout', { method: 'POST', token });
      } catch {
        // Clear local state regardless
      }
    }
    setToken(null);
    setAdmin(null);
  }, [token]);

  return (
    <AuthContext.Provider value={{ token, admin, setSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAdminAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used within AuthProvider');
  return ctx;
}
