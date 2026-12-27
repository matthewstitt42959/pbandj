// Real D&D monsters for fights on land. Same rules and same source as seaMonsters.js (SRD 5.1, CC BY 4.0).
//
// Extra traits, all from the rules: `prone` = a hit knocks you down on a failed Strength save;
// `poison` = extra damage with a Constitution save; `regen` = heals each turn unless burned;
// `fortitude` = a zombie may refuse to die; `relentless` = a boar shrugs off one small killing blow;
// `spread` = its two attacks must hit different people. `kind` picks how its attacks are described.
// Left out because they depend on exact distances or timing: charges, thrown weapons, parry, webs, and a troll
// getting up again after it drops.
const PROSE = {
  beast: { hit: ['{m} is on {t} before anyone can shout.', '{m} goes low, then up, at {t}.', '{t} gets an arm in the way. {m} takes it.'], miss: ['{m} snaps at {t} and gets a mouthful of coat.', '{t} throws themself sideways and {m} goes past.', '{m} lunges short of {t}, and circles.'] },
  human: { hit: ['{m} fights ugly, and {t} pays for it.', '{m} finds the gap in {t}\'s guard.', '{m} comes at {t} without a word.'], miss: ['{t} knocks the blow from {m} aside.', '{m} swings where {t} was a second ago.', '{m} and {t} trade steel. Nobody bleeds.'] },
  dead: { hit: ['{m} does not slow down, does not blink, and reaches {t}.', 'Cold hands. {m} has {t}.', '{m} walks straight through the pain it should be feeling, at {t}.'], miss: ['{m} claws at {t} and catches only air.', '{t} shoves {m} back. It comes on again.', 'Something in {m} snaps as it misses {t}. It does not notice.'] },
  huge: { hit: ['{m} brings it down on {t} like a falling wall.', 'The ground jumps. {t} was too close to {m}.', '{m} swats {t} the way you would swat a fly.'], miss: ['{m} leaves a crater beside {t}.', '{t} dives between its legs. {m} roars.', 'Too slow. {m} smashes the place where {t} stood.'] },
};
const human = PROSE.human, beast = PROSE.beast, dead = PROSE.dead, huge = PROSE.huge;
const m = (str, dex, con, int, wis, cha) => ({ str, dex, con, int, wis, cha });

