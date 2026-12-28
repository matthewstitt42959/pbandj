import { useEffect, useRef, useState } from 'react';
import { ART, Hero } from '../bossBattle/art';
import { current, heroesOf, monstersOf, notesOn } from '../../data/fight';
import { MONSTERS, PLACES } from '../../data/monsters';

/** Animals have their own picture; people and giants are built from the Boss Battle parts. */
export function Foe({ def }) {
  if (!def.body) return <span className="foe"><img src={ART[`${def.sea ? 'sea' : 'land'}-${def.art}`]} alt="" /></span>;
  const [body, colour, head] = def.body;
  return <span className="foe foe--body"><img src={ART[`body-${body}-${colour}-low`]} alt="" /><img src={ART[`head-${head}`]} alt="" /></span>;
}

function status(u, over) {
  if (u.dead) return 'dead';
  if (over && u.kind === 'hero' && u.hp <= 0) return 'out cold, alive';
  if (u.hp <= 0) return u.kind === 'monster' ? 'dead' : u.stable ? 'down, stable' : `dying ${'✓'.repeat(u.saved)}${'✗'.repeat(u.failed)}`;
  return [u.heldBy && 'held', u.inked > 0 && 'in ink', u.dodging && 'defending', u.raging && 'raging', u.hidden && 'hidden', u.temp > 0 && `+${u.temp} ward`, ...notesOn(u)].filter(Boolean).join(', ');
}

const barColour = share => (share > 0.5 ? '#6fcf7c' : share > 0.25 ? '#f0b73e' : '#e2513a');

function Card({ unit, turn, over }) {
  const note = status(unit, over);
  const share = unit.hp / unit.maxHp;
  return (
    <li className={`fight-card${turn ? ' fight-card--turn' : ''}${unit.hp <= 0 ? ' fight-card--out' : ''}`}>
      <span className="fight-card__name">{turn && <span className="fight-card__turn" aria-label="Taking a turn">▶ </span>}{unit.name.replace(/ \d+$/, '')}</span>
      <span className="fight-card__hp">{/ \d+$/.test(unit.name) && <b>#{unit.name.match(/\d+$/)[0]} </b>}{unit.hp}/{unit.maxHp}</span>
      <span className="fight-card__bar"><span style={{ width: `${share * 100}%`, background: barColour(share) }} /></span>
      {note && <span className="fight-card__note">{note}</span>}
    </li>
  );
}

/** The picture and everyone's HP. Tapping a monster aims at it. */
export default function FightScene({ fight, target, onAim, onStop }) {
  const { state, version, id } = fight;
  const heroes = heroesOf(state);
  const foes = monstersOf(state);
  const now = current(state);

  // Show what the last turn did to everyone's HP as a number that floats up.
  const last = useRef(null);
  const [pops, setPops] = useState([]);
  useEffect(() => {
    const hp = Object.fromEntries(Object.values(state.units).map(u => [u.id, u.hp]));
    const before = last.current?.id === id ? last.current.hp : null;
    last.current = { id, hp };
    if (!before) return undefined;
    setPops(Object.keys(hp).filter(k => hp[k] !== before[k]).map(k => ({ id: k, by: hp[k] - before[k] })));
    const timer = setTimeout(() => setPops([]), 1600);
    return () => clearTimeout(timer);
  }, [id, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const pop = unit => { const p = pops.find(x => x.id === unit.id); return p && <span className={`fight-pop${p.by > 0 ? ' fight-pop--heal' : ''}`}>{p.by > 0 ? `+${p.by}` : p.by}</span>; };
  const hit = unit => (pops.some(p => p.id === unit.id && p.by < 0) ? ' fight-hit' : '');

  // A new fight should be on the screen, wherever the page was scrolled to.
  const top = useRef(null);
  useEffect(() => { if (version === 1) top.current?.scrollIntoView?.({ block: 'start' }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const wet = MONSTERS[state.monster].sea;
  const big = ['5', '7', '8', '9', '10'].includes(MONSTERS[state.monster].cr) || state.monster === 'ogre' ? 1.15 : wet ? 1 : 0.85;
  const size = (foes.length > 4 ? 0.55 : foes.length > 2 ? 0.65 : foes.length > 1 ? 0.8 : 1.15) * (wet ? 1 : big);
  return (
    <div className="fight" ref={top}>
      <div className={`fight-scene${wet ? ' fight-scene--wet' : ''}`} style={{ backgroundImage: `url("${ART[PLACES[state.place]] ?? ART.city}")` }}>
        {foes.map((m, i) => {
          const row = foes.length > 4 ? i % 2 : 0;
          const col = foes.length > 4 ? Math.floor(i / 2) : i;
          const cols = foes.length > 4 ? Math.ceil(foes.length / 2) : foes.length;
          const left = foes.length === 1 ? 5 : (col / cols) * 48 + row * 4;
          const place = { '--size': size, left: `${left}%`, bottom: `${(wet ? 8 : 3) + (foes.length === 1 ? (wet ? 4 : 0) : row ? 0 : foes.length > 4 ? (wet ? 26 : 16) : (i % 2) * (wet ? 14 : 8))}%`, zIndex: row + 1 };
          return (
            <button key={m.id} type="button" className={`fight-foe${m.hp <= 0 ? ' fight-foe--gone' : ''}${target === m.id && foes.length > 1 ? ' fight-foe--aim' : ''}${m.inked > 0 ? ' fight-foe--ink' : ''}${hit(m)}`} style={place} disabled={m.hp <= 0 || !onAim} onClick={() => onAim?.(m.id)} aria-label={`${m.name}, ${m.hp} of ${m.maxHp} HP`}>
              <Foe def={MONSTERS[m.def]} />
              {m.hp > 0 && <span className="fight-tag" style={{ '--share': `${(m.hp / m.maxHp) * 100}%`, '--bar': barColour(m.hp / m.maxHp) }}>{foes.length > 1 && <b>#{i + 1}</b>} {m.hp}{notesOn(m).length > 0 && <i>{notesOn(m)[0]}</i>}</span>}
              {pop(m)}
            </button>
          );
        })}
        {heroes.map((h, i) => {
          const gap = Math.min(16, 44 / heroes.length);
          return (
            <div key={h.id} className={`fight-hero${h.heldBy ? ' fight-hero--held' : ''}${h.dead ? ' fight-hero--dead' : ''}${hit(h)}`} style={{ right: `${-1 + i * gap}%`, bottom: `${(i % 2 ? 26 : 19) - (wet ? 0 : 14)}%`, zIndex: i % 2 ? 3 : 4 }}>
              <Hero cls={h.cls} weapon={h.weapons[0]} pose={h.hp > 0 ? 'stand' : 'down'} name={h.name} />
              {pop(h)}
            </div>
          );
        })}
        <span className="fight-round">Round {state.round}</span>
        {onStop && <button type="button" className="fight-stop" onClick={onStop}>Call it off</button>}
      </div>
      <div className="fight-cards">
        <ul aria-label="Monsters">{foes.map(m => <Card key={m.id} unit={m} />)}</ul>
        <ul aria-label="Party">{heroes.map(h => <Card key={h.id} unit={h} turn={now?.id === h.id} over={state.status !== 'active'} />)}</ul>
      </div>
    </div>
  );
}
