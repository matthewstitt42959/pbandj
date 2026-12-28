// Boss Battle rules engine: one character against one boss, using d20 rules.
// Pure functions only (no React, no network). Randomness comes in through `rng`,
// so fights can be replayed in tests and simulated in bulk to tune difficulty.
//
// Flow: createBattle() -> act(state, action, rng) until state.status is 'won' or 'lost'.
// Every call returns a new state whose `events` list says what just happened, in order.
import { SPELL_EFFECTS } from './spellEffects.js';
import { getModifier, getProficiencyBonus } from '../utils/characterUtils.js';
import { getCasterInfo } from './casterProgression.js';
import { getLineageOptions } from './dnd2024.js';
import { SPELLS } from '../../server/spellData.js';

// ── Dice ────────────────────────────────────────────────────────────────────
const die = (sides, rng) => 1 + Math.floor(rng() * sides);

export function parseDice(expr) {
  const m = /^(\d+)d(\d+)(?:\+(\d+))?$/.exec(expr);
  if (!m) throw new Error(`Bad dice: ${expr}`);
  return { n: +m[1], sides: +m[2], plus: +(m[3] ?? 0) };
}

export function rollDice(expr, rng, { crit = false, rerollLow = false } = {}) {
  const { n, sides, plus } = parseDice(expr);
  let total = plus;
  for (let i = 0; i < n * (crit ? 2 : 1); i++) {
    let r = die(sides, rng);
    if (rerollLow && r <= 2) r = die(sides, rng);
    total += r;
  }
  return total;
}

export function averageDice(expr) {
  const { n, sides, plus } = parseDice(expr);
  return n * (sides + 1) / 2 + plus;
}

/** Dice whose average lands close to `avg`. Used to size boss hits to the hero. */
export function diceForAverage(avg) {
  if (avg < 3) return avg < 2 ? '1d2' : '1d4';
  const n = Math.max(1, Math.floor(avg / 3.5));
  const plus = Math.max(0, Math.round(avg - n * 3.5));
  return plus ? `${n}d6+${plus}` : `${n}d6`;
}

/** adv > 0 = advantage, < 0 = disadvantage; both sides cancel before we get here. */
function d20(adv, rng) {
  const a = die(20, rng);
  if (!adv) return a;
  const b = die(20, rng);
  return adv > 0 ? Math.max(a, b) : Math.min(a, b);
}

// ── Loadout: two weapons, two items, two spells. Nothing else comes in. ─────
export const LOADOUT = { weapons: 2, items: 2, spells: 2 };

export const WEAPONS = {
  greataxe: { name: 'Greataxe', dice: '1d12', type: 'slashing', ability: 'str', twoHanded: true },
  greatsword: { name: 'Greatsword', dice: '2d6', type: 'slashing', ability: 'str', twoHanded: true },
  longsword: { name: 'Longsword', dice: '1d8', type: 'slashing', ability: 'str' },
  handaxe: { name: 'Handaxe', dice: '1d6', type: 'slashing', ability: 'str', light: true },
  scimitar: { name: 'Scimitar', dice: '1d6', type: 'slashing', ability: 'finesse', light: true },
  warhammer: { name: 'Warhammer', dice: '1d8', type: 'bludgeoning', ability: 'str' },
  mace: { name: 'Mace', dice: '1d6', type: 'bludgeoning', ability: 'str' },
  club: { name: 'Club', dice: '1d4', type: 'bludgeoning', ability: 'str', light: true },
  sling: { name: 'Sling', dice: '1d4', type: 'bludgeoning', ability: 'dex', ranged: true },
  fists: { name: 'Open Hand', dice: '1d6', type: 'bludgeoning', ability: 'finesse' },
  spear: { name: 'Spear', dice: '1d6', type: 'piercing', ability: 'str' },
  rapier: { name: 'Rapier', dice: '1d8', type: 'piercing', ability: 'finesse' },
  shortsword: { name: 'Shortsword', dice: '1d6', type: 'piercing', ability: 'finesse', light: true },
  dagger: { name: 'Dagger', dice: '1d4', type: 'piercing', ability: 'finesse', light: true },
  longbow: { name: 'Longbow', dice: '1d8', type: 'piercing', ability: 'dex', ranged: true, twoHanded: true },
  crossbow: { name: 'Light Crossbow', dice: '1d8', type: 'piercing', ability: 'dex', ranged: true, twoHanded: true },
};

export const ITEMS = {
  draught: { name: 'Healing Draught', bonus: true, text: 'Bonus action. Drink to recover HP.' },
  flask: { name: 'Water Flask', text: 'Action. Throw it. It never misses, but it is only water.' },
  shot: { name: 'Adrenaline Shot', bonus: true, text: 'Bonus action. Take one more action this turn.' },
  charm: { name: 'Stitched Charm', passive: true, text: 'Works by itself: rerolls your first failed save.' },
};

/** Whether a hit with this weapon or spell breaks the boss's raised guard. */
export function breaksGuard(tool, boss) {
  if (tool.spirit) return false;
  if (!tool.ability) return boss.weak.includes(tool.type); // spells
  if (tool.twoHanded) return false; // too slow
  return boss.lightBreaks ? Boolean(tool.light) : boss.weak.includes(tool.type);
}