export const LAND_MONSTERS = {
  bandit: { name: 'Bandit', plural: 'Bandits', cr: '1/8', ac: 12, hp: 11, mods: m(0, 1, 1, 0, 0, 0), body: ['coat', 'black', 'hood'], most: 8, prose: human,
    attacks: [{ name: 'Scimitar', hit: 3, dice: '1d6+1', type: 'slashing' }], look: 'Desperate people with blades. Weak alone, dangerous in numbers.', intro: 'They step out one at a time, so you can count them. That is the point.' },
  giantRat: { name: 'Giant Rat', plural: 'Giant Rats', cr: '1/8', ac: 12, hp: 7, mods: m(-2, 2, 0, -4, 0, -3), art: 'rat', most: 8, packTactics: true, prose: beast,
    attacks: [{ name: 'Bite', hit: 4, dice: '1d4+2', type: 'piercing' }], look: 'Small, quick, and never alone.', intro: 'Scratching in the walls. Then the walls stop holding them.' },
  goblin: { name: 'Goblin', plural: 'Goblins', cr: '1/4', ac: 15, hp: 7, mods: m(-1, 2, 0, 0, -1, -1), body: ['coat', 'green', 'demon'], most: 8, prose: human,
    attacks: [{ name: 'Scimitar', hit: 4, dice: '1d6+2', type: 'slashing' }], look: 'Hard to hit, easy to kill.', intro: 'A giggle, off to the left. Another, behind you.' },
  skeleton: { name: 'Skeleton', plural: 'Skeletons', cr: '1/4', ac: 13, hp: 13, mods: m(0, 2, 2, -2, -1, -3), body: ['armour', 'black', 'skull'], most: 8, immune: ['poison'], vulnerable: ['bludgeoning'], prose: dead,
    attacks: [{ name: 'Shortsword', hit: 4, dice: '1d6+2', type: 'piercing' }], look: 'Blunt weapons (clubs, hammers, slings) do double damage to it.', intro: 'The bones sit up. They remember how to hold a sword.' },
  zombie: { name: 'Zombie', plural: 'Zombies', cr: '1/4', ac: 8, hp: 22, mods: m(1, -2, 3, -4, -2, -3), saves: { wis: 0 }, body: ['coat', 'green', 'hood'], most: 8, immune: ['poison'], fortitude: true, prose: dead,
    attacks: [{ name: 'Slam', hit: 3, dice: '1d6+1', type: 'bludgeoning' }], look: 'Slow and easy to hit. Often refuses to stay down.', intro: 'It is still wearing a name tag. It does not look up until it smells you.' },
  wolf: { name: 'Wolf', plural: 'Wolves', cr: '1/4', ac: 13, hp: 11, mods: m(1, 2, 1, -4, 1, -2), art: 'wolf', most: 8, packTactics: true, prose: beast,
    attacks: [{ name: 'Bite', hit: 4, dice: '2d4+2', type: 'piercing', prone: 11 }], look: 'They pull you down, then all of them bite.', intro: 'No howl. The howl is for later. Just eyes, low to the ground.' },
  orc: { name: 'Orc', plural: 'Orcs', cr: '1/2', ac: 13, hp: 15, mods: m(3, 1, 3, -2, 0, 0), body: ['armour', 'green', 'demon'], most: 6, prose: human,
    attacks: [{ name: 'Greataxe', hit: 5, dice: '1d12+3', type: 'slashing' }], look: 'One good swing can drop a new adventurer.', intro: 'It does not threaten you. It just picks up the axe and starts walking.' },
  thug: { name: 'Thug', plural: 'Thugs', cr: '1/2', ac: 11, hp: 32, mods: m(2, 0, 2, 0, 0, 0), body: ['coat', 'navy', 'hood'], most: 6, packTactics: true, prose: human,
    attacks: [{ name: 'Mace', hit: 4, dice: '1d6+2', type: 'bludgeoning' }, { name: 'Mace', hit: 4, dice: '1d6+2', type: 'bludgeoning' }], look: 'Hits twice, and gangs up.', intro: 'The biggest one cracks their neck. "Wrong road," they say.' },
  direWolf: { name: 'Dire Wolf', plural: 'Dire Wolves', cr: '1', ac: 14, hp: 37, mods: m(3, 2, 2, -4, 1, -2), art: 'wolf', most: 5, packTactics: true, prose: beast,
    attacks: [{ name: 'Bite', hit: 5, dice: '2d6+3', type: 'piercing', prone: 13 }], look: 'A wolf the size of a horse.', intro: 'You see the breath first, white in the dark, at the height of your own face.' },
  brownBear: { name: 'Brown Bear', plural: 'Brown Bears', cr: '1', ac: 11, hp: 34, mods: m(4, 0, 3, -4, 1, -2), art: 'bear', most: 4, prose: beast,
    attacks: [{ name: 'Bite', hit: 5, dice: '1d8+4', type: 'piercing' }, { name: 'Claws', hit: 5, dice: '2d6+4', type: 'slashing' }], look: 'Two heavy attacks every turn.', intro: 'It stands up. And up.' },
  giantSpider: { name: 'Giant Spider', plural: 'Giant Spiders', cr: '1', ac: 14, hp: 26, mods: m(2, 3, 1, -4, 0, -3), art: 'spider', most: 4, prose: beast,
    attacks: [{ name: 'Bite', hit: 5, dice: '1d8+3', type: 'piercing', poison: { dc: 11, dice: '2d8', half: true } }], look: 'The bite is bad. The poison is worse.', intro: 'Something brushes the back of your neck. Thread. It is still being let down.' },
  bugbear: { name: 'Bugbear', plural: 'Bugbears', cr: '1', ac: 16, hp: 27, mods: m(2, 2, 1, -1, 0, -1), body: ['beast', 'red', 'wolf'], most: 5, prose: human,
    attacks: [{ name: 'Morningstar', hit: 4, dice: '2d8+2', type: 'piercing' }], look: 'Tough hide, and a very heavy hand.', intro: 'You thought it was a coat on a hook. The coat unfolds.' },
  ogre: { name: 'Ogre', plural: 'Ogres', cr: '2', ac: 11, hp: 59, mods: m(4, -1, 3, -3, -2, -2), body: ['beast', 'green', 'demon'], most: 4, prose: huge,
    attacks: [{ name: 'Greatclub', hit: 6, dice: '2d8+4', type: 'bludgeoning' }], look: 'Easy to hit. You do not want it to hit you.', intro: 'It is using a street sign as a toothpick. It drops it when it sees you, and picks up the pole.' },
  banditCaptain: { name: 'Bandit Captain', plural: 'Bandit Captains', cr: '2', ac: 15, hp: 65, mods: m(2, 3, 2, 2, 0, 2), saves: { str: 4, dex: 5, wis: 2 }, body: ['coat', 'red', 'raven'], most: 3, prose: human,
    attacks: [{ name: 'Scimitar', hit: 5, dice: '1d6+3', type: 'slashing' }, { name: 'Scimitar', hit: 5, dice: '1d6+3', type: 'slashing' }, { name: 'Dagger', hit: 5, dice: '1d4+3', type: 'piercing' }], look: 'Three quick attacks every turn.', intro: '"I do hate this part," they say, drawing both blades. They are smiling.' },
  giantBoar: { name: 'Giant Boar', plural: 'Giant Boars', cr: '2', ac: 12, hp: 42, mods: m(3, 0, 3, -4, -2, -3), art: 'boar', most: 4, relentless: true, prose: beast,
    attacks: [{ name: 'Tusk', hit: 5, dice: '2d6+3', type: 'slashing' }], look: 'Shrugs off the first blow that should have killed it.', intro: 'The brush breaks. It does not go around things.' },
  knight: { name: 'Knight', plural: 'Knights', cr: '3', ac: 18, hp: 52, mods: m(3, 0, 2, 0, 0, 2), saves: { con: 4, wis: 2 }, body: ['armour', 'navy', 'helm'], most: 4, prose: human,
    attacks: [{ name: 'Greatsword', hit: 5, dice: '2d6+3', type: 'slashing' }, { name: 'Greatsword', hit: 5, dice: '2d6+3', type: 'slashing' }], look: 'Very hard to hit.', intro: 'The visor comes down. That is all the warning you will get.' },
  veteran: { name: 'Veteran', plural: 'Veterans', cr: '3', ac: 17, hp: 58, mods: m(3, 1, 2, 0, 0, 0), body: ['armour', 'red', 'helm'], most: 4, prose: human,
    attacks: [{ name: 'Longsword', hit: 5, dice: '1d8+3', type: 'slashing' }, { name: 'Longsword', hit: 5, dice: '1d8+3', type: 'slashing' }, { name: 'Shortsword', hit: 5, dice: '1d6+3', type: 'piercing' }], look: 'Has done this many times before.', intro: 'They look at your feet, not your face. They have done this before.' },
  giantScorpion: { name: 'Giant Scorpion', plural: 'Giant Scorpions', cr: '3', ac: 15, hp: 52, mods: m(2, 1, 2, -5, -1, -4), art: 'scorpion', most: 3, prose: beast,
    attacks: [{ name: 'Claw', hit: 4, dice: '1d8+2', type: 'bludgeoning', grab: 12 }, { name: 'Claw', hit: 4, dice: '1d8+2', type: 'bludgeoning', grab: 12 }, { name: 'Sting', hit: 4, dice: '1d10+2', type: 'piercing', poison: { dc: 12, dice: '4d10', half: true } }], look: 'Holds you still for the sting. The sting can kill.', intro: 'The sand moves the wrong way.' },
  owlbear: { name: 'Owlbear', plural: 'Owlbears', cr: '3', ac: 13, hp: 59, mods: m(5, 1, 3, -4, 1, -2), art: 'owlbear', most: 3, prose: beast,
    attacks: [{ name: 'Beak', hit: 7, dice: '1d10+5', type: 'piercing' }, { name: 'Claws', hit: 7, dice: '2d8+5', type: 'slashing' }], look: 'Hits hard, twice, and rarely misses.', intro: 'The head turns all the way around to look at you. Then the rest of it does.' },
  hillGiant: { name: 'Hill Giant', plural: 'Hill Giants', cr: '5', ac: 13, hp: 105, mods: m(5, -1, 4, -3, -1, -2), body: ['beast', 'black', 'helm'], most: 3, prose: huge,
    attacks: [{ name: 'Greatclub', hit: 8, dice: '3d8+5', type: 'bludgeoning' }, { name: 'Greatclub', hit: 8, dice: '3d8+5', type: 'bludgeoning' }], look: 'Two huge swings a turn.', intro: 'What you took for a hill scratches itself.' },
  troll: { name: 'Troll', plural: 'Trolls', cr: '5', ac: 15, hp: 84, mods: m(4, 1, 5, -2, -1, -2), body: ['beast', 'purple', 'demon'], most: 3, regen: 10, prose: beast,
    attacks: [{ name: 'Bite', hit: 7, dice: '1d6+4', type: 'piercing' }, { name: 'Claw', hit: 7, dice: '2d6+4', type: 'slashing' }, { name: 'Claw', hit: 7, dice: '2d6+4', type: 'slashing' }], look: 'Its wounds close by themselves. Fire and acid stop that.', intro: 'There are four arrows in it already. As you watch, the skin pushes one out.' },
  triceratops: { name: 'Triceratops', plural: 'Triceratops', cr: '5', ac: 13, hp: 95, mods: m(6, -1, 3, -4, 0, -3), art: 'triceratops', most: 3, prose: huge,
    attacks: [{ name: 'Gore', hit: 9, dice: '4d8+6', type: 'piercing' }], look: 'One terrible hit each turn.', intro: 'It paws the asphalt. The asphalt loses.' },
  stoneGiant: { name: 'Stone Giant', plural: 'Stone Giants', cr: '7', ac: 17, hp: 126, mods: m(6, 2, 5, 0, 1, -1), saves: { dex: 5, con: 8, wis: 4 }, body: ['beast', 'white', 'skull'], most: 3, prose: huge,
    attacks: [{ name: 'Greatclub', hit: 9, dice: '3d8+6', type: 'bludgeoning' }, { name: 'Greatclub', hit: 9, dice: '3d8+6', type: 'bludgeoning' }], look: 'Hard to hit, and hits like a landslide.', intro: 'Part of the cliff takes a step.' },
  tRex: { name: 'Tyrannosaurus Rex', plural: 'Tyrannosaurus Rexes', cr: '8', ac: 13, hp: 136, mods: m(7, 0, 4, -4, 1, -1), art: 'rex', most: 2, spread: true, prose: huge,
    attacks: [{ name: 'Bite', hit: 10, dice: '4d12+7', type: 'piercing', grab: 17 }, { name: 'Tail', hit: 10, dice: '3d8+7', type: 'bludgeoning' }], look: 'Bites one of you, and flattens another.', intro: 'The puddle at your feet shivers. Then again. Then it is not a puddle you are looking at.' },
  fireGiant: { name: 'Fire Giant', plural: 'Fire Giants', cr: '9', ac: 18, hp: 162, mods: m(7, -1, 6, 0, 2, 1), saves: { dex: 3, con: 10, cha: 5 }, body: ['armour', 'red', 'flame'], most: 2, immune: ['fire'], prose: huge,
    attacks: [{ name: 'Greatsword', hit: 11, dice: '6d6+7', type: 'slashing' }, { name: 'Greatsword', hit: 11, dice: '6d6+7', type: 'slashing' }], look: 'Fire does nothing to it. Everything it does is terrible.', intro: 'You feel the heat before you see it. The sword is longer than your street was wide.' },
  youngRedDragon: { name: 'Young Red Dragon', plural: 'Young Red Dragons', cr: '10', ac: 18, hp: 178, mods: m(6, 0, 5, 2, 0, 4), saves: { dex: 4, con: 9, wis: 4, cha: 8 }, art: 'dragon', most: 2, immune: ['fire'], prose: huge,
    attacks: [{ name: 'Bite', hit: 10, dice: '2d10+6', type: 'piercing', extra: { dice: '1d6', type: 'fire' } }, { name: 'Claw', hit: 10, dice: '2d6+6', type: 'slashing' }, { name: 'Claw', hit: 10, dice: '2d6+6', type: 'slashing' }],
    burst: { name: 'Fire Breath', recharge: 5, save: 'dex', dc: 17, dice: '16d6', type: 'fire', targets: 3, text: '{m} breathes in. Then the whole world is orange.' }, look: 'Its breath can end the fight in one turn.', intro: '"Oh, good," says the dragon. "I was getting bored."' },
};
