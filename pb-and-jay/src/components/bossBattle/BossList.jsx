import { useState } from 'react';
import { CONDUCTOR } from '../../data/bossBattle';
import { STORY } from '../../data/bossStory';
import { ART, Boss } from './art';

function Stage({ look, scene, name }) {
  return (
    <div className="bb-stage">
      <img className="bb-platform" src={ART[scene]} alt="" />
      <div className="bb-boss"><Boss look={look} name={name} /></div>
    </div>
  );
}

/** The first screen: the story ride, your own bosses, and the ones other players share. */
export default function BossList({ bosses, error, onFight, onStory, onMake, onEdit, onDelete }) {
  const mine = bosses?.filter(b => b.mine) ?? [];
  const others = bosses?.filter(b => !b.mine) ?? [];
  return (
    <div className="bb">
      <h1 className="bb-title">Choose your boss</h1>
      <div className="bb-list">
        <article className="bb-window bb-card">
          <Stage scene={CONDUCTOR.scene} name={CONDUCTOR.name} />
          <p className="bb-card__name">{STORY.title}</p>
          <p className="bb-dim">A story in seven bosses. The train took your whole town. Go and get them back.</p>
          <div className="bb-row"><button type="button" className="bb-button bb-button--go" onClick={onStory}>Board the train</button></div>
        </article>
        <article className="bb-window bb-card">
          <p className="bb-card__name">Make your own</p>
          <p className="bb-dim">Pick the look, the attacks and the weak spot. Then see who can beat it.</p>
          <div className="bb-row"><button type="button" className="bb-button bb-button--go" onClick={onMake}>Make a boss</button></div>
        </article>
      </div>
      {error && <p className="bb-error" role="alert">Player bosses could not be loaded: {error}</p>}
      {!bosses && <p className="bb-dim">Looking for more bosses…</p>}
      {mine.length > 0 && <Shelf title="Your bosses" bosses={mine} onFight={onFight} onEdit={onEdit} onDelete={onDelete} />}
      {others.length > 0 && <Shelf title="Made by other players" bosses={others} onFight={onFight} onDelete={onDelete} />}
    </div>
  );
}

function Shelf({ title, ...props }) {
  return (
    <section>
      <h2 className="bb-title">{title}</h2>
      <div className="bb-list">{props.bosses.map(b => <Card key={b.id} boss={b} {...props} />)}</div>
    </section>
  );
}

function Card({ boss, onFight, onEdit, onDelete }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const { recipe } = boss;
  const score = boss.fights ? `Won ${boss.kills} of ${boss.fights} ${boss.fights === 1 ? 'fight' : 'fights'}` : 'Nobody has fought it yet';
  const remove = () => onDelete(boss).catch(err => { setAsking(false); setError(err.message); });
  return (
    <article className="bb-window bb-card">
      <Stage look={recipe} scene={recipe.scene} name={recipe.name} />
      <p className="bb-card__name">{recipe.name}</p>
      {recipe.intro && <p className="bb-dim">{recipe.intro}</p>}
      <p className="bb-dim">{boss.mine ? (boss.isShared ? `Shared. ${score}.` : 'Only you can see this one.') : `By ${boss.author}. ${score}.`}</p>
      {error && <p className="bb-error" role="alert">{error}</p>}
      {asking ? (
        <div className="bb-row">
          <button type="button" className="bb-button" onClick={remove}>Delete for good</button>
          <button type="button" className="bb-button" onClick={() => setAsking(false)}>Keep</button>
        </div>
      ) : (
        <div className="bb-row">
          <button type="button" className="bb-button bb-button--go" onClick={() => onFight(boss)}>Fight</button>
          {boss.mine && <button type="button" className="bb-button" onClick={() => onEdit(boss)}>Edit</button>}
          {boss.canDelete && <button type="button" className="bb-button" onClick={() => setAsking(true)}>Delete</button>}
        </div>
      )}
    </article>
  );
}
