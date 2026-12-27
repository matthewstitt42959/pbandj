import { describe, it, expect } from 'vitest';
import { LOOKS, cleanRecipe } from '../../server/bossRecipe';
import { ART } from '../components/bossBattle/art';
import { NEW_RIDE, STOPS, afterFight } from './bossStory';
import { approaches, sampleCharacter, tuneBossHp, winRate } from './bossTuning';

describe('the last line', () => {
  it('uses only choices the boss builder allows, and art that exists', () => {
    for (const { recipe } of STOPS.filter(s => s.recipe)) expect(cleanRecipe({ ...recipe, cruelty: 'hard' }).recipe).toEqual({ ...recipe, cruelty: 'hard' });
    for (const scene of Object.keys(LOOKS.scene)) expect(ART[scene]).toBeTruthy();
    for (const head of Object.keys(LOOKS.head)) expect(ART[`head-${head}`]).toBeTruthy();
  });
  it('leaves no unfilled words in what the player reads', () => {
    for (const { boss, arrive, after } of STOPS) {
      const words = [boss.intro, ...arrive, ...after, ...Object.values(boss.text), ...Object.values(boss.tells), ...Object.values(boss.notes)];
      for (const w of words) expect(w).toMatch(/^[^{}]+$/);
    }
    expect(new Set(STOPS.map(s => s.boss.id)).size).toBe(STOPS.length);
  });
  it('moves on only when a new stop is beaten', () => {
    let ride = afterFight(NEW_RIDE, 0, false);
    expect(ride).toMatchObject({ cleared: 0, losses: 1 });
    ride = afterFight(afterFight(ride, 0, true), 0, true);
    expect(ride).toMatchObject({ cleared: 1, losses: 1 });
  });
  it.each(STOPS.slice(0, 6).map((s, i) => [s.boss.name, s, i]))('%s can be beaten by thinking, not by mashing', (_name, { boss }) => {
    for (const cls of ['summoner', 'fighter']) {
      const hero = sampleCharacter(cls, 1);
      const hp = tuneBossHp(hero, boss);
      const rate = k => winRate(hero, k, 200, hp, 99, boss).wins;
      expect(Math.max(...approaches(hero).map(rate))).toBeGreaterThan(boss.winRate - 0.2);
      expect(rate('naive')).toBeLessThan(0.35);
    }
  });
});