/** An item as this boss's fight describes it: what the flask holds depends on what it must break. */
export const itemInfo = (id, boss) => (id === 'flask' && boss.flask ? { ...ITEMS.flask, ...boss.flask } : ITEMS[id]);

export const CLASS_KITS = {
  barbarian: { weapons: ['greataxe', 'handaxe', 'spear', 'club'], saves: ['str', 'con'], power: 'rage' },
  fighter: { weapons: ['greatsword', 'longsword', 'longbow', 'mace'], saves: ['str', 'con'], power: 'secondWind' },
  paladin: { weapons: ['greatsword', 'longsword', 'spear', 'mace'], saves: ['wis', 'cha'], power: 'layOnHands' },
  ranger: { weapons: ['longbow', 'scimitar', 'shortsword', 'club'], saves: ['str', 'dex'], power: 'mark' },
  monk: { weapons: ['spear', 'shortsword', 'dagger', 'fists'], saves: ['str', 'dex'], power: 'flurry' },
  rogue: { weapons: ['rapier', 'shortsword', 'crossbow', 'sling'], saves: ['dex', 'int'], power: 'hide' },
  bard: { weapons: ['rapier', 'dagger', 'crossbow', 'sling'], saves: ['dex', 'cha'], power: 'healingWord', cast: 'cha' },
  cleric: { weapons: ['spear', 'dagger', 'crossbow', 'mace'], saves: ['wis', 'cha'], power: 'healingWord', cast: 'wis' },
  druid: { weapons: ['scimitar', 'spear', 'dagger', 'sling'], saves: ['int', 'wis'], power: 'healingWord', cast: 'wis' },
  sorcerer: { weapons: ['spear', 'dagger', 'crossbow', 'sling'], saves: ['con', 'cha'], power: 'surge', cast: 'cha' },
  wizard: { weapons: ['spear', 'dagger', 'crossbow', 'sling'], saves: ['int', 'wis'], power: 'ward', cast: 'int' },
  warlock: { weapons: ['spear', 'dagger', 'crossbow', 'sling'], saves: ['wis', 'cha'], power: 'mark', cast: 'cha' },
  summoner: { weapons: ['spear', 'dagger', 'crossbow', 'sling'], saves: ['con', 'cha'], power: 'spirit', cast: 'cha' },
  tinker: { weapons: ['spear', 'dagger', 'crossbow', 'sling'], saves: ['con', 'int'], power: 'ward', cast: 'int' },
};

export const POWERS = {
  rage: { name: 'Rage', text: 'Bonus action. Strength hits deal more, weapon wounds are halved. No spells.' },
  secondWind: { name: 'Second Wind', text: 'Bonus action. Recover 1d10 + your level HP.' },
  layOnHands: { name: 'Lay on Hands', text: 'Bonus action. Recover 5 HP per level.' },
  mark: { name: "Hunter's Mark", text: 'Bonus action. Every hit deals 1d6 more for the rest of the fight.' },
  flurry: { name: 'Flurry', text: 'Bonus action. Two extra strikes of pure focus (force damage).' },
  spirit: { name: 'Bound Spirit', text: 'Bonus action. Pull a spirit through the seam. It attacks after each of your actions.' },
  hide: { name: 'Hide', text: 'Bonus action. Stealth check; if it works, your next attack has advantage.' },
  healingWord: { name: 'Healing Word', text: 'Bonus action, costs a spell slot. Recover HP.' },
  surge: { name: 'Innate Surge', text: 'Bonus action. Spell attacks have advantage for the rest of the fight.' },
  ward: { name: 'Ward', text: 'Bonus action. Gain temporary HP that soaks damage first.' },
};

const DAMAGE = /(\d+)d(\d+)(?:\s*\+\s*(\d+))? (acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder|bludgeoning|piercing|slashing)(?= damage| and \d+d\d+ \w+ damage)/gi;
const COUNTS = { two: 2, three: 3, four: 4, five: 5 };
// What each size of summoned spirit hits for, every turn.
const SPIRITS = { small: '1d8', medium: '2d6', large: '3d6', huge: '4d6', mighty: '5d6' };

/**
 * Turn a spell-book entry into something the battle can cast, or null if it does no direct
 * damage and summons nothing. Everything is read from the entry's own text, so spells
 * written or edited in the wiki work too.
 */
/**
 * Spells that help instead of hurt. `mends` says how: 'heal', 'steady' (stops someone dying) or
 * 'raise' (brings back the dead). `everyone` heals the whole party; `quick` was a bonus action.
 */
function mendingSpell(spell, base, text) {
  const heal = /regains? (\d+)d(\d+) hit points( plus your spellcasting modifier)?/i.exec(text);
  if (heal) {
    if (+heal[1] < 1 || +heal[1] > 40 || +heal[2] < 2 || +heal[2] > 20) return null;
    return { ...base, mends: 'heal', type: 'healing', dice: `${heal[1]}d${heal[2]}`, plusMod: Boolean(heal[3]), everyone: /\bup to \w+ creatures\b/i.test(text), quick: /bonus/i.test(spell.castingTime ?? '') };
  }
  if (!/^1 (bonus )?action/i.test(spell.castingTime ?? '')) return null; // no hour-long rituals mid-fight
  if (/at 0 hit points[^.]*becomes? stable/i.test(text)) return { ...base, mends: 'steady', type: 'healing', dice: '0d4' };
  if (/returns? to life with 1 hit point/i.test(text)) return { ...base, mends: 'raise', type: 'healing', dice: '0d4' };
  return null;
}
/** What a healing spell rolls for this hero. */
export const mendDice = (hero, spell) => `${spell.dice}${spell.plusMod ? `+${Math.max(0, hero.mods[hero.cast])}` : ''}`;

