// Real D&D sea monsters for campaign fights: armour, hit points, attacks and traits are the
// official ones and are never scaled to the party. fight.js plays them.
//
// This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards
// of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document.
// The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License
// available at https://creativecommons.org/licenses/by/4.0/legalcode.
//
// `attacks` is what it does each turn. `grab` = escape DC; a grabbed hero is restrained.
// `packTactics` and `bloodFrenzy` give advantage, as in the rules. `burst` is a recharging save attack.
// Rules that depend on exact distances (the merrow's pull, the turtle's tail) are left out.
const phys = ['bludgeoning', 'piercing', 'slashing'];

export const SEA_MONSTERS = {
  sahuagin: {
    name: 'Sahuagin', plural: 'Sahuagin', cr: '1/2', ac: 12, hp: 22, mods: { str: 1, dex: 0, con: 1, int: 1, wis: 1, cha: -1 }, art: 'fishman', most: 8,
    bloodFrenzy: true,
    attacks: [{ name: 'Bite', hit: 3, dice: '1d4+1', type: 'piercing' }, { name: 'Spear', hit: 3, dice: '1d8+1', type: 'piercing' }],
    look: 'Shark-toothed raiders. They smell blood, and they get worse when they do.',
    intro: 'Heads break the surface without a ripple. Black eyes. Too many teeth. They brought spears.',
    prose: { hit: ['{m} drives in low at {t}.', '{m} comes up out of the foam, jaws first, at {t}.'], miss: ['{m} lunges at {t} and finds water.', '{t} knocks the spear of {m} wide.'] },
  },
  reefShark: {
    name: 'Reef Shark', plural: 'Reef Sharks', cr: '1/2', ac: 12, hp: 22, mods: { str: 2, dex: 1, con: 1, int: -5, wis: 0, cha: -3 }, art: 'shark', most: 8,
    packTactics: true,
    attacks: [{ name: 'Bite', hit: 4, dice: '1d8+2', type: 'piercing' }],
    look: 'Alone it is only a shark. Two of them hunt together.',
    intro: 'A fin. It turns, slow and patient, and comes back the other way.',
    prose: { hit: ['{m} rolls and bites down on {t}.', 'The water jerks. {m} has hold of {t}, then lets go.'], miss: ['{m} sweeps past {t}, close enough to feel.', '{t} kicks hard and {m} veers off.'] },
  },
  giantOctopus: {
    name: 'Giant Octopus', plural: 'Giant Octopuses', cr: '1', ac: 11, hp: 52, mods: { str: 3, dex: 1, con: 1, int: -3, wis: 0, cha: -3 }, art: 'octopus', most: 4,
    ink: true,
    attacks: [{ name: 'Tentacles', hit: 5, dice: '2d6+3', type: 'bludgeoning', grab: 16 }],
    look: 'Grabs one of you and squeezes until someone breaks its grip. Hurt it badly and it vanishes in ink.',
    intro: 'Something the colour of the bottom unfolds. An arm comes over the edge. Then another. Then you stop counting.',
    prose: { hit: ['An arm as thick as a mast wraps around {t}.', '{m} drags {t} under and squeezes.'], miss: ['An arm slams down where {t} was.', '{t} slips out of the coil before it closes.'], ink: '{m} goes white, then black. Ink swallows the water. You cannot see it. It can see you.' },
  },
  hunterShark: {
    name: 'Hunter Shark', plural: 'Hunter Sharks', cr: '2', ac: 12, hp: 45, mods: { str: 4, dex: 1, con: 2, int: -5, wis: 0, cha: -3 }, art: 'shark', most: 4,
    bloodFrenzy: true,
    attacks: [{ name: 'Bite', hit: 6, dice: '2d8+4', type: 'piercing' }],
    look: 'One bite at a time. The first blood makes every bite after it surer.',
    intro: 'The gulls stop. The shape under you is longer than the boat.',
    prose: { hit: ['{m} hits {t} from below like a truck.', '{m} shakes {t} once, hard.'], miss: ['Jaws snap shut a hand away from {t}.', '{m} breaches, misses {t}, and is gone again.'] },
  },
  merrow: {
    name: 'Merrow', plural: 'Merrow', cr: '2', ac: 13, hp: 45, mods: { str: 4, dex: 0, con: 2, int: -1, wis: 0, cha: -1 }, art: 'fishman', most: 4,
    attacks: [{ name: 'Bite', hit: 6, dice: '1d8+4', type: 'piercing' }, { name: 'Harpoon', hit: 6, dice: '2d6+4', type: 'piercing' }],
    look: 'Eel-tailed and cruel. It attacks twice every turn.',
    intro: 'It wears an anchor chain like a necklace. It grins at you, and tests the point of its harpoon.',
    prose: { hit: ['{m} laughs and goes for {t}.', '{m} hauls itself up to reach {t}.'], miss: ['{t} turns {m} aside.', '{m} overreaches, and {t} is not there.'] },
  },
  plesiosaurus: {
    name: 'Plesiosaurus', plural: 'Plesiosaurs', cr: '2', ac: 13, hp: 68, mods: { str: 4, dex: 2, con: 3, int: -4, wis: 1, cha: -3 }, art: 'plesiosaur', most: 3,
    attacks: [{ name: 'Bite', hit: 6, dice: '3d6+4', type: 'piercing' }],
    look: 'A long neck and a longer patience. Tough, and one bad bite each turn.',
    intro: 'A neck rises out of the water. And keeps rising.',
    prose: { hit: ['The long neck whips around and {m} clamps down on {t}.', '{m} plucks {t} off their feet and drops them.'], miss: ['The head comes down like a hammer. {t} rolls clear.', '{m} strikes at {t} and bites timber.'] },
  },
  killerWhale: {
    name: 'Killer Whale', plural: 'Killer Whales', cr: '3', ac: 12, hp: 90, mods: { str: 4, dex: 0, con: 1, int: -4, wis: 1, cha: -2 }, art: 'whale', most: 3,
    attacks: [{ name: 'Bite', hit: 6, dice: '5d6+4', type: 'piercing' }],
    look: 'One bite can drop a new adventurer outright.',
    intro: 'Black and white and very, very big. It is not lost. It chose you.',
    prose: { hit: ['{m} takes {t} the way it takes seals.', '{m} surges up and closes its jaws on {t}.'], miss: ['The wave of its passing knocks {t} flat, but the teeth miss.', '{m} snaps, and {t} is just out of reach.'] },
  },
  giantShark: {
    name: 'Giant Shark', plural: 'Giant Sharks', cr: '5', ac: 13, hp: 126, mods: { str: 6, dex: 0, con: 5, int: -5, wis: 0, cha: -3 }, art: 'shark', most: 3,
    bloodFrenzy: true,
    attacks: [{ name: 'Bite', hit: 9, dice: '3d10+6', type: 'piercing' }],
    look: 'Old, scarred, and it hardly ever misses anyone who is bleeding.',
    intro: 'There are harpoons in its back from before you were born.',
    prose: { hit: ['{m} opens and the sea goes in, and {t} with it.', '{m} bites {t} and does not slow down.'], miss: ['{t} shoves off its snout and lives.', '{m} takes the railing instead of {t}.'] },
  },
  waterElemental: {
    name: 'Water Elemental', plural: 'Water Elementals', cr: '5', ac: 14, hp: 114, mods: { str: 4, dex: 2, con: 4, int: -3, wis: 0, cha: -1 }, art: 'elemental', most: 3,
    resist: ['acid'], resistWeapons: phys, immune: ['poison'], noGrab: true,
    attacks: [{ name: 'Slam', hit: 7, dice: '2d8+4', type: 'bludgeoning' }, { name: 'Slam', hit: 7, dice: '2d8+4', type: 'bludgeoning' }],
    burst: { name: 'Whelm', recharge: 4, save: 'str', dc: 15, dice: '2d8+4', type: 'bludgeoning', targets: 2, grab: 14, text: '{m} falls over you like a wall and does not run off.' },
    look: 'The sea itself. Plain weapons do half damage. It can drown two of you at once.',
    intro: 'The tide goes out all at once. Then it stands up.',
    prose: { hit: ['A fist of black water knocks {t} sideways.', '{m} breaks over {t}.'], miss: ['{t} ducks and the wave goes over.', '{m} crashes down beside {t}.'] },
  },
  dragonTurtle: {
    name: 'Dragon Turtle', plural: 'Dragon Turtles', cr: '17', ac: 20, hp: 341, mods: { str: 7, dex: 0, con: 5, int: 0, wis: 1, cha: 1 }, saves: { dex: 6, con: 11, wis: 7 }, art: 'turtle', most: 2,
    resist: ['fire'],
    attacks: [{ name: 'Bite', hit: 13, dice: '3d12+7', type: 'piercing' }, { name: 'Claw', hit: 13, dice: '2d8+7', type: 'slashing' }, { name: 'Claw', hit: 13, dice: '2d8+7', type: 'slashing' }],
    burst: { name: 'Steam Breath', recharge: 5, save: 'con', dc: 18, dice: '15d6', type: 'fire', targets: 3, text: '{m} breathes out, and the air boils.' },
    look: 'You took it for an island. Only for a party of legends.',
    intro: 'The island opens one eye.',
    prose: { hit: ['{m} brings its weight down on {t}.', '{m} turns, slow as a tide, and catches {t}.'], miss: ['{t} is too small and too quick for it.', '{m} carves a trench where {t} stood.'] },
  },
};
