import { describe, it, expect } from 'vitest';
import { BLANK_RECIPE, LIMITS, cleanRecipe } from './bossRecipe';

const good = { ...BLANK_RECIPE, name: 'Old Marrow' };

describe('cleanRecipe', () => {
  it('accepts a finished recipe unchanged', () => {
    expect(cleanRecipe(good)).toEqual({ recipe: good });
  });
  it('keeps only fields it knows', () => {
    expect(cleanRecipe({ ...good, hp: 1, strike: { ...good.strike, damage: 99 } }).recipe).toEqual(good);
  });
  it('tidies and trims text', () => {
    const { recipe } = cleanRecipe({ ...good, name: `  Old\n\u202eMarrow  ${'x'.repeat(50)}` });
    expect(recipe.name.startsWith('Old Marrow x')).toBe(true);
    expect([...recipe.name].length).toBeLessThanOrEqual(LIMITS.name);
  });
  it.each([
    ['nothing', null], ['no name', { ...good, name: '   ' }], ['unknown guard', { ...good, guard: 'moon' }],
    ['inherited key', { ...good, body: 'constructor' }], ['array as key', { ...good, body: ['coat'] }],
    ['wrong damage type', { ...good, strike: { name: 'Claw', type: 'fire' } }], ['missing attack', { ...good, big: undefined }],
  ])('refuses %s', (_, raw) => {
    expect(cleanRecipe(raw).error).toBeTruthy();
  });
});
