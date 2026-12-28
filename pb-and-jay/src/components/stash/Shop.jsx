import { useEffect, useRef, useState } from 'react';
import { WEAPONS, availableLoadout, signed } from '../../data/bossBattle';
import { POTIONS, RAISE_PRICE, UPGRADES, weaponPrice, weaponText } from '../../data/shop';
import { getModifier } from '../../utils/characterUtils';
import './Stash.css';

function Shelf({ name, text, note, price, gold, busy, onBuy }) {
  return (
    <li>
      <span><b>{name}</b>{note && <em> {note}</em>}<small>{text}</small></span>
      {price ? <button type="button" className="btn btn--primary" aria-label={`Buy ${name} for ${price} gold`} disabled={busy || gold < price} onClick={onBuy}>{price} 💰</button> : <span className="shop__owned">Owned</span>}
    </li>
  );
}

/** Spend the party's gold. The server does the selling. */
export default function Shop({ stash, busy, error, send, me, onClose }) {
  const ref = useRef(null);
  const [whoId, setWhoId] = useState(me ?? stash.party[0]?.id);
  const [said, setSaid] = useState('');
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; };
  }, []);

  const { gold, items, party, trader } = stash;
  const who = party.find(c => c.id === whoId) ?? party[0];
  const dead = party.filter(c => c.hp <= 0);
  const buy = async order => { setSaid(''); const done = await send('/buy', order); if (done) setSaid(done.said); };
  const shelf = { gold, busy: Boolean(busy) };
  const mod = w => { const [s, d] = [getModifier(who.abilityScores?.str ?? 10), getModifier(who.abilityScores?.dex ?? 10)]; return w.ability === 'finesse' ? Math.max(s, d) : w.ability === 'str' ? s : d; };
  const owned = new Set([...availableLoadout(who).weapons, ...who.gear.weapons]);
  // The ones this character would be best with come first.
  const weapons = Object.keys(WEAPONS).filter(id => weaponPrice(id) !== null && !owned.has(id)).sort((a, b) => mod(WEAPONS[b]) - mod(WEAPONS[a]) || weaponPrice(b) - weaponPrice(a));

  return (
    <dialog ref={ref} className="post-reader shop" aria-label={trader ? 'Shop' : 'Seam doctor'} onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="post-reader__page">
        <header className="post-reader__head"><strong>{trader ? `🛒 ${trader === 'Shop' ? 'The shop' : trader}` : '🩹 The seam doctor'}</strong><span className="quest-bar__gold">💰 <b>{gold}</b> gold</span></header>
        <div className="post-reader__text" tabIndex={0}>
          {dead.length > 0 && <>
            {trader && <h5>The seam doctor</h5>}
            <ul>{dead.map(c => <Shelf key={c.id} {...shelf} name={`Bring back ${c.name}`} text="Alive again, at half HP." price={RAISE_PRICE} onBuy={() => buy({ kind: 'raise', characterId: c.id })} />)}</ul>
          </>}
          {trader && <>
          <h5>For everyone</h5>
          <ul>{Object.entries(POTIONS).map(([id, p]) => <Shelf key={id} {...shelf} name={p.name} note={`you have ${items[id] ?? 0}`} text={`${p.text} Drink it in a fight, under Do.`} price={p.price} onBuy={() => buy({ kind: 'potion', id })} />)}</ul>
          <h5><label>For <select value={who.id} onChange={e => { setWhoId(e.target.value); setSaid(''); }}>{party.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></h5>
          <ul>
            {Object.entries(UPGRADES).map(([id, u]) => <Shelf key={id} {...shelf} name={u.name} note={who.gear[id] ? `now +${who.gear[id]}` : ''} text={u.text} price={u.prices[who.gear[id]]} onBuy={() => buy({ kind: id, characterId: who.id })} />)}
            {weapons.map(id => <Shelf key={id} {...shelf} name={WEAPONS[id].name} text={`${weaponText(id)} (${signed(mod(WEAPONS[id]))} for ${who.name.split(' ')[0]})`} price={weaponPrice(id)} onBuy={() => buy({ kind: 'weapon', id, characterId: who.id })} />)}
          </ul>
          </>}
          {!trader && !dead.length && <p>Everyone is breathing. Nothing to do here.</p>}
        </div>
        <div className="shop__foot">
          {error ? <p className="fight-error" role="alert">{error}</p> : said && <p role="status">{said}</p>}
          <button type="button" className="btn btn--ghost" onClick={() => ref.current.close()}>Leave</button>
        </div>
      </div>
    </dialog>
  );
}
