import './PartyStrip.css';

/** How someone is doing outside a fight, in a word or two. */
export function condition({ current, max }) {
  const share = current / Math.max(1, max);
  return share <= 0 ? 'Dead' : share <= 0.25 ? 'Near death' : share <= 0.5 ? 'Hurt' : share < 1 ? 'Scratched' : 'Fine';
}
const tone = share => (share <= 0.25 ? 'low' : share <= 0.5 ? 'mid' : 'ok');

export function HpBar({ hp }) {
  const share = Math.min(1, Math.max(0, hp.current / Math.max(1, hp.max)));
  return <span className={`hp-line hp-line--${tone(share)}`} aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></span>;
}

/** Everyone's HP and condition in one row, so it is always in sight. */
export default function PartyStrip({ characters }) {
  return (
    <ul className="party-strip" aria-label="Party health">
      {characters.map(c => (
        <li key={c.dbId ?? c.name} className={c.hp.current <= 0 ? 'is-dead' : undefined}>
          <b>{c.name.split(' ')[0]}</b>
          <span>{c.hp.current}/{c.hp.max}</span>
          <HpBar hp={c.hp} />
          <small className={`hp-word--${tone(c.hp.current / Math.max(1, c.hp.max))}`}>{condition(c.hp)}</small>
        </li>
      ))}
    </ul>
  );
}
