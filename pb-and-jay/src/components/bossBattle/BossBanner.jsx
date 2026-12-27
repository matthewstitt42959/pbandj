import { Link } from 'react-router-dom';
import { CONDUCTOR, availableLoadout } from '../../data/bossBattle';
import { ART, Boss, Hero } from './art';
import './BossBattle.css';

/** Home page banner. `character` (optional) is the one drawn facing the Conductor. */
export default function BossBanner({ signedIn, character }) {
  const hero = character ?? { class: 'fighter' };
  return (
    <section className="bb-banner" aria-labelledby="boss-banner-title">
      <div className="bb-banner__scene" aria-hidden="true">
        <img className="bb-platform" src={ART[CONDUCTOR.scene]} alt="" />
        <div className="bb-boss"><Boss name="" raised="signal" /></div>
        <div className="bb-hero"><Hero cls={hero.class?.toLowerCase()} weapon={availableLoadout(hero).weapons[0]} /></div>
      </div>
      <div className="bb-window bb-banner__text">
        <h2 id="boss-banner-title">Boss Battle</h2>
        <p>One boss. {character ? character.name : 'Your character'}. You will probably lose.</p>
        <div className="bb-row">
          {signedIn ? (
            <>
              <Link to="/boss" className="bb-button bb-button--go">Fight</Link>
              <Link to="/boss" state={{ make: true }} className="bb-button">Make a boss</Link>
            </>
          ) : (
            <Link to="/register" className="bb-button bb-button--go">Create an account to fight</Link>
          )}
        </div>
      </div>
    </section>
  );
}
