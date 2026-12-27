import { describe, it, expect } from 'vitest';
import { sampleCharacter, tuneBossHp, winRate } from './bossTuning';
import { CLASSES } from './dnd2024';

// The promise of the mode: mashing attack loses, learning the fight gives you a real chance.
describe.each([1, 5, 10, 20])('difficulty at level %i', (level) => {
  it.each(CLASSES.map(c => c.id))('%s', (cls) => {
    const character = sampleCharacter(cls, level);
    const hp = tuneBossHp(character);
    const expert = winRate(character, 'expert', 300, hp, 99).wins;
    const naive = winRate(character, 'naive', 300, hp, 99).wins;
    expect(Math.max(expert, naive)).toBeGreaterThan(0.3);
    expect(Math.max(expert, naive)).toBeLessThan(0.62);
    if (level === 1) expect(naive).toBeLessThan(0.2);
  });
});

it('gives the same character the same boss every time', () => {
  const rogue = sampleCharacter('rogue', 3);
  expect(tuneBossHp(rogue)).toBe(tuneBossHp(rogue));
});
