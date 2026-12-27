import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getCasterInfo } from '../data/casterProgression';

/** What this class learns by gaining the level: "1 spell and 1 cantrip", or ''. */
function learns(cls, from, to) {
  const [a, b] = [getCasterInfo(cls, from), getCasterInfo(cls, to)];
  if (!b) return '';
  return [['spell', b.known - (a?.known ?? 0)], ['cantrip', b.cantrips - (a?.cantrips ?? 0)]].filter(([, n]) => n > 0).map(([word, n]) => `${n} more ${word}${n > 1 ? 's' : ''}`).join(' and ');
}

/** Levels up everyone in this campaign. */
export default function LevelUp({ campaignId, me, onDone }) {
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

  const mine = party?.find(p => p.id === me?.dbId);
  const news = mine && learns(me.class, mine.from, mine.level);
  return (
    <div className="level-up">
      <button type="button" className="btn btn--ghost" disabled={busy} onClick={go}>{busy ? 'Leveling up…' : '⬆ Level up the party'}</button>
      {error && <p className="level-up__error" role="alert">{error}</p>}
      {party && (
        <div role="status">
          <ul>{party.map(p => <li key={p.id}><b>{p.name}</b> level {p.level}, {p.maxHp} max HP</li>)}</ul>
          {news && <p>{mine.name} can learn {news}. <Link to={`/character/${mine.id}`} state={{ from: '/game', fromLabel: 'Game Board' }}>Pick on the Character Sheet</Link></p>}
        </div>
      )}
    </div>
  );
}
