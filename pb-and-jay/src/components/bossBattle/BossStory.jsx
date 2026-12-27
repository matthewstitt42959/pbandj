import { useEffect, useRef } from 'react';
import { ENDING_TEXT, STOPS, STORY } from '../../data/bossStory';
import { ART, Boss } from './art';

const Lines = ({ of }) => of.map(line => <p key={line} className="bb-lede">{line}</p>);

/** The ride so far: a ticket with a hole for every keeper beaten, and the stop you are standing at. */
export default function BossStory({ character, ride, error, onFight, onEnding, onSwap, onLeave }) {
  const topRef = useRef(null);
  useEffect(() => { topRef.current?.scrollIntoView?.({ block: 'start' }); }, []);
  const here = STOPS[ride.cleared];
  const done = !here;
  const ending = ENDING_TEXT[ride.ending];

  return (
    <div className="bb" ref={topRef}>
      <h1 className="bb-title">{STORY.title}</h1>
      <ol className="bb-ticket" aria-label={`${character.name}'s ticket: ${ride.cleared} of ${STOPS.length} stops punched`}>
        {STOPS.map((s, i) => <li key={s.boss.id} className={i < ride.cleared ? 'bb-ticket--punched' : i === ride.cleared ? 'bb-ticket--here' : ''}>{i + 1}</li>)}
      </ol>
      <p className="bb-dim">{character.name}&rsquo;s ticket. {ride.losses > 0 && `Woken up on the platform ${ride.losses} ${ride.losses === 1 ? 'time' : 'times'}.`}</p>
      {error && <p className="bb-error" role="alert">{error}</p>}

      {ride.cleared === 0 && <><Lines of={STORY.opening} /><p className="bb-lede bb-lede--dim">{STORY.rules}</p></>}

      {here && (
        <section className="bb-window bb-stop">
          <h2>Stop {ride.cleared + 1}: {here.place}</h2>
          <div className="bb-stage">
            <img className="bb-platform" src={ART[here.boss.scene]} alt="" />
            <div className="bb-boss"><Boss look={here.boss.look} name={here.boss.name} /></div>
          </div>
          <Lines of={here.arrive} />
          <div className="bb-row"><button type="button" className="bb-button bb-button--go" onClick={() => onFight(ride.cleared)}>Face {here.boss.name.replace(/^The /, 'the ')}</button></div>
        </section>
      )}

      {done && !ending && (
        <section className="bb-window bb-stop">
          <h2>The cap</h2>
          <Lines of={STOPS.at(-1).after} />
          <div className="bb-row">
            {Object.entries(ENDING_TEXT).map(([id, e]) => <button key={id} type="button" className="bb-button" onClick={() => onEnding(id)}>{e.choice}</button>)}
          </div>
        </section>
      )}
      {done && ending && (
        <section className="bb-window bb-stop">
          <h2>{ending.title}</h2>
          <Lines of={ending.text} />
          <p className="bb-dim">The end. {ride.losses === 0 ? 'You never lost once. Nobody will believe you.' : `It took ${ride.losses} ${ride.losses === 1 ? 'death' : 'deaths'}.`}</p>
          <div className="bb-row"><button type="button" className="bb-button" onClick={() => onEnding(null)}>Choose again</button></div>
        </section>
      )}

      {ride.cleared > 0 && (
        <section>
          <h2 className="bb-title">Behind you</h2>
          {STOPS.slice(0, ride.cleared).map((s, i) => (
            <details key={s.boss.id} className="bb-window bb-past">
              <summary>{i + 1}. {s.boss.name}, {s.place}</summary>
              <Lines of={[...s.arrive, ...s.after]} />
              <button type="button" className="bb-button" onClick={() => onFight(i)}>Fight again</button>
            </details>
          ))}
        </section>
      )}
      <div className="bb-row">
        {onSwap && <button type="button" className="bb-button" onClick={onSwap}>Change character</button>}
        <button type="button" className="bb-button" onClick={onLeave}>Other bosses</button>
      </div>
    </div>
  );
}
