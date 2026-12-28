import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

/** Levels up everyone in this campaign. */
export default function LevelUp({ campaignId, onDone }) {
  const { authFetch } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [party, setParty] = useState(null);

  const go = async () => {
    if (!window.confirm('Level up everyone in this campaign? This cannot be undone.')) return;
    setBusy(true);
    setError('');
    try {
      const done = await authFetch(`/api/campaigns/${campaignId}/levelup`, { method: 'POST' });
      setParty(done.party);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="level-up">
      <button type="button" className="btn btn--ghost" disabled={busy} onClick={go}>{busy ? 'Leveling up…' : '⬆ Level up the party'}</button>
      {error && <p className="level-up__error" role="alert">{error}</p>}
      {party && (
        <div role="status">
          <ul>{party.map(p => <li key={p.id}><b>{p.name}</b> level {p.level}, {p.maxHp} max HP</li>)}</ul>
        </div>
      )}
    </div>
  );
}