/** The spell as a fight uses it, or null if it only matters in the story. */
export function toBattleSpell(spell) {
  const known = strikeOrMend(spell);
  if (known || !Object.hasOwn(SPELL_EFFECTS, spell.name ?? '') || !Number.isInteger(spell.level) || spell.level < 0 || spell.level > 9) return known;
  return { name: spell.name, level: spell.level, effect: true, type: 'magic' };
}
function strikeOrMend(spell) {
  const text = typeof spell.description === 'string' ? spell.description : '';
  if (!spell.name || !Number.isInteger(spell.level) || spell.level < 0 || spell.level > 9) return null;
  const base = { name: spell.name, level: spell.level, save: null, half: false };

  const size = /\b(?:pull|summon|conjure)\b[^.]*?\b(small|medium|large|huge|mighty)\b[^.]*?\bspirit/i.exec(text)?.[1].toLowerCase();
  if (size) return { ...base, summon: size, dice: SPIRITS[size], type: 'force' };

  if (/damage from your attacks/i.test(text)) return null; // a curse, not a strike
  const parts = [...text.matchAll(DAMAGE)].map(m => ({ n: +m[1], sides: +m[2], plus: +(m[3] ?? 0), type: m[4].toLowerCase(), end: m.index + m[0].length, at: m.index }));
  const first = parts[0];
  if (!first) return mendingSpell(spell, base, text);
  if ( first.n < 1 || first.n > 40 || first.sides < 2 || first.sides > 20) return null;
  const save = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) sav(?:e|ing)/i.exec(text);
  const attack = /spell attack/i.test(text);
  const auto = /unerring|(?:never|cannot|can't) miss/i.test(text);
  if (!save && !attack && !auto) return null;

  const count = COUNTS[/\b(two|three|four|five)\b[^.]*?\b(?:rays|darts|beams|bolts)\b/i.exec(text)?.[1].toLowerCase()] ?? 1;
  let { type } = first;
  let dice = `${first.n}d${first.sides}${first.plus ? `+${first.plus}` : ''}`;
  const second = parts[1];
  if (second && second.at - first.end <= 5 && second.n <= 40) { // "2d8 bludgeoning and 4d6 cold damage"
    const [a, b] = [first, second].map(d => d.n * (d.sides + 1) / 2 + d.plus);
    if (b > a) type = second.type;
    dice = diceForAverage(a + b);
  }
  if (auto) return { ...base, auto: true, type, dice: `${first.n * count}d${first.sides}${first.plus ? `+${first.plus * count}` : ''}` };
  return { ...base, dice, type, save: attack ? null : save[1].slice(0, 3).toLowerCase(), half: /half (?:as much|damage|on)/i.test(text), ...(attack && count > 1 && { rays: count }) };
}

const MARTIAL = ['barbarian', 'fighter', 'paladin', 'ranger', 'monk'];

/**
 * What this character is allowed to choose from before the fight. `character.spellbook` is the
 * live spell list from the wiki; without one the built-in list is used.
 */
/** `friends`: there is a party, so spells that only help somebody else are worth bringing. */
export function availableLoadout(character, friends = false) {
  const cls = (character.class || '').toLowerCase();
  const kit = CLASS_KITS[cls] ?? CLASS_KITS.fighter;
  let spells = [];
  if (kit.cast) {
    const known = (Array.isArray(character.spells) ? character.spells : []).map(s => (typeof s === 'string' ? s : s?.name));
    const slots = slotsFor(cls, character.level);
    const book = character.spellbook ?? SPELLS;
    spells = book.filter(s => known.includes(s.name)).map(toBattleSpell).filter(Boolean)
      .filter(s => s.level === 0 || slots.some((n, i) => n > 0 && i + 1 >= s.level));
    if (!friends) spells = spells.filter(s => !s.effect && (!s.mends || s.mends === 'heal'));
    if (!spells.some(s => s.level === 0 && !s.mends && !s.effect)) {
      // Nobody with magic goes in without a cantrip: borrow their class's best one from the book.
      const [borrowed] = book.filter(s => s.level === 0 && s.classes?.some(c => c.toLowerCase() === cls)).map(toBattleSpell).filter(s => s && !s.mends && !s.effect)
        .sort((a, b) => Boolean(a.save) - Boolean(b.save) || averageDice(b.dice) - averageDice(a.dice));
      if (borrowed) spells = [borrowed, ...spells];
    }
  }
  return { weapons: kit.weapons, items: Object.keys(ITEMS), spells, power: kit.power };
}

function slotsFor(cls, level) {
  const info = getCasterInfo(cls, Math.min(20, Math.max(1, level || 1)));
  if (!info || info.noCastingYet) return [];
  if (info.pactSlots) return Array.from({ length: info.slotLevel }, (_, i) => (i === info.slotLevel - 1 ? info.pactSlots : 0));
  return [...(info.slots ?? [])];
}

