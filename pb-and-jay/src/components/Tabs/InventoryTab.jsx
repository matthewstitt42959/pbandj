import React, { useState } from 'react';
import { useGame } from '../../context/GameContext';
import { WEAPONS } from '../../data/bossBattle';
import { POTIONS } from '../../data/shop';
import './CharacterTabs.css';

const InventoryTab = ({ character, stash }) => {
  const { activeCharacterIndex, updateCharacter } = useGame();
  const [newItem, setNewItem] = useState('');

  if (!character) return null;

  const gear = stash?.party.find(c => c.id === character.dbId)?.gear;
  const bought = [
    ...(gear?.weapons ?? []).map(id => WEAPONS[id].name),
    gear?.edge > 0 && `Better weapons and focus, +${gear.edge}`,
    gear?.armor > 0 && `Better armor, +${gear.armor} AC in fights`,
    ...Object.entries(POTIONS).filter(([id]) => stash?.items[id] > 0).map(([id, p]) => `${p.name} ×${stash.items[id]} (shared by the party)`),
  ].filter(Boolean);

  const handleRemove = (i) => {
    const updated = character.inventory.filter((_, idx) => idx !== i);
    updateCharacter(activeCharacterIndex, { inventory: updated });
  };

  const handleAdd = (e) => {
    e.preventDefault();
    const trimmed = newItem.trim();
    if (!trimmed) return;
    updateCharacter(activeCharacterIndex, { inventory: [...character.inventory, trimmed] });
    setNewItem('');
  };

  return (
    <div className="tab-panel">
      <h4>Inventory</h4>
      {bought.length > 0 && <ul className="item-list" aria-label="From the shop">{bought.map(text => <li key={text} className="item-list__row"><span>{text}</span></li>)}</ul>}
      {character.inventory.length === 0 ? (
        <p className="empty-state">Nothing in your pack.</p>
      ) : (
        <ul className="item-list">
          {character.inventory.map((item, i) => (
            <li key={i} className="item-list__row">
              <span>{item}</span>
              <button
                className="item-remove-btn"
                onClick={() => handleRemove(i)}
                title="Remove item"
              >
                &times;
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="item-add" onSubmit={handleAdd}>
        <input
          className="item-add__input"
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          placeholder="Add item..."
        />
        <button type="submit" className="item-add__btn" disabled={!newItem.trim()}>
          Add
        </button>
      </form>
    </div>
  );
};

export default InventoryTab;
