import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { describeSpells } from '../../utils/spellBook';
import { spellUse } from '../../utils/spellPicks';
import './CharacterTabs.css';

/** The character's spells. Tap one to read what it does. */
const SpellsTab = ({ character }) => {
  const { authFetch } = useAuth();
  const [book, setBook] = useState(null); // null while it loads
  const [open, setOpen] = useState(new Set());

  useEffect(() => {
    let live = true;
    authFetch('/api/spells')
      .then(list => { if (live) setBook(Array.isArray(list) ? list : []); })
      .catch(() => { if (live) setBook([]); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!character) return null;

  const groups = describeSpells(character.spells, book ?? []);
  const toggle = name => setOpen(prev => {
    const next = new Set(prev);
    if (!next.delete(name)) next.add(name);
    return next;
  });

  return (
    <div className="tab-panel">
      <h4>Spells &amp; Abilities</h4>
      <p className="spells-tab-hint">{groups.length ? 'Tap a spell to read what it does. Change the list under Party, Pick spells.' : 'Manage your spell list on your Character Sheet.'}</p>
      {groups.length === 0 && <p className="empty-state">No spells added yet — visit your Character Sheet to pick spells.</p>}
      {groups.map(([level, spells]) => (
        <div key={level} className="spells-level-group">
          <h5 className="spells-level-heading">{level === 0 ? 'Cantrips' : `Level ${level}`}</h5>
          <ul className="item-list">
            {spells.map(spell => {
              const shown = open.has(spell.name);
              const facts = [spell.castingTime, spell.range && `Range ${spell.range}`, spell.duration].filter(Boolean).join(' · ');
              return (
                <li key={spell.name} className="item-list__row item-list__row--spell">
                  <button type="button" className="spell-row-btn" aria-expanded={shown} onClick={() => toggle(spell.name)}>
                    <span className="spell-row-name">{spell.name}</span>
                    <span className="spell-row-arrow" aria-hidden="true">{shown ? '▲' : '▼'}</span>
                  </button>
                  {spell.notes && <p className="spell-row-notes">{spell.notes}</p>}
                  {shown && (
                    <div className="spell-row-desc">
                      {spell.description && <p className="spell-row-facts">{spellUse(spell) === 'fight' ? '⚔ Works in fights' : '💬 Story only'}</p>}
                      {facts && <p className="spell-row-facts">{facts}</p>}
                      <p>{spell.description || (book === null ? 'Loading…' : 'No description for this one in the Spellbook.')}</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
};

export default SpellsTab;
