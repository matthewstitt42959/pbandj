import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LOADOUT, POWERS, WEAPONS,
  act, availableLoadout, createBattle, currentTell, itemInfo, legalActions,
} from '../../data/bossBattle';
import { tuneBossHp } from '../../data/bossTuning';
import { forgeBoss } from '../../data/bossForge';
import { NEW_RIDE, STOPS, STORY, afterFight } from '../../data/bossStory';
import { ART, Barrage, Boss, Hero, Impact, preloadArt } from './art';
import BossList from './BossList';
import BossForge from './BossForge';
import BossStory from './BossStory';
import './BossBattle.css';

const EMPTY_RECORD = { attempts: 0, wins: 0, closest: 100, notes: [], loadout: null };
const recordKey = (character, boss) => `pbj-boss:${boss.id}:${character.id}`;
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

function loadRecord(character, boss) {
  try { return { ...EMPTY_RECORD, ...JSON.parse(localStorage.getItem(recordKey(character, boss))) }; } catch { return { ...EMPTY_RECORD }; }
}
function saveRecord(character, boss, record) {
  try { localStorage.setItem(recordKey(character, boss), JSON.stringify(record)); } catch { /* private mode: play on without records */ }
}

/**
 * The whole mode: choose or build a boss, choose a hero, equip, fight, lose, repeat.
 * `store` saves player-made bosses { list, save, remove, report } and story rides { rides, saveRide }, all async.
 * `open` starts on a screen other than the list.
 */
