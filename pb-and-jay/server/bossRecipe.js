// What a player-made boss is allowed to be. A boss is stored as this small recipe and
// nothing else; src/data/bossForge.js turns it into something the battle can run.
// Shared by the server (to check what comes in) and the browser (to build the form).

export const LOOKS = {
  body: { coat: 'Long coat', armour: 'Plate armour', robe: 'Drifting robe', beast: 'Beast' },
  head: { skull: 'Skull', demon: 'Demon', hood: 'Empty hood', raven: 'Raven', wolf: 'Wolf', helm: 'Helm', flame: 'Living flame', rex: 'Dinosaur' },
  colour: { navy: 'Navy', red: 'Crimson', green: 'Moss', purple: 'Violet', black: 'Ink', white: 'Ash' },
  scene: { platform: 'Night station', forest: 'Dead forest', crypt: 'Crypt', factory: 'Old factory', swamp: 'Swamp', canyon: 'Canyon', city: 'Dead city', carriage: 'Train carriage' },
};

// The guard halves all damage until it is broken. `weak` lists the damage types that break it.
// With `light`, weapons need to be light instead of having the right type. Two-handed weapons
// are too slow to break any guard, so the biggest weapon never solves the fight by accident.
export const GUARDS = {
  lantern: { name: 'Lantern', weak: ['bludgeoning', 'cold', 'thunder'], hint: 'Crushing weapons, cold, thunder' },
  mirror: { name: 'Mirror', weak: ['bludgeoning', 'acid', 'thunder'], hint: 'Crushing weapons, acid, thunder' },
  heart: { name: 'Thorn heart', weak: ['slashing', 'fire', 'necrotic'], hint: 'One-handed blades, fire, necrotic' },
  eye: { name: 'Watching eye', weak: ['radiant', 'lightning'], light: true, hint: 'Light weapons, radiant, lightning' },
};

export const STYLES = {
  patient: { name: 'Patient', text: 'A blow, a wave, then the big one. Starts bluffing at half health.' },
  brute: { name: 'Brute', text: 'Hits, hits again, then the big one. Never bluffs.' },
  liar: { name: 'Liar', text: 'Bluffs from the very first round.' },
  storm: { name: 'Storm', text: 'Wave after wave. Dodging matters most.' },
};

export const CRUELTY = {
  hard: { name: 'Hard', text: 'Perfect play wins a little under half the time.', winRate: 0.45 },
  cruel: { name: 'Cruel', text: 'Perfect play wins about one in three.', winRate: 0.32 },
  nightmare: { name: 'Nightmare', text: 'Perfect play wins about one in six.', winRate: 0.17 },
};

export const STRIKE_TYPES = ['slashing', 'piercing', 'bludgeoning'];
export const BLAST_TYPES = ['fire', 'cold', 'lightning', 'thunder', 'poison', 'acid', 'necrotic', 'radiant', 'psychic', 'force'];
export const WORDS = { it: 'It', he: 'He', she: 'She' };

export const LIMITS = { name: 28, intro: 140, move: 24, bossesPerPlayer: 20 };

// The story ride (src/data/bossStory.js): how many stops it has, and the ways it can end.
export const STORY_STOPS = 7;
export const ENDINGS = ['wear', 'leave'];

export const BLANK_RECIPE = {
  name: '', intro: '', words: 'it',
  body: 'robe', head: 'skull', colour: 'purple', scene: 'crypt',
  guard: 'mirror', style: 'patient', cruelty: 'hard',
  strike: { name: 'Claw', type: 'slashing' },
  wave: { name: 'Grave Wind', type: 'necrotic' },
  big: { name: 'The End', type: 'force' },
};

// Drops control characters and invisible direction marks, squeezes spaces, trims to length.
const line = (value, max) => (typeof value === 'string' ? [...value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()].slice(0, max).join('').trim() : '');

/** Returns { recipe } holding only known fields, or { error } in words a player can act on. */
export function cleanRecipe(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'That boss could not be read.' };
  const recipe = { name: line(raw.name, LIMITS.name), intro: line(raw.intro, LIMITS.intro) };
  if (!recipe.name) return { error: 'Your boss needs a name.' };
  const choices = { ...LOOKS, guard: GUARDS, style: STYLES, cruelty: CRUELTY, words: WORDS };
  for (const [key, allowed] of Object.entries(choices)) {
    if (typeof raw[key] !== 'string' || !Object.hasOwn(allowed, raw[key])) return { error: `Pick a ${key} from the list.` };
    recipe[key] = raw[key];
  }
  for (const [key, types] of [['strike', STRIKE_TYPES], ['wave', BLAST_TYPES], ['big', BLAST_TYPES]]) {
    const name = line(raw[key]?.name, LIMITS.move);
    if (!name) return { error: 'Every attack needs a name.' };
    if (!types.includes(raw[key].type)) return { error: `Pick a damage type for ${name}.` };
    recipe[key] = { name, type: raw[key].type };
  }
  return { recipe };
}
