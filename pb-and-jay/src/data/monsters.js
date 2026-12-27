// Every monster a campaign fight can use, and the places a fight can happen.
import { LAND_MONSTERS } from './landMonsters.js';
import { SEA_MONSTERS } from './seaMonsters.js';

export const MONSTERS = {
  ...LAND_MONSTERS,
  ...Object.fromEntries(Object.entries(SEA_MONSTERS).map(([id, def]) => [id, { ...def, sea: true }])),
};

/** Backdrops, by the picture each one uses. */
export const PLACES = { forest: 'forest', city: 'city', factory: 'factory', swamp: 'swamp', canyon: 'canyon', underground: 'crypt', water: 'ocean' };

export const XP = { '1/8': 25, '1/4': 50, '1/2': 100, 1: 200, 2: 450, 3: 700, 5: 1800, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 17: 18000 };
const DEADLY = [0, 100, 200, 400, 500, 1100, 1400, 1700, 2100, 2400, 2800, 3600, 4500, 5100, 5700, 6400, 7200, 8800, 9500, 10900, 12700];

/** True for something too small to trouble this party. */
export function beneath(characters, id) {
  const weakest = fitting(characters).at(-1);
  return Boolean(weakest) && XP[MONSTERS[id].cr] < XP[MONSTERS[weakest].cr];
}

/** What this party has some chance against, by the rulebook's "deadly encounter" budget, toughest first. */
export function fitting(characters) {
  const budget = characters.reduce((sum, c) => sum + DEADLY[Math.min(20, Math.max(1, c.level ?? 1))], 0) * 1.8;
  const most = Math.max(...characters.map(c => c.level ?? 1), 1);
  return Object.keys(MONSTERS).filter(id => XP[MONSTERS[id].cr] <= budget && (XP[MONSTERS[id].cr] * MONSTERS[id].most >= budget / 12 || most < 3)).sort((a, b) => XP[MONSTERS[b].cr] - XP[MONSTERS[a].cr]);
}