export default function BossBattle({ characters, store, open = 'bosses' }) {
  const [screen, setScreen] = useState({ name: open }); // bosses | story | forge | fight
  const [characterId, setCharacterId] = useState(characters.length === 1 ? characters[0].id : null);
  const [bosses, setBosses] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [rides, setRides] = useState(null); // story progress by character id
  const [rideError, setRideError] = useState('');
  const character = characters.find(c => c.id === characterId);
  const ride = rides?.[characterId] ?? NEW_RIDE;

  useEffect(() => {
    let live = true;
    store.list().then(all => { if (live) setBosses(all); }, err => { if (live) { setBosses([]); setLoadError(err.message); } });
    // Anything played before this arrives is kept.
    store.rides().then(all => { if (live) setRides(prev => ({ ...all, ...prev })); }, err => {
      if (live) { setRides(prev => prev ?? {}); setRideError(`Your ride could not be loaded: ${err.message}`); }
    });
    return () => { live = false; };
  }, [store]);

  const keepRide = (next) => {
    setRides(prev => ({ ...prev, [characterId]: next }));
    store.saveRide(characterId, next).then(() => setRideError(''), err => setRideError(`Your last fight is not saved yet: ${err.message} It will be saved with the next one.`));
  };

  const saved = (boss) => {
    setBosses(prev => [boss, ...(prev ?? []).filter(b => b.id !== boss.id)]);
    setScreen({ name: 'bosses' });
  };
  const remove = async (boss) => {
    await store.remove(boss.id);
    setBosses(prev => prev.filter(b => b.id !== boss.id));
  };
  const board = () => setScreen({ name: 'story' });
  // Changing a boss's guard or style changes its secrets, so what you had learned starts over.
  const fight = boss => setScreen({ name: 'fight', saved: boss, boss: forgeBoss(boss.recipe, `${boss.id}-${boss.recipe.guard}-${boss.recipe.style}`) });

  if (screen.name === 'bosses') {
    return (
      <BossList
        bosses={bosses} error={loadError} onFight={fight} onStory={board} onDelete={remove}
        onMake={() => setScreen({ name: 'forge' })} onEdit={boss => setScreen({ name: 'forge', saved: boss, recipe: boss.recipe, isShared: boss.isShared })}
      />
    );
  }
  if (screen.name === 'forge') {
    return (
      <BossForge
        saved={screen.saved} initial={screen.recipe} initialShared={screen.isShared} onSave={async draft => saved(await store.save(draft))} onCancel={() => setScreen({ name: 'bosses' })}
        onTest={draft => setScreen({ name: 'fight', boss: forgeBoss(draft.recipe), back: { name: 'forge', saved: screen.saved, ...draft } })}
      />
    );
  }

  const leave = () => setScreen(screen.back ?? { name: 'bosses' });
  const leaveLabel = screen.back?.name === 'forge' ? 'Back to building' : screen.back ? 'Back to the train' : 'Change boss';
  const onSwap = characters.length > 1 ? () => setCharacterId(null) : null;
  if (!character) {
    return (
      <div className="bb">
        <h1 className="bb-title">{screen.boss ? `Who faces ${screen.boss.name}?` : 'Who boards the train?'}</h1>
        <div className="bb-choices">
          {characters.map(c => (
            <button key={c.id} type="button" className="bb-window bb-pick-hero" onClick={() => setCharacterId(c.id)}>
              <Hero cls={c.class?.toLowerCase()} weapon={availableLoadout(c).weapons[0]} />
              <strong>{c.name}</strong>
              <span>Level {c.level} {c.class}</span>
              <span>{c.maxHp} HP</span>
            </button>
          ))}
        </div>
        <button type="button" className="bb-link" onClick={leave}>{leaveLabel}</button>
      </div>
    );
  }
  if (screen.name === 'story') {
    if (!rides) return <div className="bb"><p>Looking for your ticket…</p></div>;
    return (
      <BossStory
        character={character} ride={ride} error={rideError} onSwap={onSwap} onLeave={() => setScreen({ name: 'bosses' })}
        onEnding={ending => keepRide({ ...ride, ending })}
        onFight={stop => setScreen({ name: 'fight', stop, boss: STOPS[stop].boss, back: { name: 'story' } })}
      />
    );
  }
  const inStory = screen.stop !== undefined;
  return (
    <Fight
      key={character.id} character={character} boss={screen.boss} testing={screen.back?.name === 'forge'} stop={screen.stop} onLeave={leave} leaveLabel={leaveLabel}
      onSwap={inStory ? null : onSwap}
      onResult={bossWon => {
        if (inStory) keepRide(afterFight(ride, screen.stop, !bossWon));
        if (screen.saved && !screen.saved.mine) store.report(screen.saved.id, bossWon).catch(() => {});
      }}
    />
  );
}

function Fight({ character, boss, testing, stop, onSwap, onLeave, leaveLabel, onResult }) {
  const [record, setRecord] = useState(() => (testing ? { ...EMPTY_RECORD } : loadRecord(character, boss)));
  const [battle, setBattle] = useState(null);
  const bossHp = useMemo(() => tuneBossHp(character, boss), [character, boss]);

  const update = (change) => setRecord(prev => {
    const next = { ...prev, ...change(prev) };
    if (!testing) saveRecord(character, boss, next);
    return next;
  });

  const start = (loadout) => {
    update(r => ({ attempts: r.attempts + 1, loadout }));
    setBattle({ first: createBattle(character, loadout, Math.random, { boss, bossHp }), key: Date.now() });
  };

  const finish = (end) => {
    onResult(end.status === 'lost');
    update(r => ({
      wins: r.wins + (end.status === 'won' ? 1 : 0),
      closest: Math.min(r.closest, Math.ceil(end.boss.hp / end.boss.maxHp * 100)),
      notes: [...new Set([...r.notes, ...end.notes])],
    }));
  };

  if (battle) {
    return (
      <Arena
        key={battle.key} first={battle.first} record={record} onFinish={finish}
        onRetry={() => start(record.loadout)} onEquip={() => setBattle(null)} stop={stop} onLeave={onLeave}
      />
    );
  }
  return <Equip character={character} boss={boss} record={record} onStart={start} onSwap={onSwap} onLeave={onLeave} leaveLabel={leaveLabel} />;
}

