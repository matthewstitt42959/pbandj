import { useEffect, useRef, useState } from 'react';
import { BLANK_RECIPE, BLAST_TYPES, CRUELTY, GUARDS, LIMITS, LOOKS, STRIKE_TYPES, STYLES, WORDS, cleanRecipe } from '../../../server/bossRecipe';
import { shuffleRecipe } from '../../data/bossForge';
import { ART, Boss, preloadArt } from './art';

const POSES = {
  low: { name: 'Standing' }, signal: { name: 'Guard up', raised: 'signal' }, dark: { name: 'Broken', dark: true }, half: { name: 'Half dead', phase: 1 },
};

const Chips = ({ title, options, value, onPick }) => (
  <div className="bb-pick" role="group" aria-label={title}>
    <span>{title}</span>
    <div className="bb-chips">
      {Object.entries(options).map(([id, o]) => (
        <button key={id} type="button" className="bb-chip" aria-pressed={value === id} onClick={() => onPick(id)}>{o.name ?? o}</button>
      ))}
    </div>
    {options[value]?.text && <small className="bb-dim">{options[value].text}</small>}
    {options[value]?.hint && <small className="bb-dim">Breaks to: {options[value].hint}, or the right thrown item.</small>}
  </div>
);

/** Build or change a boss, watching it take shape. `onSave` gets { id, recipe, isShared } and may reject. */
export default function BossForge({ saved, initial, initialShared = false, onSave, onTest, onCancel }) {
  const [recipe, setRecipe] = useState(initial ?? BLANK_RECIPE);
  const [isShared, setShared] = useState(initialShared);
  const [pose, setPose] = useState('low');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const topRef = useRef(null);
  useEffect(() => { preloadArt(); topRef.current?.scrollIntoView?.({ block: 'start' }); }, []);

  const set = change => { setRecipe(prev => ({ ...prev, ...change })); setError(''); };
  const pick = key => value => { set({ [key]: value }); if (key === 'guard') setPose('signal'); };

  const checked = (then) => {
    const { recipe: clean, error: problem } = cleanRecipe(recipe);
    if (problem) { setError(problem); return; }
    then({ recipe: clean, isShared });
  };
  const save = () => checked(async (draft) => {
    setSaving(true);
    try { await onSave({ id: saved?.id, ...draft }); } catch (err) { setError(err.message); setSaving(false); }
  });

  const attack = (key, title, types) => (
    <div className="bb-attack">
      <label className="bb-field"><span>{title}</span>
        <input value={recipe[key].name} maxLength={LIMITS.move} onChange={e => set({ [key]: { ...recipe[key], name: e.target.value } })} />
      </label>
      <label className="bb-field"><span>Damage</span>
        <select value={recipe[key].type} onChange={e => set({ [key]: { ...recipe[key], type: e.target.value } })}>
          {types.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    </div>
  );

  return (
    <div className="bb" ref={topRef}>
      <h1 className="bb-title">{saved ? 'Change your boss' : 'Make a boss'}</h1>
      <div className="bb-forge">
        <div className="bb-forge__preview">
          <div className={`bb-stage${pose === 'dark' ? ' bb-scene--dark' : ''}`}>
            <img className="bb-platform" src={ART[recipe.scene]} alt="" />
            <div className="bb-gloom" />
            <div className="bb-boss"><Boss look={recipe} {...POSES[pose]} name={recipe.name || 'Your boss'} /></div>
          </div>
          <div className="bb-chips" style={{ marginTop: '0.4rem' }}>
            {Object.entries(POSES).map(([id, p]) => <button key={id} type="button" className="bb-chip" aria-pressed={pose === id} onClick={() => setPose(id)}>{p.name}</button>)}
          </div>
        </div>
        <div className="bb-forge__form">
          <section className="bb-window">
            <label className="bb-field"><span>Name</span>
              <input value={recipe.name} maxLength={LIMITS.name} placeholder="The Hollow King" onChange={e => set({ name: e.target.value })} />
            </label>
            <label className="bb-field"><span>What people say about it (optional)</span>
              <textarea rows={2} value={recipe.intro} maxLength={LIMITS.intro} onChange={e => set({ intro: e.target.value })} />
            </label>
            <Chips title="Called" options={WORDS} value={recipe.words} onPick={pick('words')} />
          </section>
          <section className="bb-window">
            <Chips title="Body" options={LOOKS.body} value={recipe.body} onPick={pick('body')} />
            <Chips title="Head" options={LOOKS.head} value={recipe.head} onPick={pick('head')} />
            <Chips title="Color" options={LOOKS.colour} value={recipe.colour} onPick={pick('colour')} />
            <Chips title="Place" options={LOOKS.scene} value={recipe.scene} onPick={pick('scene')} />
            <button type="button" className="bb-button" onClick={() => { setRecipe(shuffleRecipe); setError(''); }}>Surprise me</button>
          </section>
          <section className="bb-window">
            <Chips title="Guard: halves all damage until it breaks" options={GUARDS} value={recipe.guard} onPick={pick('guard')} />
            <Chips title="Fighting style" options={STYLES} value={recipe.style} onPick={pick('style')} />
            <Chips title="How cruel" options={CRUELTY} value={recipe.cruelty} onPick={pick('cruelty')} />
          </section>
          <section className="bb-window">
            {attack('strike', 'Basic attack', STRIKE_TYPES)}
            {attack('wave', 'Wave attack', BLAST_TYPES)}
            {attack('big', 'The big one', BLAST_TYPES)}
            <small className="bb-dim">HP and damage are set to fit whoever fights it, so it is never impossible.</small>
          </section>
          <label className="bb-check"><input type="checkbox" checked={isShared} onChange={e => setShared(e.target.checked)} /> Let other players see and fight it</label>
          {error && <p className="bb-error" role="alert">{error}</p>}
          <div className="bb-row" style={{ margin: 0 }}>
            <button type="button" className="bb-button bb-button--go" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save boss'}</button>
            <button type="button" className="bb-button" onClick={() => checked(onTest)}>Test fight</button>
            <button type="button" className="bb-button" onClick={onCancel}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}