/** Battle-ready stats from a saved character. The saved character is never changed. */
export function buildHero(character) {
  const cls = (character.class || '').toLowerCase();
  const kit = CLASS_KITS[cls] ?? CLASS_KITS.fighter;
  const level = Math.min(20, Math.max(1, character.level || 1));
  const mods = Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map(k => [k, getModifier(character.abilityScores?.[k] ?? 10)]));
  const prof = getProficiencyBonus(level);
  const lineage = getLineageOptions(character.species);
  const resist = lineage?.find(l => l.id === character.speciesTrait || l.name === character.speciesTrait)?.resistance ?? null;
  const maxHp = Math.max(1, character.maxHp || 1);
  const skill = (key, ability) => mods[ability] + ((character.skills?.[key] ?? 0) > 0 ? prof : 0);
  return {
    name: character.name, cls, level, mods, prof, maxHp, hp: maxHp, temp: 0,
    ac: (character.ac ?? 10) + (character.fightingStyle === 'defense' ? 1 : 0),
    saves: Object.fromEntries(Object.keys(mods).map(k => [k, mods[k] + (kit.saves.includes(k) ? prof : 0)])),
    style: character.fightingStyle ?? null, resist,
    cast: kit.cast ?? null, slots: slotsFor(cls, level),
    attacks: MARTIAL.includes(cls) && level >= 5 ? (cls === 'fighter' && level >= 11 ? 3 : 2) : 1,
    study: Math.max(skill('investigation', 'int'), skill('perception', 'wis'), skill('insight', 'wis')),
    stealth: skill('stealth', 'dex') + (cls === 'rogue' ? prof : 0),
    power: kit.power,
    powerUses: { rage: 1, secondWind: 2, layOnHands: 1, mark: 1, flurry: 2 + Math.floor(level / 2), hide: Infinity, healingWord: Infinity, surge: 1, ward: 1, spirit: 1 }[kit.power],
  };
}

export const weaponMod = (hero, w) => (w.ability === 'finesse' ? Math.max(hero.mods.str, hero.mods.dex) : hero.mods[w.ability]);
export const cantripDice = (spell, level) => {
  if (spell.level > 0) return spell.dice;
  const { n, sides } = parseDice(spell.dice);
  return `${n * (1 + (level >= 5) + (level >= 11) + (level >= 17))}d${sides}`;
};

// ── The boss ────────────────────────────────────────────────────────────────
// Damage numbers are shares of the hero's max HP, and boss HP is tuned per
// character (see bossTuning.js), so the fight is equally cruel to a level 1 wizard
// and a level 12 barbarian. Picking the right gear and reading the tells is the edge.
// Player-made bosses have the same shape; bossForge.js builds them.
export const CONDUCTOR = {
  id: 'conductor',
  name: 'The Conductor',
  intro: 'A train circles the edge of Kimeria. Nobody knows who runs it. He does.',
  turnsOfHits: 5, // only used when no tuned HP is supplied
  phases: [
    ['punch', 'sweep', 'signal', 'express'],
    ['punch', 'feint', 'sweep', 'signal', 'express'],
  ],
  damage: { punch: 0.24, sweep: 0.3, express: 0.95, backfire: 0.3 },
  words: { he: 'he', his: 'his', him: 'him' },
  scene: 'platform',
  winRate: 0.45, // how often the best simulated play should beat him
  weak: ['bludgeoning', 'cold', 'thunder'], // what breaks his guard while he holds it up
  moves: {
    punch: { name: 'Ticket Punch', type: 'piercing' },
    sweep: { name: 'Lantern Sweep', type: 'fire', line: 'LANTERN SWEEP. Fire rolls across the platform.' },
    express: { name: 'The Express', type: 'force', line: 'THE EXPRESS comes through. Not past you. THROUGH.' },
    backfire: { name: 'Oil fire', type: 'fire' },
  },
  tells: {
    punch: 'He clicks his ticket punch, open and shut.',
    sweep: 'He draws the lantern back, low and wide.',
    signal: 'He checks his watch.',
    express: 'He holds the lantern HIGH. The rails are humming.',
    feint: 'He checks his watch, and smiles.',
    trap: 'He holds the lantern HIGH. The rails are silent.',
    reeling: 'He is groping in the dark for his light.',
  },
  notes: {
    resist: 'His lantern light swallows half of every blow.',
    express: 'Lantern high, rails humming: the Express comes next. Defending improves your odds against it.',
    douse: 'A crushing blow, cold, thunder or water puts the lantern out, but only while he holds it high.',
    open: 'With the lantern out, the Express never comes and he takes full damage.',
    trap: 'Lantern high, rails SILENT: it is a trap. Strike the lantern then and it burns you.',
  },
  text: {
    enter: 'The Conductor steps off the platform.',
    guarded: 'The lantern light swallows half of it.',
    flaskEarly: 'Water splashes across his coat. The lantern is tucked underneath, still lit.',
    signal: 'He lifts the lantern HIGH. Somewhere, the rails begin to hum.',
    trap: 'He lifts the lantern HIGH. The rails are silent.',
    broken: 'The lantern goes OUT. The humming stops. He staggers.',
    backfire: 'The lantern was waiting for it. Burning oil bursts over you!',
    dazed: 'He fumbles for a match and loses his turn. He is wide open.',
    mended: 'A match flares. The lantern is lit again.',
    phase: 'His cap falls. There is nothing under it. "Final call."',
    win: 'The Conductor folds into his coat. The rails go quiet.',
    lose: '"Last stop," he says.',
  },
};

