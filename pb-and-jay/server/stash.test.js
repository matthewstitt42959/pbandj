// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SEEK_TRADER } from '../src/data/shop';
import { lootFor, questFrom, settle, stashForDM, traderAfter } from './stash';

const won = (extra = {}) => ({ status: 'won', round: 3, beats: [{ by: null, lines: ['Down.'] }], units: { a: { kind: 'hero' }, m1: { kind: 'monster', def: 'skeleton' }, m2: { kind: 'monster', def: 'skeleton' } }, bag: { potion: 1 }, ...extra });
const stash = { gold: 10, items: { potion: 2 }, gear: {}, quest: { title: 'Bones', text: 'x', goal: 'y', need: 2, have: 1, reward: 60 } };

describe('the stash', () => {
  it('pays for a win, counts the quest, and keeps what was drunk', () => {
    const state = won();
    const books = settle(stash, state, () => 0.5);
    expect(books).toMatchObject({ items: { potion: 1 }, gold: { increment: 15 }, quest: { have: 2 } });
    expect(state.beats.at(-1).lines).toEqual(['💰 The party finds 15 gold.', '📜 Bones: 2 of 2 fights won. Turn it in to get paid.']);
    expect(settle({ ...stash, quest: { ...stash.quest, have: 2 } }, won(), () => 0.5).quest.have).toBe(2); // never past the end
    expect(settle(stash, won(), () => 0.1).items.potion).toBe(2); // found one
  });

  it('pays nothing for a loss or a turn, but potions stay drunk', () => {
    for (const status of ['lost', 'active']) expect(settle(stash, won({ status }))).toEqual({ items: { potion: 1 } });
    expect(settle(null, won())).toBeNull();
  });

  it('pays more for worse things', () => {
    const one = def => lootFor({ units: { m1: { kind: 'monster', def } } }, () => 0.5).gold;
    expect(one('ogre')).toBeGreaterThan(one('wolf'));
  });

  it('makes a playable quest out of whatever the AI says', () => {
    const party = [{ level: 1 }, { level: 1 }];
    expect(questFrom('Sure! {"title":"Salt Bell","text":"The mayor asks.","goal":"Ring it.","size":2}', party)).toEqual({ title: 'Salt Bell', text: 'The mayor asks.', goal: 'Ring it.', need: 2, have: 0, reward: 60 });
    for (const raw of ['', 'no', '{"title":5}', '{bad json}']) {
      const q = questFrom(raw, party);
      expect(q.title && q.goal).toBeTruthy();
      expect(q.need).toBeGreaterThan(0);
    }
    expect(questFrom('{"title":"A","goal":"B","size":900}', party).need).toBeLessThan(4);
  });

  it('always finds a trader for whoever goes looking', () => {
    const looking = [{ author: 'DM', content: 'x' }, { author: 'Redd', content: SEEK_TRADER }, { author: 'Elara', content: 'Lead on.' }];
    expect(traderAfter({}, looking)).toBe('A trader');
    expect(traderAfter({ trader: 'Marrow' }, looking)).toBe('Marrow');
    expect(traderAfter({ fight: {}, trader: null }, looking)).toBeNull();
    expect(traderAfter({}, [...looking, { author: 'DM', content: 'y' }])).toBeUndefined();
  });

  it('tells the Dungeon Master the score', () => {
    expect(stashForDM(stash)).toMatch(/10 gold and carries 2 Healing Potion[\s\S]*Bones[\s\S]*1 of 2/);
    expect(stashForDM(null)).toBe('');
  });
});
