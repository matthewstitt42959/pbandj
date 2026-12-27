import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

/** The party's gold, potions, gear and quest. `fresh` changes when something may have paid out. */
export function useStash(campaignId, fresh, onNews) {
  const { authFetch } = useAuth();
  const [stash, setStash] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const call = useRef(authFetch);
  useEffect(() => { call.current = authFetch; });

  const load = useCallback(async () => {
    if (!campaignId) return;
    try { setStash({ ...await call.current(`/api/campaigns/${campaignId}/stash`), campaignId }); } catch { /* the bar just stays away */ }
  }, [campaignId]);
  useEffect(() => { load(); }, [load, fresh]);

  const send = async (path, body = {}) => {
    if (busy) return null;
    setBusy(path);
    setError('');
    try {
      const next = await call.current(`/api/campaigns/${campaignId}/stash${path}`, { method: 'POST', body: JSON.stringify(body) });
      setStash({ ...next, campaignId });
      onNews();
      return next;
    } catch (err) {
      setError(err.message);
      await load();
      return null;
    } finally {
      setBusy('');
    }
  };
  return { stash: stash?.campaignId === campaignId ? stash : null, busy, error, send, clearError: () => setError('') };
}
