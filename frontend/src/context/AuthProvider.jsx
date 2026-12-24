import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, ensureCsrfCookie } from '../lib/api';
import { clearProtectedPhotoCache } from '../lib/photoCache';
import { AuthContext } from './authContext';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest('/api/user');
      setUser(data.user || null);
      return data.user || null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function hydrateSession() {
      try {
        const data = await apiRequest('/api/user');
        if (!active) return;
        setUser(data.user || null);
      } catch {
        if (!active) return;
        setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    hydrateSession();

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async ({ login: identifier, password, remember = false }) => {
    await ensureCsrfCookie();
    const data = await apiRequest('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        login: identifier,
        password,
        remember,
      }),
    });
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/logout', { method: 'POST' });
    } finally {
      clearProtectedPhotoCache();
      setUser(null);
    }
  }, []);

  const updateUser = useCallback((nextUser) => {
    setUser(nextUser || null);
  }, []);

  const hasRole = useCallback(
    (slug) => user?.role?.slug === slug,
    [user],
  );

  const hasPermission = useCallback(
    (permissionSlug) => Array.isArray(user?.permissions) && user.permissions.includes(permissionSlug),
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      logout,
      refreshUser,
      updateUser,
      hasRole,
      hasPermission,
    }),
    [user, loading, login, logout, refreshUser, updateUser, hasRole, hasPermission],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