const STUDY_ORDER = ['resist', 'express', 'douse', 'open', 'trap'];
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** Expected damage per turn of this hero's best plain option. Sizes the boss's HP. */
export function baselineDamage(character) {
  const hero = buildHero(character);
  const { weapons, spells } = availableLoadout(character);
  const hit = 0.6;
  const sneak = hero.cls === 'rogue' ? Math.ceil(hero.level / 2) * 3.5 * 0.7 : 0;
  const mark = hero.power === 'mark' ? 2.5 : 0;
  const best = Math.max(...weapons.map(id => {
    const w = WEAPONS[id];
    return hit * (hero.attacks * (averageDice(w.dice) + weaponMod(hero, w) + mark + (hero.power === 'rage' ? 1.5 : 0)) + sneak);
  }), ...spells.filter(s => !s.mends).map(s => {
    const share = s.level === 0 ? 1 : Math.min(1, hero.slots.reduce((a, n, i) => a + (i + 1 >= s.level ? n : 0), 0) / 6);
    return share * hit * ((s.rays ?? 1) * (averageDice(cantripDice(s, hero.level)) + mark));
  }));
  return Math.max(2, best + (hero.power === 'flurry' ? hit * (3.5 + hero.mods.dex) : 0));
}

/** `bossHp` normally comes from tuneBossHp() in bossTuning.js. */
export function createBattle(character, loadout, rng = Math.random, { boss = CONDUCTOR, bossHp } = {}) {
  const hero = buildHero(character);
  const options = availableLoadout(character);
  const pick = (list, allowed, max) => [...new Set(list ?? [])].filter(x => allowed.includes(x)).slice(0, max);
  hero.weapons = pick(loadout.weapons, options.weapons, LOADOUT.weapons);
  hero.items = pick(loadout.items, options.items, LOADOUT.items);
  hero.spells = options.spells.filter(s => loadout.spells?.includes(s.name)).slice(0, LOADOUT.spells);
  if (!hero.weapons.length) hero.weapons = [options.weapons[0]];

  const hp = bossHp ?? Math.round(baselineDamage(character) * boss.turnsOfHits);
  const size = share => diceForAverage(share * hero.maxHp);
  const state = {
    status: 'player', round: 1, hero, notes: [], events: [],
    def: boss, // the boss's fixed description; never changes during a fight
    boss: {
      name: boss.name, hp, maxHp: hp, ac: 12 + hero.prof,
      attack: hero.prof + 3, dc: 11 + hero.prof, saves: 1 + hero.prof,
      dice: Object.fromEntries(Object.entries(boss.damage).map(([k, v]) => [k, size(v)])),
      phase: 0, step: 0, raised: null, reeling: false, open: 0,
    },
    turn: freshTurn(),
  };
  const heroInit = d20(0, rng) + hero.mods.dex;
  const bossInit = d20(0, rng) + 2;
  say(state, 'info', boss.text.enter);
  if (bossInit > heroInit) {
    say(state, 'info', `Initiative: ${heroInit} against ${bossInit}. ${capital(boss.words.he)} moves first.`);
    bossTurn(state, rng);
  } else {
    say(state, 'info', `Initiative: ${heroInit} against ${bossInit}. You move first.`);
  }
  return state;
}

function freshTurn() { return { bonus: true, dodging: false }; }
function say(s, kind, text, extra) { s.events.push({ kind, text, ...extra, heroHp: s.hero.hp, heroTemp: s.hero.temp, raised: s.boss.raised, open: s.boss.open > 0 || s.boss.reeling, phase: s.boss.phase, bossHp: s.boss.hp, bossDown: s.boss.hp <= 0 }); }
function learn(s, id) { if (!s.notes.includes(id)) s.notes.push(id); }

/** The line on screen that hints at his next move. */
export function currentTell(state) {
  const boss = state.def;
  if (state.boss.reeling) return boss.tells.reeling;
  if (state.boss.raised === 'trap') return boss.tells.trap;
  return boss.tells[boss.phases[state.boss.phase][state.boss.step]];
}

/** Actions the hero can take right now. */
export function legalActions(state) {
  if (state.status !== 'player') return [];
  const { hero, turn } = state;
  const out = [
    ...hero.weapons.map(id => ({ type: 'attack', id })),
    ...(hero.raging ? [] : hero.spells.filter(s => (s.level === 0 || slotIndex(hero, s.level) >= 0) && hero.called?.name !== s.name).map(s => ({ type: 'spell', id: s.name }))),
    { type: 'defend' }, { type: 'study' },
    ...hero.items.filter(id => !ITEMS[id].passive && (!ITEMS[id].bonus || turn.bonus)).map(id => ({ type: 'item', id })),
  ];
  if (turn.bonus && hero.powerUses > 0 && !(hero.power === 'healingWord' && slotIndex(hero, 1) < 0) && !(hero.power === 'hide' && hero.hidden)) out.push({ type: 'power' });
  return out;
}
export const slotIndex = (hero, level) => hero.slots.findIndex((n, i) => n > 0 && i + 1 >= level);

