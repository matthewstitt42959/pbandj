import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { allowance, learnable, pickForMe, tally, toSaved, spellUse } from '../utils/spellPicks';
import './PartySetup.css';

const nameOf = s => (typeof s === 'string' ? s : s.name);
const TAG = { fight: '⚔ Works in fights', story: '💬 Story only' };

/** Choose what everyone in the party knows. Nothing is saved until Save. */
export default function PartySetup({ campaignId, onClose, onSaved }) {
  const { authFetch } = useAuth();
  const ref = useRef(null);
  const [party, setParty] = useState(null);
  const [book, setBook] = useState([]);
  const [picks, setPicks] = useState({}); // by character id, only the ones that changed
  const [whoId, setWhoId] = useState(null);
  const [reading, setReading] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    Promise.all([authFetch(`/api/campaigns/${campaignId}/characters`), authFetch('/api/spells')])
      .then(([characters, spells]) => { setBook(spells); setParty(characters); })
      .catch(() => setError('Your party could not be loaded. Close this and try again.'));
    return () => { document.body.style.overflow = overflow; };
  }, [campaignId]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosenBy = c => picks[c.id] ?? (Array.isArray(c.spells) ? c.spells : []);
  const openFor = c => {
    const may = allowance(c.class, c.level);
    const have = tally(chosenBy(c), book);
    return Math.max(0, may.cantrips - have.cantrips) + Math.max(0, may.spells - have.spells);
  };
  const who = party?.find(c => c.id === whoId) ?? party?.find(c => openFor(c) > 0) ?? party?.[0];
  const set = spells => { setWhoId(who.id); setPicks(p => ({ ...p, [who.id]: spells })); };
  const changed = Object.keys(picks).length > 0;

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      for (const [id, spells] of Object.entries(picks)) {
        await authFetch(`/api/characters/${id}`, { method: 'PATCH', body: JSON.stringify({ spells }) });
        setParty(all => all.map(c => (c.id === id ? { ...c, spells } : c)));
        setPicks(p => Object.fromEntries(Object.entries(p).filter(([key]) => key !== id)));
      }
      onSaved();
      ref.current.close();
    } catch (err) {
      setError(`Not saved: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };
  const leave = () => { if (!changed || window.confirm('Leave without saving your picks?')) ref.current.close(); };

  const chosen = who ? chosenBy(who) : [];
  const known = new Set(chosen.map(nameOf));
  const may = who && allowance(who.class, who.level);
  const have = tally(chosen, book);
  const shelves = who ? [
    ['Cantrips', 'as often as you like', have.cantrips, may.cantrips, s => s.level === 0],
    ['Spells', 'each use costs a spell slot', have.spells, may.spells, s => s.level > 0],
  ].filter(([, , , most]) => most > 0) : [];
  const offered = who ? learnable(who.class, who.level, book) : [];
  // Anything they know from elsewhere stays on the list, so it can be seen and dropped.
  const extra = chosen.filter(s => !offered.some(o => o.name === nameOf(s))).map(s => ({ level: 0, ...book.find(b => b.name === nameOf(s)), ...(typeof s === 'string' ? { name: s } : s) }));

  return (
    <dialog ref={ref} className="post-reader party-setup" aria-label="Pick spells" onClose={onClose} onCancel={e => { e.preventDefault(); leave(); }}>
      <div className="post-reader__page">
        <header className="post-reader__head"><strong>📖 Pick spells</strong></header>
        <div className="party-setup__who" role="group" aria-label="Who">
          {party?.map(c => { const n = openFor(c); return <button key={c.id} type="button" aria-pressed={c.id === who.id} onClick={() => { setWhoId(c.id); setReading(''); }}>{c.name.split(' ')[0]}{n > 0 && <b aria-label={`${n} to pick`}>{n}</b>}</button>; })}
        </div>
        <div className="post-reader__text" key={who?.id} tabIndex={0}>
          {!party && !error && <p>Gathering the party…</p>}
          {who && !shelves.length && <p>{who.name} is a {who.class.toLowerCase()} and has no spells to pick at level {who.level}. Weapons and armor are in the shop.</p>}
          {shelves.length > 0 && <button type="button" className="btn btn--ghost party-setup__auto" disabled={!openFor(who)} onClick={() => set(pickForMe(who, chosen, book))}>{openFor(who) ? `✨ Pick the last ${openFor(who)} for me` : `${who.name.split(' ')[0]} is ready`}</button>}
          {shelves.map(([title, how, n, most, fits]) => (
            <section key={title}>
              <h5>{title} <b>{n} of {most}</b> <small>{how}</small></h5>
              <ul>
                {[...extra, ...offered].filter(fits).map(s => (
                  <li key={s.name}>
                    <label><input type="checkbox" checked={known.has(s.name)} disabled={!known.has(s.name) && n >= most} onChange={() => set(known.has(s.name) ? chosen.filter(x => nameOf(x) !== s.name) : [...chosen, toSaved(s)])} /><span>{s.name}{s.level > 1 && <i> level {s.level}</i>}<small className={`is-${spellUse(s)}`}>{TAG[spellUse(s)]}</small></span></label>
                    <button type="button" aria-expanded={reading === s.name} aria-label={`What ${s.name} does`} onClick={() => setReading(r => (r === s.name ? '' : s.name))}>{reading === s.name ? '▲' : '▼'}</button>
                    {reading === s.name && <p>{s.description || 'No description for this one in the Spellbook.'}</p>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="party-setup__foot">
          {error && <p className="fight-error" role="alert">{error}</p>}
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={leave}>{changed ? 'Cancel' : 'Close'}</button>
          <button type="button" className="btn btn--primary" disabled={busy || !changed} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </dialog>
  );
}
