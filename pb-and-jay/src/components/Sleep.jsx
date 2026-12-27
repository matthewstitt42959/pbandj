import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

/** One tap: a safe night, and everyone who is alive is back at full HP. */
export default function Sleep({ campaignId, disabled, onDone }) {
  const { authFetch } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await authFetch(`/api/campaigns/${campaignId}/sleep`, { method: 'POST' });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn btn--ghost" aria-label="Sleep for the night" disabled={busy || disabled} onClick={go}>{busy ? 'Sleeping…' : '🌙 Sleep'}</button>
      {error && <p className="fight-error" role="alert">{error}</p>}
    </>
  );
}
