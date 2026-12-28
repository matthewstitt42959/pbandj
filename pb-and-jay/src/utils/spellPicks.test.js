import { describe, it, expect } from 'vitest';
import { SPELLS } from '../../server/spellData';
import { allowance, learnable, pickForMe, picksLeft, tally, spellUse } from './spellPicks';

describe('picking spells', () => {
  it('fills every caster up to what they may know, with at least one spell for a fight', () => {
    for (const cls of ['Wizard', 'Cleric', 'Bard', 'Druid', 'Sorcerer', 'Warlock', 'Summoner', 'Tinker', 'Paladin', 'Ranger']) {
      for (const level of [1, 2, 5, 9]) {
        const may = allowance(cls, level);
        const pool = learnable(cls, level, SPELLS);
        const all = pickForMe({ class: cls, level }, [], SPELLS);
        const cantrips = Math.min(may.cantrips, pool.filter(s => s.level === 0).length);
        const spells = Math.min(may.spells, pool.filter(s => s.level > 0).length);
        expect([cls, level, tally(all, SPELLS)]).toEqual([cls, level, { cantrips, spells }]);
        expect(new Set(all.map(s => s.name)).size).toBe(all.length);
        if (pool.some(s => spellUse(s) === 'fight') && all.length) expect(all.some(s => spellUse(s) === 'fight')).toBe(true);
      }
    }
  });

  it('keeps what was chosen, even as plain names, and mixes in something for the story', () => {
    const all = pickForMe({ class: 'Summoner', level: 2 }, ['Rift Lance', 'Tether', 'Root Snare'], SPELLS);
    expect(all.slice(0, 3)).toEqual(['Rift Lance', 'Tether', 'Root Snare']);
    expect(all.map(s => s.name ?? s)).toContain('Call Lesser');
    const wizard = pickForMe({ class: 'Wizard', level: 2 }, [], SPELLS).filter(s => s.level > 0);
    expect(wizard.map(spellUse).sort()).toEqual(['fight', 'fight', 'story']);
  });

  it('gives a healer a heal', () => {
    for (const cls of ['Cleric', 'Druid', 'Bard']) expect(pickForMe({ class: cls, level: 2 }, [], SPELLS).map(s => s.name)).toContain('Mend Flesh');
    expect(spellUse(SPELLS.find(s => s.name === 'Mend Flesh'))).toBe('fight');
  });

  it('knows who has nothing to pick', () => {
    expect(picksLeft({ class: 'Rogue', level: 3, spells: [] })).toBe(0);
    expect(picksLeft({ class: 'Wizard', level: 2, spells: [] })).toBe(5);
    expect(pickForMe({ class: 'Rogue', level: 3 }, [], SPELLS)).toEqual([]);
  });
});
