// Spells that change a fight without rolling damage or healing: holding monsters still, shielding a
// friend, blessings, curses and things that keep hurting. toBattleSpell() finds them here by name.
//
// `foe`: works on monsters. Whoever fails `save` gets the marks below, on up to `most` of them.
//   lose = it loses its turns; open = attacks against it have advantage; clumsy = its own attacks have
//   disadvantage; weak = its weapons do half damage; doom = extra dice when the caster hits it.
//   again = it saves again after each of its turns; wakes = damage ends it; gas = it saves at the start of
//   each turn instead; pool = no save, puts that much HP to sleep; hits = needs a spell attack, no save.
// `friend`: works on the party (`self` only the caster, `most` = up to that many).
//   ac, acLeast, acBase, toHit, haste, temp, tempEach, unseen, breaks, once, braced, images, crossed, last, aimed.
// `zone` hurts monsters at the start of their turns; `blade` attacks every turn after the caster does.
// `conc` = concentration: one at a time, and getting hurt can end it.
// `rounds` = how many of the bearer's own turns it lasts. `auto` = the game casts it when it would help.
export const SPELL_EFFECTS = {
  'Root Snare': { foe: { most: 3, save: 'str', open: true, clumsy: true, again: true }, conc: true, note: 'rooted', text: 'Roots up to 3 monsters. Easier to hit, and they miss more.' },
  'One Word': { foe: { most: 1, save: 'wis', lose: true, rounds: 1, not: 'undead' }, note: 'obeying', text: 'It loses its next turn.' },
  'Fit of Giggles': { foe: { most: 1, save: 'wis', lose: true, open: true, again: true, not: 'undead' }, conc: true, note: 'laughing', text: 'It laughs too hard to fight until it shakes it off.' },
  Lockstep: { foe: { most: 1, save: 'wis', lose: true, open: true, again: true, only: 'humanoid' }, conc: true, note: 'frozen', text: 'Freezes one person-like enemy until it shakes it off.' },
  Deadlock: { foe: { most: 1, save: 'wis', lose: true, open: true, again: true, not: 'undead' }, conc: true, note: 'frozen', text: 'Freezes one monster until it shakes it off.' },
  'Deep Still': { foe: { most: 9, pool: '5d8', lose: true, open: true, wakes: true, not: 'undead' }, note: 'asleep', text: 'Puts 5d8 HP of monsters to sleep, weakest first. Damage wakes them.' },
  Kaleidoscope: { foe: { most: 4, save: 'wis', lose: true, open: true, wakes: true, not: 'undead' }, conc: true, note: 'dazzled', text: 'Up to 4 monsters stand and stare until something hurts them.' },
  'Cold Sweat': { foe: { most: 4, save: 'wis', lose: true, again: true }, conc: true, note: 'terrified', text: 'Up to 4 monsters run instead of fighting until they calm down.' },
  'Static Mind': { foe: { most: 3, save: 'wis', lose: true, odds: 0.5, again: true }, conc: true, note: 'confused', text: 'Up to 3 monsters lose about half their turns.' },
  Foulbank: { foe: { most: 4, save: 'con', gas: true, lose: true, not: 'undead' }, conc: true, note: 'in gas', text: 'Up to 4 monsters may lose each turn to retching.' },
  'Short Out the Senses': { foe: { most: 1, save: 'con', open: true, clumsy: true, again: true }, note: 'blind', text: 'Blinds it: easier to hit, and it misses more.' },
  Outline: { foe: { most: 4, save: 'dex', open: true }, conc: true, note: 'glowing', text: 'Up to 4 monsters glow. Attacks against them have advantage.' },
  Sap: { foe: { most: 1, hits: true, weak: true }, conc: true, note: 'sapped', text: 'On a hit, its weapons do half damage.' },
  'Mark the Doomed': { foe: { most: 1, save: 'wis', doom: '1d8' }, conc: true, note: 'cursed', text: 'Every hit you land on it does 1d8 more.' },

  'Second Skin': { friend: { most: 1, acBase: 13 }, note: 'shielded', text: 'Raises AC to 13 + Dexterity for the whole fight.' },
  Hidebound: { friend: { most: 1, acLeast: 16 }, conc: true, note: 'bark skin', text: 'AC becomes at least 16.' },
  Bolster: { friend: { most: 3, temp: 5 }, note: '', text: 'Up to 3 of you get 5 extra HP that is lost first.' },
  'Steel Nerve': { friend: { most: 1, tempEach: true }, conc: true, note: 'steady', text: 'A few extra HP at the start of every turn.' },
  'Bracing Ward': { friend: { self: true, braced: true, rounds: 1 }, note: 'braced', text: 'You take half damage from weapons and claws until your next turn.' },
  'Echo Split': { friend: { self: true, images: 3 }, note: 'doubles', text: '3 copies of you. Many hits will land on a copy instead.' },
  'Ward Against the Crossed': { friend: { most: 1, crossed: true }, conc: true, onlyVs: ['undead', 'outsider'], note: 'warded', text: 'The undead and things from Kimeria have disadvantage against them.' },
  Ghosted: { friend: { most: 1, unseen: true, breaks: true }, conc: true, note: 'unseen', text: 'Hard to hit until they attack, and that first attack has advantage.' },
  'Full Ghost': { friend: { most: 1, unseen: true }, conc: true, note: 'unseen', text: 'Hard to hit, and their attacks have advantage.' },
  'One Life Left': { friend: { most: 1, last: true }, note: 'one life left', text: 'The first time they would go down, they stay up with 1 HP.' },
  Rally: { friend: { most: 3, toHit: '1d4' }, conc: true, note: 'rallied', text: 'Up to 3 of you add 1d4 to every attack roll.' },
  'Fast Forward': { friend: { most: 1, ac: 2, haste: true }, conc: true, note: 'fast', text: '+2 AC and one more weapon attack every turn.' },
  'Focus Strike': { friend: { self: true, aimed: true }, conc: true, note: 'aiming', text: 'Your next attack has advantage.' },
  Snapward: { auto: true, note: '', text: '+5 AC. Goes up by itself when it would stop a hit, and uses a slot.' },

  'Shard Cloud': { zone: { most: 1, dice: '4d4', type: 'slashing' }, conc: true, note: 'in shards', text: '4d4 slashing to one monster at the start of each of its turns.' },
  'The Empty Between': { zone: { most: 3, dice: '2d6', type: 'cold' }, conc: true, note: 'in the dark', text: '2d6 cold to up to 3 monsters at the start of each of their turns.' },
  'Circle of Wardens': { zone: { most: 9, dice: '3d8', type: 'radiant', save: 'wis' }, conc: true, note: 'circled', text: '3d8 radiant to every monster on each of its turns, half if it saves.' },
  'Bound Blade': { blade: { name: 'spectral weapon', dice: '1d8' }, note: '', text: 'A floating weapon attacks after you, every turn.' },
  'The Reaching Hand': { blade: { name: 'giant hand', dice: '2d6' }, conc: true, note: '', text: 'A giant hand strikes after you, every turn.' },
};

const UNDEAD = ['skeleton', 'zombie'];
const PEOPLE = ['bandit', 'goblin', 'orc', 'thug', 'bugbear', 'banditCaptain', 'knight', 'veteran', 'sahuagin'];
const OUTSIDERS = ['waterElemental'];
export const kindOf = id => (UNDEAD.includes(id) ? 'undead' : PEOPLE.includes(id) ? 'humanoid' : OUTSIDERS.includes(id) ? 'outsider' : 'creature');
