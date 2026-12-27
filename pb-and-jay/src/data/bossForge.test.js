import { describe, it, expect } from 'vitest';
import { BLANK_RECIPE, CRUELTY, GUARDS, STYLES, cleanRecipe } from '../../server/bossRecipe';
import { act, createBattle, currentTell, itemInfo, legalActions } from './bossBattle';
import { forgeBoss, shuffleRecipe } from './bossForge';
import { sampleCharacter, seeded, tuneBossHp, winRate } from './bossTuning';

const make = change => forgeBoss({ ...BLANK_RECIPE, name: 'Old Marrow', ...change });
const always = face => () => (face - 0.5) / 20;
const fighter = sampleCharacter('fighter', 3);

function signalled(boss, weapons, items = ['flask', 'draught']) {
  const s = createBattle(fighter, { weapons, items }, always(10), { boss, bossHp: 400 });
  Object.assign(s.boss, { phase: 0, step: boss.phases[0].indexOf('express'), raised: 'signal', open: 0, reeling: false });
  s.hero.hp = s.hero.maxHp;
  return s;
}
const broke = s => s.events.some(e => e.kind === 'douse');

describe.each(Object.keys(GUARDS))('the %s guard', (guard) => {
  it('always breaks to its own thrown item', () => {
    const boss = make({ guard });
    expect(broke(act(signalled(boss, ['mace', 'longsword']), { type: 'item', id: 'flask' }, always(2)))).toBe(true);
    expect(itemInfo('flask', boss).name).not.toBe('');
  });
  it('never breaks to a two-handed weapon', () => {
    expect(broke(act(signalled(make({ guard }), ['greatsword', 'mace']), { type: 'attack', id: 'greatsword' }, always(15)))).toBe(false);
  });
});

it('breaks each guard with the right kind of weapon', () => {
  const swing = (guard, id) => broke(act(signalled(make({ guard }), [id]), { type: 'attack', id }, always(15)));
  expect([swing('mirror', 'mace'), swing('mirror', 'longsword')]).toEqual([true, false]);
  expect([swing('heart', 'longsword'), swing('heart', 'mace')]).toEqual([true, false]);
  expect([swing('eye', 'longsword'), swing('eye', 'mace')]).toEqual([false, false]);
  const ranger = createBattle(sampleCharacter('ranger', 3), { weapons: ['shortsword'] }, always(10), { boss: make({ guard: 'eye' }), bossHp: 400 });
  Object.assign(ranger.boss, { raised: 'signal', step: 3 });
  expect(broke(act(ranger, { type: 'attack', id: 'shortsword' }, always(15)))).toBe(true);
});

it('plays out every style to an end, with a hint every turn and no unfilled text', () => {
  for (const style of Object.keys(STYLES)) for (const words of ['it', 'he', 'she']) {
    const boss = make({ style, words, name: '{big} {he}', guard: 'heart' });
    const rng = seeded(4);
    let s = createBattle(fighter, { weapons: ['greatsword', 'longsword'], items: ['flask', 'draught'] }, rng, { boss, bossHp: 60 });
    const lines = [];
    for (let i = 0; s.status === 'player' && i < 200; i++) {
      expect(currentTell(s)).toBeTruthy();
      const legal = legalActions(s);
      s = act(s, legal[Math.floor(rng() * legal.length)], rng);
      lines.push(...s.events.map(e => e.text));
    }
    expect(s.status).not.toBe('player');
    // The only braces left are the ones in the boss's own name.
    expect(lines.join(' ').replaceAll('{big} {he}', '')).not.toMatch(/undefined|\{|\}/);
    expect(Object.keys(boss.notes).includes('trap')).toBe(style !== 'brute');
  }
});

it('shuffles into a valid recipe and keeps the player\'s words', () => {
  const rng = seeded(8);
  for (let i = 0; i < 30; i++) {
    const { recipe, error } = cleanRecipe(shuffleRecipe({ ...BLANK_RECIPE, name: 'Old Marrow' }, rng));
    expect(error).toBeUndefined();
    expect(recipe.name).toBe('Old Marrow');
  }
});

describe('fairness', () => {
  const cases = ['fighter', 'rogue', 'wizard', 'monk'].flatMap(cls => Object.keys(GUARDS).map(guard => [cls, guard]));
  it.each(cases)('%s against the %s: mashing loses, playing well has a chance', (cls, guard) => {
    const character = sampleCharacter(cls, 3);
    const boss = make({ guard, style: 'liar' });
    const hp = tuneBossHp(character, boss);
    expect(winRate(character, 'expert', 200, hp, 99, boss).wins).toBeGreaterThan(0.25);
    expect(winRate(character, 'naive', 200, hp, 99, boss).wins).toBeLessThan(0.35);
  });
  it('gets harder with cruelty', () => {
    const [hard, cruel, nightmare] = Object.keys(CRUELTY).map(cruelty => tuneBossHp(fighter, make({ cruelty })));
    expect(cruel).toBeGreaterThan(hard);
    expect(nightmare).toBeGreaterThan(cruel);
  });
});
