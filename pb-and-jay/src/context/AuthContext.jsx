import React, { createContext, useContext, useEffect, useState } from 'react';

const TOKEN_KEY = 'pb-and-jay-token';
const AuthContext = createContext(null);

export function getToken() { return localStorage.getItem(TOKEN_KEY); }
function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }
function clearToken() { localStorage.removeItem(TOKEN_KEY); }

async function apiFetch(path, options = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error('No connection — check your internet and try again.');
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error('Server error — please try again in a moment.');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);   // { id, email, username, displayName, role, characters }
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) { setLoading(false); return; }
    apiFetch('/api/users/me')
      .then(profile => setUser(profile))
      .catch(() => clearToken())
      .finally(() => setLoading(false));
  }, []);

  const signIn = async (email, password) => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(data.token);
    // Fetch full profile (includes characters)
    const profile = await apiFetch('/api/users/me');
    setUser(profile);
    return profile;
  };

  const register = async ({ email, password, username, displayName }) => {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, username, displayName }),
    });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  // Re-issue the session token from current server state (e.g. after verifying email).
  const refreshSession = async () => {
    const data = await apiFetch('/api/auth/refresh', { method: 'POST' });
    setToken(data.token);
    const profile = await apiFetch('/api/users/me');
    setUser(profile);
    return profile;
  };

  const signOut = () => {
    clearToken();
    setUser(null);
  };

  // For components that need to make authenticated API calls directly
  const authFetch = (path, options = {}) => apiFetch(path, options);

  const updateProfile = async (changes) => {
    const updated = await apiFetch('/api/users/me', { method: 'PATCH', body: JSON.stringify(changes) });
    setUser(prev => ({ ...prev, ...updated }));
    return updated;
  };

  return (
    <AuthContext.Provider value={{ user, loading, signIn, register, signOut, authFetch, updateProfile, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
