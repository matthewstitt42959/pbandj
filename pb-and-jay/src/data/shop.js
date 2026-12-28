// What a party's gold is for. Pure data and rules, shared by the server (which does the selling)
// and the browser (which shows the shelves).
import { WEAPONS, averageDice } from './bossBattle.js';

export const START_GOLD = 25;
/** What "Find a trader" posts. The server knows it by these words. */
export const SEEK_TRADER = 'It is time to find someone who sells things. The party goes looking for a trader.';

export const POTIONS = {
  potion: { name: 'Healing Potion', dice: '2d4+2', price: 25, text: 'Gives back 2d4+2 HP, even to a friend who is down.' },
  greaterPotion: { name: 'Greater Healing Potion', dice: '4d4+4', price: 70, text: 'Gives back 4d4+4 HP, even to a friend who is down.' },
};
export const MOST_POTIONS = 9;

/** Each step costs more than the last one. */
export const UPGRADES = {
  edge: { name: 'Better weapons and focus', prices: [100, 300, 800], text: '+1 to hit with everything, and +1 weapon damage.' },
  armor: { name: 'Better armor', prices: [100, 300, 800], text: '+1 AC, so monsters miss more.' },
};

export const RAISE_PRICE = 75;

/** What a weapon costs, or null if it isn't for sale. */
export function weaponPrice(id) {
  if (!Object.hasOwn(WEAPONS, id) || id === 'fists') return null;
  const hits = averageDice(WEAPONS[id].dice);
  return hits < 3 ? 5 : hits < 4 ? 15 : hits < 5 ? 35 : 60;
}

const ABILITY = { str: 'Strength', dex: 'Dexterity', finesse: 'Strength or Dexterity' };
export const weaponText = id => `${WEAPONS[id].dice} ${WEAPONS[id].type}, uses ${ABILITY[WEAPONS[id].ability]}`;

/** Gear as fights use it, whatever is stored. */
export function gearOf(gear) {
  const step = key => Math.min(UPGRADES[key].prices.length, Math.max(0, Number(gear?.[key]) || 0));
  return { edge: step('edge'), armor: step('armor'), weapons: (Array.isArray(gear?.weapons) ? gear.weapons : []).filter(id => weaponPrice(id) !== null) };
}

/**
 * Buys one thing: { kind: 'potion'|'weapon'|'edge'|'armor'|'raise', id?, characterId? }.
 * Returns { gold, items, gear, raised?, said } or { error }.
 */
export function buy(stash, party, order = {}) {
  const { gold, items, gear } = stash;
  const pay = (price, change) => (gold < price ? { error: `That costs ${price} gold. You have ${gold}.` } : { gold: gold - price, items, gear, ...change });
  if (order.kind === 'potion') {
    if (!Object.hasOwn(POTIONS, order.id)) return { error: 'The shop does not sell that.' };
    const have = items[order.id] ?? 0;
    if (have >= MOST_POTIONS) return { error: `You can't carry more than ${MOST_POTIONS}.` };
    return pay(POTIONS[order.id].price, { items: { ...items, [order.id]: have + 1 }, said: `${POTIONS[order.id].name} packed.` });
  }
  const who = party.find(c => c.id === order.characterId);
  if (!who) return { error: 'Pick who it is for.' };
  const own = gearOf(gear[who.id]);
  const wear = change => ({ gear: { ...gear, [who.id]: { ...own, ...change } } });
  if (order.kind === 'raise') return who.hp > 0 ? { error: `${who.name} is alive.` } : pay(RAISE_PRICE, { raised: who.id, said: `${who.name} opens their eyes.` });
  if (order.kind === 'weapon') {
    const price = weaponPrice(order.id);
    if (price === null) return { error: 'The shop does not sell that.' };
    if (own.weapons.includes(order.id)) return { error: `${who.name} already has one.` };
    return pay(price, { ...wear({ weapons: [...own.weapons, order.id] }), said: `${who.name} has a new ${WEAPONS[order.id].name.toLowerCase()}.` });
  }
  if (!Object.hasOwn(UPGRADES, order.kind)) return { error: 'The shop does not sell that.' };
  const price = UPGRADES[order.kind].prices[own[order.kind]];
  if (!price) return { error: `${who.name} already has the best there is.` };
  return pay(price, { ...wear({ [order.kind]: own[order.kind] + 1 }), said: `${who.name}: ${UPGRADES[order.kind].name.toLowerCase()}, +${own[order.kind] + 1}.` });
}
