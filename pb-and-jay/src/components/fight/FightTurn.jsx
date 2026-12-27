import { useState } from 'react';
import { WEAPONS } from '../../data/bossBattle';
import { current, options } from '../../data/fight';

const key = a => `${a.type}:${a.id ?? ''}`;

function ago(when) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(when).getTime()) / 60000));
  return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 48 * 60 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
}

/** What to do on your turn. Everything on the list is allowed; the server rolls the dice. */
export function YourTurn({ fight, busy, error, send, target, onAim }) {
  const { state } = fight;
  const h = current(state);
  const { actions, bonus } = options(state);
  const [choice, setChoice] = useState('');
  const [friend, setFriend] = useState('');
  const [useBonus, setUseBonus] = useState(false);
  const [bonusFor, setBonusFor] = useState('');
  const [words, setWords] = useState('');
  const [talking, setTalking] = useState(false);

  const action = actions.find(a => key(a) === choice) ?? actions[0];
  const group = type => actions.filter(a => a.type === type);
  const name = id => { const u = state.units[id]; const n = u.kind === 'monster' && u.name.match(/^(.*) (\d+)$/); if (n) return `#${n[2]} (${u.hp}/${u.maxHp} HP)`; return `${u.id === h.id ? 'Yourself' : u.name} (${u.hp}/${u.maxHp})`; };
  const spell = action.type === 'spell' ? h.spells.find(s => s.name === action.id) : null;
  const about = {
    attack: () => { const w = WEAPONS[action.id]; return `${w.dice} ${w.type}${h.attacks > 1 ? `, ${h.attacks} attacks` : ''}`; },
    spell: () => (spell.summon ? 'Calls a spirit that attacks every turn.' : `${spell.dice} ${spell.type}${spell.rays > 1 ? `, ${spell.rays} times` : ''}${spell.area ? ', hits every monster' : ''}${spell.level ? `, uses a level ${spell.level} slot` : ''}`),
    defend: () => 'Attacks against you have disadvantage until your next turn.',
    escape: () => 'Fight the grip. You can attack instead, but with disadvantage.',
    help: () => 'Stop a friend from dying, or tear them out of its grip.',
  }[action.type]();
  const aimed = action.type === 'help' ? (action.targets.includes(friend) ? friend : action.targets[0]) : action.targets.includes(target) ? target : action.targets[0];
  const slots = h.slots.map((n, i) => n > 0 && `${n} of level ${i + 1}`).filter(Boolean).join(', ');
  const bonusTarget = bonus?.targets.includes(bonusFor) ? bonusFor : bonus?.targets[0];

  const go = async e => {
    e.preventDefault();
    const sent = await send('/turn', { version: fight.version, action: { type: action.type, id: action.id, target: aimed }, ...(bonus && useBonus && { bonus: { target: bonusTarget } }), words });
    if (sent) { setWords(''); setTalking(false); setUseBonus(false); }
  };

  return (
    <form className="fight-turn" onSubmit={go}>
      <p className="fight-turn__who"><strong>{h.name}, it's your turn.</strong></p>
      <div className="fight-turn__row">
        <label>Do
          <select value={key(action)} onChange={e => setChoice(e.target.value)}>
            <optgroup label="Attack">{group('attack').map(a => <option key={key(a)} value={key(a)}>{a.name}</option>)}</optgroup>
            {group('spell').length > 0 && <optgroup label="Spells">{group('spell').map(a => <option key={key(a)} value={key(a)}>{a.name}</option>)}</optgroup>}
            <optgroup label="Other">{actions.filter(a => !['attack', 'spell'].includes(a.type)).map(a => <option key={key(a)} value={key(a)}>{a.name}</option>)}</optgroup>
          </select>
        </label>
        {action.targets.length > 1 && (
          <label>To
            <select value={aimed} onChange={e => (action.type === 'help' ? setFriend(e.target.value) : onAim(e.target.value))}>
              {action.targets.map(id => <option key={id} value={id}>{name(id)}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="fight-turn__about">{about}{spell?.level > 0 && slots && ` (left: ${slots})`}</p>
      {bonus && (
        <div className="fight-turn__row fight-turn__bonus">
          <label className="fight-check"><input type="checkbox" checked={useBonus} onChange={e => setUseBonus(e.target.checked)} /> <span><b>{bonus.name}</b> <span className={useBonus ? undefined : 'fight-check__more'}>{bonus.text}</span></span></label>
          {useBonus && bonus.targets.length > 1 && <select aria-label={`Who gets ${bonus.name}`} value={bonusTarget} onChange={e => setBonusFor(e.target.value)}>{bonus.targets.map(id => <option key={id} value={id}>{name(id)}</option>)}</select>}
        </div>
      )}
      {talking && <textarea autoFocus rows={2} maxLength={1500} value={words} onChange={e => setWords(e.target.value)} aria-label="What you say or do, in character" placeholder="Say or do it in character" />}
      {error && <p className="fight-error" role="alert">{error}</p>}
      <div className="fight-turn__go">
        <button type="button" className="btn btn--ghost" aria-expanded={talking} onClick={() => { if (talking) setWords(''); setTalking(t => !t); }}>{talking ? 'Never mind' : '💬 Say it'}</button>
        <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Rolling…' : 'Take your turn'}</button>
      </div>
    </form>
  );
}

export function Waiting({ fight, may, busy, error, send }) {
  const h = current(fight.state);
  return (
    <div className="fight-turn">
      <p className="fight-turn__who"><strong>Waiting for {h.name}.</strong> Their turn came up {ago(fight.turnAt)}.</p>
      {may.cover && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => send('/cover', { version: fight.version })}>{busy ? 'Rolling…' : `Play ${h.name}'s turn for them`}</button>}
      {error && <p className="fight-error" role="alert">{error}</p>}
    </div>
  );
}
