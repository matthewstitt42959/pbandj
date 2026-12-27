/* eslint-disable react-refresh/only-export-components */
// Block-print art for the boss battle. The images come from scripts/build-boss-art.cjs.
//
// To use other artwork for the boss, replace the conductor-*.webp files: 440 x 580
// proportions, transparent background, feet on the bottom edge, facing right.
//   conductor-<1|2>-<low|signal|trap|dark>  phase, then what the lantern is doing
//   conductor-down                          beaten
const files = import.meta.glob('../../assets/boss-battle/*.webp', { eager: true, import: 'default' });
export const ART = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop().replace('.webp', ''), url]));

/** Fetch every boss image up front so changing pose never flashes an empty frame. */
export function preloadBoss() {
  Object.keys(ART).filter(k => k.startsWith('conductor') || k.startsWith('disc') || k === 'express').forEach(k => { new Image().src = ART[k]; });
}

export function Boss({ raised, dark, phase, down, name }) {
  const lantern = dark ? 'dark' : raised ?? 'low';
  return (
    <>
      <img className="bb-disc" src={raised === 'trap' ? ART['disc-trap'] : ART.disc} alt="" />
      <img className="bb-boss__img" src={down ? ART['conductor-down'] : ART[`conductor-${phase + 1}-${lantern}`]} alt={name} />
    </>
  );
}

const AIMED = ['longbow', 'crossbow'];

export function Hero({ cls, weapon, pose = 'stand', swing, name = '' }) {
  const attack = pose === 'attack' ? (AIMED.includes(weapon) ? ' bb-weapon--shoot' : ' bb-weapon--swing') : '';
  return (
    <div className={`bb-figure bb-figure--${pose}`}>
      <img className="bb-figure__body" src={ART[`hero-${cls}`] ?? ART['hero-fighter']} alt={name} />
      {weapon && pose !== 'down' && (
        <img key={swing} className={`bb-weapon${AIMED.includes(weapon) ? ' bb-weapon--aimed' : ''}${attack}`} src={ART[`weapon-${weapon}`]} alt="" />
      )}
    </div>
  );
}

const WEAPON_DAMAGE = ['slashing', 'piercing', 'bludgeoning'];

/** The mark a hit leaves for a moment: gouges for blades, a crack for blunt, a burst for magic. */
export function Impact({ type }) {
  const star = (n, inner, outer) => Array.from({ length: n * 2 }, (_, i) => {
    const a = i / n * Math.PI, r = i % 2 ? inner : outer * (i % 4 ? 0.8 : 1);
    return `${50 + r * Math.cos(a)},${50 + r * Math.sin(a)}`;
  }).join(' ');
  return (
    <svg className="bb-impact" viewBox="0 0 100 100" aria-hidden="true">
      {type === 'slashing' && <><path d="M88 6Q46 40 10 94Q56 56 88 6Z" /><path d="M96 34Q66 54 40 92Q78 66 96 34Z" className="bb-impact__alt" /></>}
      {type === 'piercing' && <><path d="M98 46L30 41L4 50L30 59L98 54Z" /><polygon points={star(6, 7, 24)} transform="translate(-22 0)" className="bb-impact__alt" /></>}
      {type === 'bludgeoning' && <><polygon points={star(9, 20, 48)} /><polygon points={star(7, 9, 22)} className="bb-impact__alt" /></>}
      {!WEAPON_DAMAGE.includes(type) && <><polygon points={star(16, 26, 50)} className="bb-impact__alt" /><polygon points={star(11, 13, 32)} /></>}
    </svg>
  );
}
