import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { winChance } from '../../data/fight';
import { MONSTERS } from '../../data/monsters';
import { Foe } from './FightScene';

/** Honest odds in words, from playing the fight out 80 times. */
function verdict(p) {
  const word = p >= 0.97 ? 'Easy' : p >= 0.8 ? 'Fair' : p >= 0.5 ? 'Hard' : p >= 0.1 ? 'Deadly' : 'Hopeless';
  return { word, text: `You'd win about ${p >= 0.995 ? 'every time' : p < 0.01 ? 'never' : `${Math.max(1, Math.round(p * 100))} times in 100`}` };
}

export default function FightStart({ solo, campaignId, busy, error, send, onClose }) {
  const { authFetch } = useAuth();
  const [party, setParty] = useState(null);
  const [failed, setFailed] = useState(false);
  const [monster, setMonster] = useState('giantOctopus');
  const [chosen, setChosen] = useState(false);
  const [count, setCount] = useState(1);
  const [rested, setRested] = useState(!solo); // alone, HP carries over from fight to fight; sleeping is what heals
  const [odds, setOdds] = useState({});

  useEffect(() => {
    Promise.all([authFetch(`/api/campaigns/${campaignId}/characters`), authFetch('/api/spells'), authFetch(`/api/campaigns/${campaignId}/stash`).catch(() => null)])
      .then(([characters, spellbook, stash]) => setParty({ characters: characters.map(c => ({ ...c, gear: stash?.party.find(p => p.id === c.id)?.gear })), spellbook }), () => setFailed(true));
  }, [campaignId]); // eslint-disable-line react-hooks/exhaustive-deps

  // One monster at a time, so the page never freezes on a slow phone.
  const slot = (id, n) => `${id}:${n}:${rested}`;
  useEffect(() => {
    if (!party?.characters.length) return undefined;
    const todo = [[monster, count], ...Object.keys(MONSTERS).map(id => [id, 1])].filter(([id, n]) => odds[slot(id, n)] === undefined);
    if (!todo.length) {
      // Until the player picks for themselves, offer the closest fight, not a walkover.
      if (!chosen && count === 1) setMonster(Object.keys(MONSTERS).sort((a, b) => Math.abs(odds[slot(a, 1)] - 0.6) - Math.abs(odds[slot(b, 1)] - 0.6))[0]);
      return undefined;
    }
    const timer = setTimeout(() => {
      const [id, n] = todo[0];
      const p = winChance({ ...party, monster: id, count: n, rested }, 80);
      setOdds(o => ({ ...o, [slot(id, n)]: p }));
    }, 0);
    return () => clearTimeout(timer);
  }); // runs again after each answer until the list is done

  const def = MONSTERS[monster];
  const chance = odds[slot(monster, count)];
  const pick = id => { setChosen(true); setMonster(id); setCount(c => Math.min(c, MONSTERS[id].most)); };
  const go = async () => { if (await send('', { monster, count, rested })) onClose(); };

  return (
    <div className="fight-start">
      <div className="fight-start__head"><h4>Pick a fight</h4><button type="button" className="btn btn--ghost btn--xs" onClick={onClose}>Close</button></div>
      <p className="fight-start__party">{failed ? 'Your party could not be loaded. Check your connection and open this again.' : !party ? 'Gathering the party…' : party.characters.length ? <>Fighting: {party.characters.filter(c => rested || c.hp > 0).map(c => `${c.name} (${rested ? `level ${c.level}` : `${c.hp}/${c.maxHp} HP`})`).join(', ') || 'nobody is standing'}{solo && party.characters.some(c => c.hp < c.maxHp) && '. Sleep first if you want everyone fresh.'}</> : 'Nobody is in this campaign yet.'}</p>
      {[['On land', false], ['In the water', true]].map(([title, sea]) => <div key={title}>
      <h5>{title}</h5>
      <ul className="fight-start__list">
        {Object.entries(MONSTERS).filter(([, m]) => Boolean(m.sea) === sea).map(([id, m]) => {
          const p = odds[slot(id, 1)];
          return (
            <li key={id}>
              <button type="button" aria-pressed={id === monster} onClick={() => pick(id)}>
                <Foe def={m} />
                <span><b>{m.name}</b><small>AC {m.ac}, {m.hp} HP, challenge {m.cr}</small></span>
                {p !== undefined && <em className={`fight-odds fight-odds--${verdict(p).word.toLowerCase()}`}>{verdict(p).word}</em>}
              </button>
            </li>
          );
        })}
      </ul>
      </div>)}
      <p className="fight-start__look">{def.look}</p>
      <div className="fight-start__set">
        <span className="fight-count">How many?
          <button type="button" className="btn btn--ghost" aria-label="One fewer" disabled={count <= 1} onClick={() => setCount(count - 1)}>−</button>
          <b aria-live="polite">{count}</b>
          <button type="button" className="btn btn--ghost" aria-label="One more" disabled={count >= def.most} onClick={() => setCount(count + 1)}>+</button>
        </span>
        {!solo && <label className="fight-check"><input type="checkbox" checked={rested} onChange={e => setRested(e.target.checked)} /> <span>The party is rested (full HP)</span></label>}
      </div>
      <p className="fight-start__odds" aria-live="polite">{chance === undefined ? (party?.characters.length ? 'Working out your odds…' : '') : <><b>{verdict(chance).word}.</b> {verdict(chance).text}, if everyone fights sensibly.</>}</p>
      {error && <p className="fight-error" role="alert">{error}</p>}
      <button type="button" className="btn btn--primary" disabled={busy || !party?.characters.length} onClick={go}>{busy ? 'Rolling initiative…' : 'Roll initiative'}</button>
      <p className="fight-credit">Monster stats from the System Reference Document 5.1 by Wizards of the Coast LLC, used under <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">CC BY 4.0</a>.</p>
    </div>
  );
}