// ── Hero turn ───────────────────────────────────────────────────────────────
export function act(prev, action, rng = Math.random) {
  if (!legalActions(prev).some(a => a.type === action.type && a.id === action.id)) return prev;
  const { def, ...rest } = prev;
  const s = { ...structuredClone(rest), def };
  s.events = [];
  const { hero, turn } = s;

  if (action.type === 'power') { applyPower(s, rng); return settle(s); }
  if (action.type === 'item' && ITEMS[action.id].bonus) {
    turn.bonus = false;
    hero.items = hero.items.filter(i => i !== action.id);
    if (action.id === 'draught') heal(s, hero.level >= 11 ? '8d4+8' : hero.level >= 5 ? '4d4+4' : '2d4+2', 'You drink the draught', rng);
    else { hero.extraActions = 1; say(s, 'buff', 'Your heart slams. You have time for one more action.'); }
    return s;
  }

  if (action.type === 'attack') attackWith(s, WEAPONS[action.id], rng);
  else if (action.type === 'spell') castSpell(s, hero.spells.find(x => x.name === action.id), rng);
  else if (action.type === 'defend') { turn.dodging = true; say(s, 'info', `You set your feet and watch ${s.def.words.him}. Attacks against you have disadvantage; you have advantage on Dexterity saves.`); }
  else if (action.type === 'study') study(s, rng);
  else if (action.type === 'item') {
    hero.items = hero.items.filter(i => i !== action.id);
    say(s, 'info', `You throw the ${itemInfo(action.id, s.def).name.toLowerCase()}.`);
    if (s.boss.raised) strikeGuard(s, rng);
    else say(s, 'miss', s.def.text.flaskEarly);
  }

  if (hero.spirit) spiritStrike(s, { by: 'bound', lead: 'Your spirit', dice: cantripDice({ level: 0, dice: '1d6' }, hero.level) }, rng);
  if (hero.called) spiritStrike(s, { by: 'called', lead: `The ${hero.called.size} spirit`, dice: hero.called.dice }, rng);
  settle(s);
  if (s.status !== 'player') return s;
  if (hero.extraActions) { hero.extraActions = 0; return s; }
  bossTurn(s, rng);
  return s;
}

function settle(s) {
  if (s.boss.hp <= 0) { s.boss.hp = 0; s.status = 'won'; say(s, 'win', s.def.text.win); }
  else if (s.hero.hp <= 0) { s.hero.hp = 0; s.status = 'lost'; say(s, 'lose', `${s.hero.name} falls. ${s.def.text.lose}`); }
  else if (s.boss.phase === 0 && s.boss.hp <= s.boss.maxHp / 2) {
    s.boss.phase = 1;
    // A guard already in the air keeps its meaning: a real signal still leads to the big one.
    s.boss.step = s.boss.raised === 'signal' ? s.def.phases[1].indexOf('express') : 0;
    say(s, 'phase', s.def.text.phase);
  }
  return s;
}

function heal(s, dice, lead, rng) {
  const got = Math.min(s.hero.maxHp - s.hero.hp, rollDice(dice, rng));
  s.hero.hp += got;
  say(s, 'heal', `${lead} and recover ${got} HP.`, { amount: got });
}

function applyPower(s, rng) {
  const { hero, turn } = s;
  turn.bonus = false;
  hero.powerUses -= 1;
  switch (hero.power) {
    case 'rage': hero.raging = true; say(s, 'buff', 'You stop holding it in. RAGE.'); break;
    case 'secondWind': heal(s, `1d10+${hero.level}`, 'You find a second wind', rng); break;
    case 'layOnHands': heal(s, `1d1+${hero.level * 5 - 1}`, 'You press a hand to the wound', rng); break;
    case 'healingWord': hero.slots[slotIndex(hero, 1)] -= 1; heal(s, `2d4+${Math.max(0, hero.mods[hero.cast])}`, 'You speak the word', rng); break;
    case 'mark': hero.marked = true; say(s, 'buff', `You mark ${s.def.words.him}. Every hit will bite deeper.`); break;
    case 'spirit': hero.spirit = true; say(s, 'buff', 'You tear a hairline seam and drag something through. It looks at you, then past you.'); break;
    case 'surge': hero.surging = true; say(s, 'buff', 'Magic floods up. Your spell attacks have advantage.'); break;
    case 'ward': hero.temp = hero.level * 2 + Math.max(0, hero.mods[hero.cast]); say(s, 'buff', `A ward settles over you: ${hero.temp} temporary HP.`); break;
    case 'hide': {
      const roll = d20(0, rng) + hero.stealth;
      const dc = 11 + hero.prof;
      hero.hidden = roll >= dc;
      say(s, hero.hidden ? 'buff' : 'miss', `Stealth ${roll} against ${dc}. ${capital(s.def.words.he)} ${hero.hidden ? 'loses sight of you.' : 'is looking right at you.'}`);
      break;
    }
    case 'flurry':
      for (let i = 0; i < 2 && s.boss.hp > 0; i++) strike(s, { ...WEAPONS.fists, name: 'Flurry', type: 'force' }, rng);
      break;
  }
}

