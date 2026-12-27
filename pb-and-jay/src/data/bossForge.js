// Turns a player's boss recipe (see server/bossRecipe.js) into a boss the battle can run.
import { CRUELTY, GUARDS, LOOKS, STRIKE_TYPES, BLAST_TYPES, STYLES, WORDS } from '../../server/bossRecipe';

const PRONOUNS = {
  it: { he: 'it', his: 'its', him: 'it' },
  he: { he: 'he', his: 'his', him: 'him' },
  she: { he: 'she', his: 'her', him: 'her' },
};

const PATTERNS = {
  patient: [['punch', 'sweep', 'signal', 'express'], ['punch', 'feint', 'sweep', 'signal', 'express']],
  brute: [['punch', 'punch', 'signal', 'express'], ['punch', 'signal', 'express']],
  liar: [['punch', 'feint', 'punch', 'signal', 'express'], ['feint', 'sweep', 'feint', 'signal', 'express']],
  storm: [['sweep', 'punch', 'sweep', 'signal', 'express'], ['sweep', 'feint', 'sweep', 'signal', 'express']],
};

const GUARD_TEXT = {
  lantern: {
    thing: 'lantern', resist: 'swallows half of every blow', hit: 'The lantern light swallows half of it.',
    flask: { name: 'Water Flask', text: 'Action. Throw it. It never misses, but it is only water.' },
    breaks: 'The lantern goes OUT. {He} staggers.', mends: 'The lantern flares back to life.', backfire: ['fire', 'Burning oil bursts over you!'], how: 'A crushing blow, cold, thunder or water puts it out',
  },
  mirror: {
    thing: 'mirror', resist: 'turns aside half of every blow', hit: 'The mirror turns half of it aside.',
    flask: { name: 'Iron Ball', text: 'Action. Throw it. It never misses, but it barely stings.' },
    breaks: 'The mirror SHATTERS. {He} staggers.', mends: 'The shards crawl back together. The mirror is whole.', backfire: ['slashing', 'Your own blow leaps out of the glass!'], how: 'A crushing blow, acid, thunder or an iron ball shatters it',
  },
  heart: {
    thing: 'thorn heart', resist: 'drinks half of every wound', hit: 'The thorns drink half of it.',
    flask: { name: 'Lamp Oil', text: 'Action. Throw it. It never misses, but it only burns what is dry.' },
    breaks: 'The thorns split and the heart STOPS. {He} staggers.', mends: 'The heart starts beating again.', backfire: ['piercing', 'The thorns were waiting. They go straight through you!'], how: 'A one-handed blade, fire, necrotic magic or lamp oil splits it',
  },
  eye: {
    thing: 'watching eye', resist: 'sees half of every blow coming', hit: 'The eye saw it coming. Half of it lands.',
    flask: { name: 'Pouch of Salt', text: 'Action. Throw it. It never misses, but it is only salt.' },
    breaks: 'The eye squeezes SHUT. {He} staggers.', mends: 'The eye peels open again.', backfire: ['psychic', 'It was staring right at you. Something screams inside your skull!'], how: 'A light weapon, radiance, lightning or salt blinds it',
  },
};

const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** `id` keeps records apart between bosses; unsaved drafts can leave it out. */
export function forgeBoss(recipe, id = 'draft') {
  const words = PRONOUNS[recipe.words];
  const g = GUARD_TEXT[recipe.guard];
  // Player text goes in last and once, so braces in a name can't expand into anything.
  const say = text => text.replace(/\{(\w+)\}/g, (_, key) => ({
    ...words, He: capital(words.he), His: capital(words.his), boss: recipe.name, guard: g.thing, big: recipe.big.name, wave: recipe.wave.name, strike: recipe.strike.name,
  })[key]);
  const phases = PATTERNS[recipe.style];
  const bluffs = phases.flat().includes('feint');
  const notes = {
    resist: say(`{His} {guard} ${g.resist}.`),
    express: say('{His} {guard} high, the air shaking: {big} comes next. Defending improves your odds against it.'),
    douse: say(`${g.how}, but only while {he} holds it high.`),
    open: say('With the {guard} broken, {big} never comes and {he} takes full damage.'),
    trap: say('{His} {guard} high, the air STILL: it is a trap. Strike it then and you pay for it.'),
  };
  if (!bluffs) delete notes.trap;
  return {
    id, name: recipe.name, intro: recipe.intro || say('Nobody who met {him} came back to say more.'),
    words, look: { body: recipe.body, head: recipe.head, colour: recipe.colour, guard: recipe.guard }, scene: recipe.scene,
    winRate: CRUELTY[recipe.cruelty].winRate, turnsOfHits: 5,
    phases, notes,
    damage: { punch: 0.24, sweep: 0.3, express: 0.95, backfire: 0.3 },
    weak: GUARDS[recipe.guard].weak, lightBreaks: Boolean(GUARDS[recipe.guard].light),
    flask: g.flask,
    moves: {
      punch: { name: recipe.strike.name, type: recipe.strike.type },
      sweep: { name: recipe.wave.name, type: recipe.wave.type, line: `${recipe.wave.name.toUpperCase()}. There is nowhere to stand.` },
      express: { name: recipe.big.name, type: recipe.big.type, line: say(`${'{big}'}. All of it. All at once.`) },
      backfire: { name: capital(g.thing), type: g.backfire[0] },
    },
    tells: {
      punch: say('{He} sizes you up for {strike}.'),
      sweep: say('{He} breathes in: {wave}.'),
      signal: say('{He} goes very still.'),
      express: say('{He} holds the {guard} HIGH. The air is shaking.'),
      feint: say('{He} goes very still, and smiles.'),
      trap: say('{He} holds the {guard} HIGH. The air is still.'),
      reeling: say('{He} is clawing at the broken {guard}.'),
    },
    text: {
      enter: say('{boss} is already here.'),
      guarded: g.hit,
      flaskEarly: say('It bounces off {him}. The {guard} is held close, out of reach.'),
      signal: say('{He} lifts the {guard} HIGH. The air begins to shake.'),
      trap: say('{He} lifts the {guard} HIGH. The air is still.'),
      broken: say(g.breaks),
      backfire: say(`The {guard} was waiting for it. ${g.backfire[1]}`),
      dazed: say('{He} loses {his} turn, and stands wide open.'),
      mended: g.mends,
      phase: say('{boss} stops playing with you.'),
      win: say('{boss} comes apart, and the quiet comes back.'),
      lose: say('{boss} does not even look down.'),
    },
  };
}

const any = (list, rng) => list[Math.floor(rng() * list.length)];

/** Random picks for everything except the words the player has written. */
export function shuffleRecipe(recipe, rng = Math.random) {
  const pick = table => any(Object.keys(table), rng);
  return {
    ...recipe,
    ...Object.fromEntries(Object.entries(LOOKS).map(([key, table]) => [key, pick(table)])),
    guard: pick(GUARDS), style: pick(STYLES), words: recipe.name ? recipe.words : pick(WORDS),
    strike: { ...recipe.strike, type: any(STRIKE_TYPES, rng) },
    wave: { ...recipe.wave, type: any(BLAST_TYPES, rng) },
    big: { ...recipe.big, type: any(BLAST_TYPES, rng) },
  };
}
