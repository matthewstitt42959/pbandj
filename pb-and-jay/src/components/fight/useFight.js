import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

/** The campaign's current (or latest) fight, kept fresh, plus a way to act in it. */
export function useFight(campaignId, onNews) {
  const { authFetch } = useAuth();
  const [data, setData] = useState({ fight: null, may: {} });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const call = useRef(authFetch);
  const news = useRef(onNews);
  const seen = useRef('');
  const sending = useRef(false);
  useEffect(() => { call.current = authFetch; news.current = onNews; });

  const show = useCallback(next => {
    const key = next.fight ? `${next.fight.id}:${next.fight.version}` : '';
    if (key !== seen.current) { seen.current = key; news.current?.(next.fight); }
    setData(next);
  }, []);

  useEffect(() => {
    if (!campaignId) return undefined;
    seen.current = '';
    let live = true;
    // A poll that started before a turn was sent would show the old state again, so drop it.
    const load = () => { if (!sending.current) call.current(`/api/campaigns/${campaignId}/fight`).then(next => { if (live && !sending.current) show(next); }).catch(() => {}); };
    load();
    const timer = setInterval(load, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [campaignId, show]);

  const send = async (path, body = {}) => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setError('');
    const url = `/api/campaigns/${campaignId}/fight`;
    try {
      show(await call.current(url + path, { method: 'POST', body: JSON.stringify(body) }));
      return true;
    } catch (err) {
      setError(err.message);
      await call.current(url).then(show).catch(() => {});
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return { ...data, busy, error, send };
}
