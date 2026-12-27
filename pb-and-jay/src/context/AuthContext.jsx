import React, { createContext, useContext, useEffect, useState } from 'react';
import { GAMES_HUB_URL } from '../lib/support';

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
  // Set when Broken Archive vouches for this visitor: { name, email, hasAccount } if they still
  // need to pick a name or connect an old account, {} once they're linked. Null everywhere else.
  const [archive, setArchive] = useState(null);
  const [checked, setChecked] = useState(false); // whether we've asked Broken Archive yet

  useEffect(() => {
    const askArchive = apiFetch('/api/auth/archive', { method: 'POST', signal: AbortSignal.timeout(5000) })
      .then(({ archive: known, token, ...rest }) => {
        if (!known) return;
        if (token) setToken(token); // linked: always this account, whoever used this browser last
        setArchive(token ? {} : rest);
      })
      .catch(() => {}); // no answer: PB & Jay's own sign-in still works
    askArchive.then(() => {
      setChecked(true);
      if (!getToken()) return undefined;
      return apiFetch('/api/users/me').then(setUser, clearToken);
    }).finally(() => setLoading(false));
  }, []);

  const enterFromArchive = async (path, body) => {
    const { token } = await apiFetch(`/api/auth/archive/${path}`, { method: 'POST', body: JSON.stringify(body) });
    if (!token) throw new Error('Your Broken Archive sign-in has ended. Reload the page and sign in again.');
    setToken(token);
    return apiFetch('/api/users/me');
  };
  const startWithArchive = displayName => enterFromArchive('start', { displayName });
  const connectArchive = (email, password) => enterFromArchive('connect', { email, password });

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

  const signOut = () => {
    clearToken();
    setUser(null);
    // One sign-in means one sign-out: the gateway ends the Broken Archive session too.
    // Without that, the next page load would sign them straight back in.
    if (archive) fetch('/__archive/signout', { method: 'POST' }).catch(() => {}).finally(() => window.location.assign(GAMES_HUB_URL));
  };

  // For components that need to make authenticated API calls directly
  const authFetch = (path, options = {}) => apiFetch(path, options);

  const updateProfile = async (changes) => {
    const updated = await apiFetch('/api/users/me', { method: 'PATCH', body: JSON.stringify(changes) });
    setUser(prev => ({ ...prev, ...updated }));
    return updated;
  };

  return (
    <AuthContext.Provider value={{ user, loading, archive, startWithArchive, connectArchive, signIn, register, signOut, authFetch, updateProfile }}>
      {checked && children /* the game reads the saved token as it starts, so settle who this is first */}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
