import { useState } from 'react';
import './Stash.css';

/** One line: the party's gold and what they are doing. Tap the quest to read it. */
export default function QuestBar({ stash, busy, error, send, disabled }) {
  const [open, setOpen] = useState(false);
  const { gold, quest } = stash;
  const done = quest && quest.have >= quest.need;
  return (
    <div className="quest-bar">
      <div className="quest-bar__row">
        <span className="quest-bar__gold">💰 <b>{gold}</b> gold</span>
        {!quest && <button type="button" className="btn btn--ghost" disabled={Boolean(busy) || disabled} onClick={() => send('/quest')}>{busy === '/quest' ? 'Asking around…' : '📜 Find a quest'}</button>}
        {quest && !done && <button type="button" className="quest-bar__title" aria-expanded={open} onClick={() => setOpen(o => !o)}>📜 <span>{quest.title}</span> <b>{quest.have}/{quest.need}</b> <i aria-hidden="true">{open ? '▲' : '▼'}</i></button>}
        {done && <button type="button" className="btn btn--primary" disabled={Boolean(busy) || disabled} onClick={() => send('/quest/finish')}>{busy === '/quest/finish' ? 'Counting…' : `📜 Turn in for ${quest.reward} gold`}</button>}
      </div>
      {quest && !done && open && (
        <div className="quest-bar__card">
          <p>{quest.text}</p>
          <p><b>{quest.goal}</b></p>
          <p>Pays {quest.reward} gold. Fights won: {quest.have} of {quest.need}. Any fight you win counts.</p>
          <button type="button" className="btn btn--ghost" disabled={Boolean(busy)} onClick={() => { if (window.confirm('Drop this quest? You lose its progress.')) send('/quest/drop'); }}>Drop this quest</button>
        </div>
      )}
      {error && <p className="fight-error" role="alert">{error}</p>}
    </div>
  );
}