function attackWith(s, weapon, rng) {
  const { hero, turn } = s;
  let swings = hero.attacks;
  if (hero.style === 'two-weapon-fighting' && weapon.light && turn.bonus) { swings += 1; turn.bonus = false; }
  for (let i = 0; i < swings && s.boss.hp > 0 && hero.hp > 0; i++) strike(s, weapon, rng);
}

function attackAdvantage(s) {
  const adv = s.hero.hidden || (s.boss.open > 0 && s.boss.stunned);
  s.hero.hidden = false;
  return adv ? 1 : 0;
}

function strike(s, w, rng) {
  const { hero, boss } = s;
  const mod = weaponMod(hero, w);
  const bonus = mod + hero.prof + (hero.style === 'archery' && w.ranged ? 2 : 0);
  const adv = attackAdvantage(s);
  const roll = d20(adv, rng);
  const crit = roll === 20;
  if (roll === 1 || (!crit && roll + bonus < boss.ac)) {
    say(s, 'miss', `${w.name}: ${roll}${signed(bonus)} = ${roll + bonus}. Miss.`);
    return;
  }
  let dmg = rollDice(w.dice, rng, { crit, rerollLow: hero.style === 'great-weapon-fighting' && w.twoHanded }) + mod;
  if (hero.raging && w.ability === 'str') dmg += hero.level >= 16 ? 4 : hero.level >= 9 ? 3 : 2;
  if (hero.style === 'dueling' && !w.twoHanded) dmg += 2;
  if (hero.marked) dmg += rollDice('1d6', rng, { crit });
  if (hero.cls === 'rogue' && adv > 0) dmg += rollDice(`${Math.ceil(hero.level / 2)}d6`, rng, { crit });
  hurtBoss(s, Math.max(1, dmg), w, `${w.name}: ${roll}${signed(bonus)} = ${roll + bonus}. ${crit ? 'CRITICAL HIT' : 'Hit'}`, rng, crit);
}

/** One attack from a summoned spirit. Spirits never break a guard for you. */
function spiritStrike(s, { by, lead: who, dice }, rng) {
  const { hero, boss } = s;
  if (boss.hp <= 0 || hero.hp <= 0) return;
  const tool = { type: 'force', spirit: by };
  const bonus = hero.prof + hero.mods[hero.cast];
  const roll = d20(0, rng);
  const crit = roll === 20;
  const lead = `${who}: ${roll}${signed(bonus)} = ${roll + bonus}.`;
  if (roll === 1 || (!crit && roll + bonus < boss.ac)) { say(s, 'miss', `${lead} Miss.`, { spirit: by }); return; }
  hurtBoss(s, rollDice(dice, rng, { crit }), tool, `${lead} ${crit ? 'CRITICAL HIT' : 'Hit'}`, rng, crit);
}

function castSpell(s, spell, rng) {
  const { hero, boss } = s;
  if (spell.level > 0) hero.slots[slotIndex(hero, spell.level)] -= 1;
  if (spell.summon) {
    hero.called = { name: spell.name, size: spell.summon, dice: spell.dice };
    say(s, 'buff', `${spell.name}: the seam tears and a ${spell.summon} spirit climbs through.`);
    return;
  }
  if (spell.mends) { heal(s, mendDice(hero, spell), `You cast ${spell.name}`, rng); return; }
  const mod = hero.mods[hero.cast];
  const dice = cantripDice(spell, hero.level);
  const mark = crit => (hero.marked ? rollDice('1d6', rng, { crit }) : 0);
  if (spell.save) {
    const dc = 8 + hero.prof + mod;
    const roll = d20(0, rng) + boss.saves;
    const saved = roll >= dc;
    const dmg = saved ? (spell.half ? Math.floor(rollDice(dice, rng) / 2) : 0) : rollDice(dice, rng) + mark(false);
    if (!dmg) { say(s, 'miss', `${spell.name}: ${s.def.words.he} saves with ${roll} against DC ${dc}. Nothing.`); return; }
    hurtBoss(s, dmg, spell, `${spell.name}: ${s.def.words.he} ${saved ? 'saves' : 'fails'} with ${roll} against DC ${dc}`, rng);
    return;
  }
  if (spell.auto) { hurtBoss(s, rollDice(dice, rng) + mark(false), spell, `${spell.name}: it cannot miss. Hit`, rng); return; }
  for (let i = 0; i < (spell.rays ?? 1) && boss.hp > 0 && hero.hp > 0; i++) spellAttack(s, spell, dice, hero.prof + mod, mark, rng);
}

function spellAttack(s, spell, dice, bonus, mark, rng) {
  const { hero, boss } = s;
  const roll = d20(Math.max(attackAdvantage(s), hero.surging ? 1 : 0), rng);
  const crit = roll === 20;
  if (roll === 1 || (!crit && roll + bonus < boss.ac)) { say(s, 'miss', `${spell.name}: ${roll}${signed(bonus)} = ${roll + bonus}. Miss.`); return; }
  hurtBoss(s, rollDice(dice, rng, { crit }) + mark(crit), spell, `${spell.name}: ${roll}${signed(bonus)} = ${roll + bonus}. ${crit ? 'CRITICAL HIT' : 'Hit'}`, rng, crit);
}

