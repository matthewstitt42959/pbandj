/* eslint-disable react-refresh/only-export-components */
// Pixel art for the boss battle. The images come from scripts/build-boss-art.py.
//
// To use other artwork for the boss, replace the conductor-*.webp files: 144 x 168,
// transparent background, feet near the bottom edge, facing right.
//   conductor-<1|2>-<low|signal|trap|dark>  phase, then what the lantern is doing
//   conductor-down                          beaten
const files = import.meta.glob('../../assets/boss-battle/*.webp', { eager: true, import: 'default' });
export const ART = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop().replace('.webp', ''), url]));

/** Fetch the art that changes mid-fight up front so a new pose never flashes an empty frame. */
export function preloadArt() {
  Object.keys(ART).filter(k => /^(conductor|express|fx)/.test(k)).forEach(k => { new Image().src = ART[k]; });
}

export function Boss({ raised, dark, phase, down, name }) {
  const lantern = dark ? 'dark' : raised ?? 'low';
  return (
    <>
      {raised && !dark && !down && <span className={`bb-glow bb-glow--${raised}`} />}
      <img className="bb-boss__img" src={down ? ART['conductor-down'] : ART[`conductor-${phase + 1}-${lantern}`]} alt={name} />
    </>
  );
}

/** Body and weapon share one frame, so the two images simply stack. */
export function Hero({ cls, weapon, pose = 'stand', name = '' }) {
  const kind = ART[`hero-${cls}-stand`] ? cls : 'fighter';
  return (
    <div className={`bb-figure bb-figure--${pose}`}>
      <img src={ART[`hero-${kind}-${pose}`]} alt={name} />
      {weapon && pose !== 'down' && <img src={ART[`weapon-${weapon}-${pose}`]} alt="" />}
    </div>
  );
}

const EFFECTS = {
  slashing: 'slash', piercing: 'pierce', bludgeoning: 'blunt', fire: 'fire', cold: 'cold', radiant: 'holy',
  necrotic: 'dark', lightning: 'storm', thunder: 'storm', poison: 'venom', acid: 'venom',
};

/** A four-frame burst that shows what kind of damage landed. */
export function Impact({ type }) {
  return <span className="bb-impact" style={{ backgroundImage: `url("${ART[`fx-${EFFECTS[type] ?? 'arcane'}`]}")` }} />;
}