// ── Before the fight ────────────────────────────────────────────────────────
function Equip({ character, boss, record, onStart, onSwap, onLeave, leaveLabel }) {
  const options = useMemo(() => availableLoadout(character), [character]);
  const [picked, setPicked] = useState(() => {
    const keep = (key, allowed) => (record.loadout?.[key] ?? []).filter(x => allowed.includes(x));
    return {
      weapons: keep('weapons', options.weapons),
      items: keep('items', options.items),
      spells: keep('spells', options.spells.map(s => s.name)),
    };
  });
  // Picking one more than you can carry swaps out the one you picked longest ago.
  const toggle = (group, id) => setPicked(prev => ({
    ...prev,
    [group]: prev[group].includes(id) ? prev[group].filter(x => x !== id) : [...prev[group], id].slice(-LOADOUT[group]),
  }));
  const topRef = useRef(null);
  useEffect(() => { topRef.current?.scrollIntoView?.({ block: 'start' }); }, []); // coming from the bottom of the defeat screen
  const needed = group => Math.min(LOADOUT[group], options[group].length);
  const ready = ['weapons', 'items', 'spells'].every(g => picked[g].length === needed(g));

  const group = (key, title, entries) => entries.length > 0 && (
    <fieldset className="bb-window bb-group">
      <legend>{title} <span>{picked[key].length}/{needed(key)}</span></legend>
      {entries.map(e => {
        const on = picked[key].includes(e.id);
        return (
          <button key={e.id} type="button" className="bb-option" aria-pressed={on} onClick={() => toggle(key, e.id)}>
            {e.art && <img className="bb-option__art" src={e.art} alt="" />}
            <span>
              <span className="bb-option__name">{e.name}</span>
              <span className="bb-option__text">{e.text}</span>
            </span>
          </button>
        );
      })}
    </fieldset>
  );

  return (
    <div className="bb" ref={topRef}>
      <h1 className="bb-title">{boss.name}</h1>
      <p className="bb-lede">{boss.intro}</p>
      <p className="bb-lede bb-lede--dim">
        {character.name} can carry two weapons and two items. Tap another one to swap it in. No running. Nothing that happens here changes your saved character.
      </p>
      <div className="bb-equip">
        {group('weapons', 'Weapons', options.weapons.map(id => ({ id, art: ART[`icon-${id}`], name: WEAPONS[id].name, text: `${WEAPONS[id].dice} ${WEAPONS[id].type}${WEAPONS[id].twoHanded ? ', two-handed' : WEAPONS[id].light ? ', light' : ''}` })))}
        {group('items', 'Items', options.items.map(id => ({ id, name: itemInfo(id, boss).name, text: itemInfo(id, boss).text })))}
        {group('spells', 'Spells', options.spells.map(s => ({ id: s.name, name: s.name, text: `${s.summon ? `Calls a ${s.summon} spirit that hits for ` : s.rays ? `${s.rays} x ` : ''}${s.dice} ${s.type}${s.summon ? ' each turn' : ''}, ${s.level ? `level ${s.level}` : 'cantrip'}` })))}
      </div>
      <p className="bb-lede bb-lede--dim">Class power: <strong>{POWERS[options.power].name}</strong>. {POWERS[options.power].text}</p>
      <div className="bb-row">
        <button type="button" className="bb-button bb-button--go" disabled={!ready} onClick={() => onStart(picked)}>
          {`Face ${boss.words.him}${record.attempts ? ' again' : ''}`}
        </button>
        {onSwap && <button type="button" className="bb-button" onClick={onSwap}>Change character</button>}
        <button type="button" className="bb-button" onClick={onLeave}>{leaveLabel}</button>
      </div>
      {record.attempts > 0 && <Journal record={record} boss={boss} />}
    </div>
  );
}