function hurtBoss(s, raw, tool, lead, rng, crit = false) {
  const { boss } = s;
  const { type } = tool;
  const lit = boss.open === 0 && !boss.reeling;
  const dmg = lit ? Math.max(1, Math.floor(raw / 2)) : raw;
  boss.hp = Math.max(0, boss.hp - dmg);
  say(s, 'hit', `${lead} for ${dmg} ${type}.${lit ? ` ${s.def.text.guarded}` : ''}`, { amount: dmg, crit, type, spirit: tool.spirit });
  learn(s, lit ? 'resist' : 'open');
  if (boss.hp > 0 && boss.raised && breaksGuard(tool, s.def)) strikeGuard(s, rng);
}

function strikeGuard(s, rng) {
  const { boss } = s;
  if (boss.raised === 'trap') {
    boss.raised = null;
    learn(s, 'trap');
    say(s, 'info', s.def.text.backfire);
    hurtHero(s, rollDice(boss.dice.backfire, rng), s.def.moves.backfire.type, s.def.moves.backfire.name);
    return;
  }
  boss.raised = null;
  boss.reeling = true;
  boss.step = 0; // the big one is cancelled; the routine starts over
  learn(s, 'douse');
  say(s, 'douse', s.def.text.broken);
}

function study(s, rng) {
  const roll = d20(0, rng) + s.hero.study;
  const bluffing = s.def.phases[s.boss.phase].includes('feint');
  const unknown = STUDY_ORDER.find(id => !s.notes.includes(id) && (id !== 'trap' || bluffing));
  if (roll < 12 || !unknown) { say(s, 'miss', `You study ${s.def.words.him}: ${roll} against DC 12. ${unknown ? 'Nothing you can use.' : `You have already seen all of ${s.def.words.his} tricks.`}`); return; }
  learn(s, unknown);
  say(s, 'study', `You study ${s.def.words.him}: ${roll} against DC 12. ${s.def.notes[unknown]}`);
}

export const signed = n => (n < 0 ? `${n}` : `+${n}`);

// ── Boss turn ───────────────────────────────────────────────────────────────
function hurtHero(s, raw, type, source) {
  const { hero } = s;
  const halved = hero.resist === type || (hero.raging && ['piercing', 'slashing', 'bludgeoning'].includes(type));
  let dmg = halved ? Math.floor(raw / 2) : raw;
  const total = dmg;
  const soaked = Math.min(hero.temp, dmg);
  hero.temp -= soaked;
  dmg -= soaked;
  hero.hp = Math.max(0, hero.hp - dmg);
  s.lastHit = source;
  say(s, 'hurt', `You take ${total} ${type} damage${halved ? ' (resisted)' : ''}${soaked ? `, ${soaked} soaked by your ward` : ''}.`, { amount: total, big: total >= hero.maxHp * 0.45 });
}

function heroSave(s, rng) {
  const { hero, turn, boss } = s;
  let roll = d20(turn.dodging ? 1 : 0, rng) + hero.saves.dex;
  if (roll < boss.dc && hero.items.includes('charm')) {
    hero.items = hero.items.filter(i => i !== 'charm');
    say(s, 'buff', `Dexterity save: ${roll} against DC ${boss.dc}. The charm tears, and you try again.`);
    roll = d20(turn.dodging ? 1 : 0, rng) + hero.saves.dex;
  }
  return { ok: roll >= boss.dc, text: `Dexterity save: ${roll} against DC ${boss.dc}` };
}

function bossTurn(s, rng) {
  const { boss, def, hero, turn } = s;
  const pattern = def.phases[boss.phase];
  if (boss.reeling) {
    boss.reeling = false;
    boss.open = 2;
    boss.stunned = true;
    say(s, 'info', def.text.dazed);
  } else {
    if (boss.open > 0) {
      boss.open -= 1;
      boss.stunned = false;
      if (boss.open === 0) say(s, 'info', def.text.mended);
    }
    const move = pattern[boss.step];
    boss.raised = null;
    if (move === 'punch') {
      const roll = d20(turn.dodging ? -1 : 0, rng);
      const crit = roll === 20;
      const hit = crit || (roll !== 1 && roll + boss.attack >= hero.ac);
      say(s, 'boss', `${def.moves.punch.name.toUpperCase()}: ${roll}+${boss.attack} = ${roll + boss.attack} against your AC ${hero.ac}. ${crit ? 'CRITICAL HIT!' : hit ? 'Hit.' : 'Miss.'}`, { move });
      if (hit) hurtHero(s, rollDice(boss.dice.punch, rng, { crit }), def.moves.punch.type, def.moves.punch.name);
    } else if (move === 'sweep' || move === 'express') {
      say(s, 'boss', def.moves[move].line, { move, type: def.moves[move].type });
      if (move === 'express') learn(s, 'express');
      const save = heroSave(s, rng);
      const full = rollDice(boss.dice[move], rng);
      say(s, 'info', `${save.text}. ${save.ok ? 'Half damage.' : 'Failed.'}`);
      hurtHero(s, save.ok ? Math.floor(full / 2) : full, def.moves[move].type, def.moves[move].name);
    } else if (move === 'signal') {
      boss.raised = 'signal';
      say(s, 'tell', def.text.signal);
    } else {
      boss.raised = 'trap';
      say(s, 'tell', def.text.trap);
    }
    boss.step = (boss.step + 1) % pattern.length;
  }
  s.round += 1;
  s.turn = freshTurn();
  settle(s);
}
