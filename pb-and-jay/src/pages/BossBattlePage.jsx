import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import BossBattle from '../components/bossBattle/BossBattle';
import { useAuth } from '../context/AuthContext';

export default function BossBattlePage() {
  const { authFetch } = useAuth();
  const { state } = useLocation(); // { open: 'story' | 'forge' } from the home page banner
  const [characters, setCharacters] = useState(null);
  const [error, setError] = useState('');
  const store = useMemo(() => {
    const send = (path, method, body) => authFetch(`/api/bosses${path}`, { method, body: JSON.stringify(body) });
    return {
      list: () => authFetch('/api/bosses'),
      save: ({ id, ...draft }) => (id ? send(`/${id}`, 'PUT', draft) : send('', 'POST', draft)),
      remove: id => send(`/${id}`, 'DELETE'),
      rides: () => authFetch('/api/bosses/story'),
      saveRide: (characterId, ride) => send(`/story/${characterId}`, 'PUT', ride),
      report: (id, bossWon) => send(`/${id}/fights`, 'POST', { bossWon }),
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    // The live spell book, so wiki edits count. If it can't be had, the battle uses the built-in list.
    const book = authFetch('/api/spells').catch(() => []);
    Promise.all([authFetch('/api/characters'), book])
      .then(([all, spells]) => { if (live) setCharacters(all.filter(c => !c.isRetired).map(c => (spells?.length ? { ...c, spellbook: spells } : c))); })
      .catch(err => { if (live) setError(err.message); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p role="alert">Your characters could not be loaded: {error}</p>;
  if (!characters) return <p>Loading your characters…</p>;
  if (!characters.length) {
    return (
      <div className="homepage__card">
        <h2>You need a character first</h2>
        <p>The boss fights one of your own characters.</p>
        <Link to="/character/create" className="btn btn--primary">Build a character</Link>
      </div>
    );
  }
  return <BossBattle characters={characters} store={store} open={['story', 'forge'].includes(state?.open) ? state.open : undefined} />;
}