function Journal({ record, boss }) {
  return (
    <section className="bb-window bb-journal">
      <h2>What you know</h2>
      <p>
        {record.attempts} {record.attempts === 1 ? 'attempt' : 'attempts'}, {record.wins} won.
        {record.wins === 0 && record.closest < 100 && ` Closest: ${boss.words.he} had ${record.closest}% left.`}
      </p>
      <ul>
        {Object.entries(boss.notes).map(([id, text]) => (
          <li key={id} className={record.notes.includes(id) ? '' : 'bb-unknown'}>{record.notes.includes(id) ? text : '? ? ?'}</li>
        ))}
      </ul>
    </section>
  );
}

// ── The fight ───────────────────────────────────────────────────────────────
const PACE = { hurt: 1000, tell: 1200, boss: 1000, phase: 1400, douse: 1200, win: 1500, lose: 1500 };

function Arena({ first, record, onFinish, onRetry, onEquip, stop, onLeave }) {
  const [state, setState] = useState(first);
  const [shown, setShown] = useState(0); // how many of state.events have been played
  const [log, setLog] = useState([]);
  const [held, setHeld] = useState(first.hero.weapons[0]); // the weapon drawn in the hero's hand
  const menuRef = useRef(null);
  const finished = useRef(false);
  const logRef = useRef(null);
  const following = useRef(true); // false while the player has scrolled up to read back

  const [more, setMore] = useState({ up: false, down: false }); // phones hide scrollbars, so say it in buttons

  const onLogScroll = () => {
    const box = logRef.current;
    if (!box) return;
    following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
    const next = { up: box.scrollTop > 4, down: !following.current };
    setMore(prev => (prev.up === next.up && prev.down === next.down ? prev : next));
  };
  useEffect(() => {
    const box = logRef.current;
    if (box && following.current) box.scrollTop = box.scrollHeight;
    onLogScroll();
  }, [log]);
  const pageUp = () => { const box = logRef.current; box.scrollTop -= box.clientHeight * 0.8; };
  const toLatest = () => { const box = logRef.current; box.scrollTop = box.scrollHeight; };

  const playing = shown < state.events.length;
  const event = state.events[Math.max(0, shown - 1)];
  const over = !playing && state.status !== 'player';

  const topRef = useRef(null);
  useEffect(() => { preloadArt(); topRef.current?.scrollIntoView?.({ block: 'start' }); }, []); // the Start button sits far down the page on phones

  // Play events one at a time, like the old games did.
  useEffect(() => {
    if (!playing) return undefined;
    const last = shown > 0 ? PACE[state.events[shown - 1].kind] ?? 800 : 150;
    const t = setTimeout(() => {
      setLog(prev => [...prev, state.events[shown]]);
      setShown(n => n + 1);
    }, last);
    return () => clearTimeout(t);
  }, [playing, shown, state]);

  useEffect(() => {
    if (over && !finished.current) { finished.current = true; onFinish(state); }
  }, [over, onFinish, state]);

  const canAct = !playing && state.status === 'player';
  useEffect(() => { if (canAct) menuRef.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true }); }, [canAct, state]);

  const skip = () => {
    if (!playing) return;
    setLog(prev => [...prev, ...state.events.slice(shown)]);
    setShown(state.events.length);
  };
  const choose = (action) => {
    if (!canAct) return;
    following.current = true;
    if (action.type === 'attack') setHeld(action.id);
    setState(act(state, action));
    setShown(0);
  };
  const onArrow = (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const buttons = [...menuRef.current.querySelectorAll('button:not(:disabled)')];
    buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length]?.focus();
  };

  const { hero, boss, def } = state;
  // While events play, draw the scene as it was at that event, not as it ends up.
  const view = playing || over ? log[log.length - 1] : null;
  const heroHp = view ? view.heroHp : playing ? hero.maxHp : hero.hp;
  const heroTemp = view ? view.heroTemp : hero.temp;
  const raised = view ? view.raised : playing ? null : boss.raised;
  const dark = view ? view.open : boss.open > 0 || boss.reeling;
  const phase = view ? view.phase : playing ? 0 : boss.phase;
  const active = playing && shown > 0 ? event : null;
  const fresh = active ? `${state.round}-${shown}` : 'idle';
  const pose = heroHp <= 0 ? 'down' : active && ['hit', 'miss'].includes(active.kind) && !active.spirit ? 'attack' : 'stand';
  const bossHp = view ? view.bossHp : playing ? boss.maxHp : boss.hp;

  return (
    <div className="bb bb--fight" ref={topRef}>
      <div className="bb-foe">
        <strong>{def.name}</strong>
        <span>HP <b>{bossHp}</b>/{boss.maxHp}</span>
        <div className="bb-foe__bar"><div style={{ width: `${bossHp / boss.maxHp * 100}%` }} /></div>
      </div>
      <div className={`bb-scene${active?.big ? ' bb-scene--quake' : ''}${dark ? ' bb-scene--dark' : ''}${raised ? ` bb-scene--${raised}` : ''}`} onClick={skip}>
        <img className="bb-platform" src={ART[def.scene]} alt="" />
        <div className="bb-gloom" />
        <div className={`bb-boss${active?.kind === 'hit' ? ' bb-hit' : ''}${active?.kind === 'boss' ? ' bb-lunge' : ''}${view?.bossDown ? ' bb-boss--down' : ''}`}>
          <Boss look={def.look} raised={raised} dark={dark} phase={phase} down={view?.bossDown} name={def.name} />
          {active?.kind === 'hit' && <Impact key={`i${fresh}`} type={active.type} />}
          {active?.kind === 'hit' && <span key={fresh} className={`bb-pop${active.crit ? ' bb-pop--crit' : ''}`}>{active.amount}</span>}
        </div>
        <div className={`bb-hero${active?.kind === 'hurt' ? ' bb-hit' : ''}`}>
          <Hero cls={hero.cls} weapon={held} pose={pose} name={hero.name} />
          {hero.called && heroHp > 0 && <img className={`bb-spirit${active?.spirit === 'called' ? ' bb-spirit--strike' : ''}`} src={ART[`called-${hero.called.size}`]} alt={`A ${hero.called.size} spirit`} />}
          {hero.spirit && heroHp > 0 && <img className={`bb-spirit${active?.spirit === 'bound' ? ' bb-spirit--strike' : ''}`} src={ART.spirit} alt="Your spirit" />}
          {active?.kind === 'hurt' && <Impact key={`i${fresh}`} type={active.text.match(/(\w+) damage/)?.[1]} />}
          {(active?.kind === 'hurt' || active?.kind === 'heal') && <span key={fresh} className={`bb-pop bb-pop--${active.kind}`}>{active.amount}</span>}
        </div>
        {active?.move === 'express' && !def.look && <img className="bb-train" src={ART.express} alt="" />}
        {active?.move && active.move !== 'punch' && def.look && <Barrage key={`b${fresh}`} type={active.type} big={active.move === 'express'} />}
      </div>

      <div className="bb-panels">
        <div className="bb-logwrap">
        <div className="bb-window bb-log" role="log" aria-label="Battle log" tabIndex={0} ref={logRef} onScroll={onLogScroll}>
          {log.map((e, i) => <p key={i} className={`bb-line bb-line--${e.kind}${i === log.length - 1 ? ' bb-line--now' : ''}`}>{e.text}</p>)}
        </div>
        {(more.up || more.down) && (
          <div className="bb-logbar">
            <button type="button" disabled={!more.up} onClick={pageUp}>▲ Earlier</button>
            <button type="button" disabled={!more.down} onClick={toLatest}>▼ Latest</button>
          </div>
        )}
        </div>
        <div className="bb-window bb-status">
          <strong>{hero.name}</strong>
          <span>HP <b className={heroHp <= hero.maxHp * 0.3 ? 'bb-low' : ''}>{heroHp}</b>/{hero.maxHp}{heroTemp > 0 && ` +${heroTemp}`}</span>
          <span>AC {hero.ac}</span>
          {hero.cast && <span>Slots {hero.slots.reduce((a, b) => a + b, 0)}</span>}
        </div>
      </div>

      {over ? (
        <Result state={state} record={record} onRetry={onRetry} onEquip={onEquip} stop={stop} onLeave={onLeave} />
      ) : (
        <>
          <p className="bb-tell">{canAct ? currentTell(state) : '\u00a0'}</p>
          <div className="bb-window bb-menu" ref={menuRef} onKeyDown={onArrow}>
            <Menu state={state} disabled={!canAct} onChoose={choose} />
          </div>
          <button type="button" className="bb-link" onClick={onEquip}>Give up</button>
        </>
      )}
    </div>
  );
}

