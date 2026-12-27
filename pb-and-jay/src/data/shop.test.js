import { describe, it, expect } from 'vitest';
import { createFight, current, options, takeTurn } from './fight';
import { MOST_POTIONS, RAISE_PRICE, buy, gearOf, weaponPrice } from './shop';

const party = [{ id: 'r', name: 'Redd', hp: 5, maxHp: 8 }, { id: 'e', name: 'Elara', hp: 0, maxHp: 6 }];
const stash = (extra = {}) => ({ gold: 100, items: {}, gear: {}, ...extra });
const hero = extra => ({ id: 'r', userId: 'me', name: 'Redd', class: 'fighter', level: 1, hp: 3, maxHp: 20, ac: 14, abilityScores: { str: 14, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, spells: [], ...extra });
const mid = () => 0.5;

describe('the shop', () => {
  it('sells potions, weapons, upgrades and second chances', () => {
    expect(buy(stash(), party, { kind: 'potion', id: 'potion' })).toMatchObject({ gold: 75, items: { potion: 1 } });
    expect(buy(stash(), party, { kind: 'weapon', id: 'mace', characterId: 'r' })).toMatchObject({ gold: 85, gear: { r: { weapons: ['mace'] } } });
    const once = buy(stash(), party, { kind: 'armor', characterId: 'r' });
    expect(once).toMatchObject({ gold: 0, gear: { r: { armor: 1, edge: 0 } } });
    expect(buy({ ...stash(), ...once, gold: 299 }, party, { kind: 'armor', characterId: 'r' }).error).toMatch(/300/);
    expect(buy(stash(), party, { kind: 'raise', characterId: 'e' })).toMatchObject({ gold: 100 - RAISE_PRICE, raised: 'e' });
  });

  it('refuses what makes no sense', () => {
    const no = (order, s = stash()) => expect(buy(s, party, order).error).toBeTruthy();
    no({});
    no({ kind: 'potion', id: 'constructor' });
    no({ kind: 'constructor', characterId: 'r' });
    no({ kind: 'weapon', id: 'fists', characterId: 'r' });
    no({ kind: 'weapon', id: 'mace', characterId: 'stranger' });
    no({ kind: 'raise', characterId: 'r' }); // alive
    no({ kind: 'potion', id: 'potion' }, stash({ gold: 24 }));
    no({ kind: 'potion', id: 'potion' }, stash({ items: { potion: MOST_POTIONS } }));
    no({ kind: 'edge', characterId: 'r' }, stash({ gold: 9999, gear: { r: { edge: 3 } } }));
    no({ kind: 'weapon', id: 'mace', characterId: 'r' }, stash({ gear: { r: { weapons: ['mace'] } } }));
    expect(weaponPrice('toString')).toBeNull();
    expect(gearOf({ edge: 99, armor: -4, weapons: ['nope'] })).toEqual({ edge: 3, armor: 0, weapons: [] });
  });

  it('makes a difference in a fight', () => {
    const plain = createFight({ characters: [hero()], monster: 'zombie', rested: false }, mid);
    const geared = createFight({ characters: [hero({ gear: { edge: 2, armor: 1, weapons: ['warhammer'] } })], monster: 'zombie', rested: false }, mid);
    expect(geared.units.r.ac).toBe(plain.units.r.ac + 1);
    expect(options(geared).actions.some(a => a.id === 'warhammer')).toBe(true);
    const hurt = s => 22 - takeTurn(s, { action: { type: 'attack', id: 'longsword', target: 'm1' } }, mid).units.m1.hp;
    expect(hurt(geared)).toBe(hurt(plain) + 2);
  });

  it('lets a potion be drunk once', () => {
    const s = createFight({ characters: [hero()], monster: 'zombie', rested: false, bag: { potion: 1 } }, mid);
    expect(current(s).id).toBe('r');
    const drunk = takeTurn(s, { action: { type: 'potion', id: 'potion', target: 'r' } }, () => 0.01); // the zombie misses
    expect(drunk.units.r.hp).toBeGreaterThan(3);
    expect(drunk.bag).toEqual({ potion: 0 });
    expect(options(drunk).actions.some(a => a.type === 'potion')).toBe(false);
    expect(takeTurn(drunk, { action: { type: 'potion', id: 'potion', target: 'r' } }, mid).error).toBeTruthy();
  });
});