function Menu({ state, disabled, onChoose }) {
  const { hero } = state;
  const legal = legalActions(state);
  const can = (type, id) => legal.some(a => a.type === type && a.id === id);
  const uses = Number.isFinite(hero.powerUses) ? ` x${hero.powerUses}` : '';
  const entries = [
    ...hero.weapons.map(id => ({ type: 'attack', id, name: WEAPONS[id].name, text: `${hero.attacks > 1 ? `${hero.attacks} x ` : ''}${WEAPONS[id].dice} ${WEAPONS[id].type}` })),
    ...hero.spells.map(s => ({ type: 'spell', id: s.name, name: s.name, text: `${s.summon ? `calls a ${s.summon} spirit` : s.type}${s.level ? ', uses a slot' : ''}` })),
    { type: 'defend', name: 'Defend', text: 'Dodge until your next turn' },
    { type: 'study', name: 'Study', text: 'Spend the turn looking for a weakness' },
    { type: 'power', name: POWERS[hero.power].name + uses, text: POWERS[hero.power].text },
    ...hero.items.map(id => ({ type: 'item', id, name: itemInfo(id, state.def).name, text: itemInfo(id, state.def).text })),
  ];
  return entries.map(e => (
    <button key={e.type + (e.id ?? '')} type="button" className="bb-command" disabled={disabled || !can(e.type, e.id)}
      onClick={() => onChoose(e.id === undefined ? { type: e.type } : { type: e.type, id: e.id })}>
      <span className="bb-command__name">{e.name}</span>
      <span className="bb-command__text">{e.text}</span>
    </button>
  ));
}

function Result({ state, record, onRetry, onEquip, stop, onLeave }) {
  const story = STOPS[stop];
  const won = state.status === 'won';
  const left = Math.ceil(state.boss.hp / state.boss.maxHp * 100);
  return (
    <div className="bb-result">
      <h2 className={won ? 'bb-won' : 'bb-lost'}>{won ? `You beat ${state.def.words.him}` : 'You died'}</h2>
      <p>
        {won
          ? `${state.round} rounds, on attempt ${record.attempts}.`
          : `${state.lastHit} killed you in round ${state.round}. ${capital(state.def.words.he)} had ${state.boss.hp} of ${state.boss.maxHp} HP left (${left}%).`}
      </p>
      {story && (won ? story.after : [STORY.lost]).map(line => <p key={line} className="bb-lede">{line}</p>)}
      <div className="bb-row">
        {story && won && <button type="button" className="bb-button bb-button--go" onClick={onLeave}>{stop === STOPS.length - 1 ? 'Look at the cap' : 'Back on the train'}</button>}
        <button type="button" className={`bb-button${story && won ? '' : ' bb-button--go'}`} onClick={onRetry}>Again</button>
        <button type="button" className="bb-button" onClick={onEquip}>Change gear</button>
      </div>
      <Journal record={record} boss={state.def} />
    </div>
  );
}
