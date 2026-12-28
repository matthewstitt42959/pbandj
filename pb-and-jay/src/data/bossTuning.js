// Sizes the boss to one character by playing quick simulated fights, and holds the
// simulated players the tests use to prove the fight is hard but beatable.
import { CONDUCTOR, WEAPONS, breaksGuard, availableLoadout, averageDice, baselineDamage, createBattle, act, legalActions } from './bossBattle';
import { SPELLS } from '../../server/spellData';
import { getHitDie, calculateMaxHP } from '../utils/characterUtils';
import { CLASSES, CLASS_PRIMARY_ABILITIES } from './dnd2024';

/** Small seeded generator so test results never wobble. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A sensible character of any class and level, built the way the character wizard builds one. */
export function sampleCharacter(cls, level = 1) {
  const primary = (CLASS_PRIMARY_ABILITIES[cls] ?? []).map(a => a.toLowerCase().slice(0, 3));
  const order = [...new Set([...primary, 'dex', 'con', 'wis', 'str', 'int', 'cha'])];
  const scores = Object.fromEntries(order.map((k, i) => [k, [17, 15, 13, 12, 10, 8][i]]));
  scores[order[0]] = Math.min(20, 17 + Math.floor(level / 4));
  const maxHp = calculateMaxHP(getHitDie(cls), scores.con, level);
  const title = CLASSES.find(c => c.id === cls)?.name;
  const mine = SPELLS.filter(s => s.classes.includes(title));
  return {
    id: cls, name: title, class: cls, species: 'human', level, abilityScores: scores, maxHp, hp: maxHp,
    ac: 10 + Math.floor((scores.dex - 10) / 2), skills: { stealth: 1, perception: 1 },
    spells: mine.map(s => s.name), fightingStyle: cls === 'fighter' ? 'great-weapon-fighting' : null,
  };
}

const bestSummon = opts => opts.spells.filter(s => s.summon).sort((a, b) => b.level - a.level)[0];

/** The ways of playing worth measuring for this character: 'caller' is an expert who opens with a summoning spell. */
export const approaches = character => ['expert', 'naive', ...(bestSummon(availableLoadout(character)) ? ['caller'] : [])];

export function playOut(character, skill, rng, bossHp, foe = CONDUCTOR) {
  const opts = availableLoadout(character);
  const summon = skill === 'caller' ? bestSummon(opts) : null;
  const byDamage = [...opts.weapons].sort((a, b) => averageDice(WEAPONS[b].dice) - averageDice(WEAPONS[a].dice));
  const spellRank = opts.spells.filter(s => !s.summon && !s.mends).sort((a, b) => b.level - a.level || averageDice(b.dice) - averageDice(a.dice));
  const cantrip = spellRank.find(s => s.level === 0);
  const nuke = summon ? cantrip : spellRank.find(s => s.level > 0 && (s.half || !s.save)) ?? cantrip;
  const expert = skill === 'expert' || skill === 'caller';
  const breaks = id => breaksGuard(WEAPONS[id], foe);
  const breaker = byDamage.find(breaks);
  const plain = byDamage.find(id => !breaks(id));
  const breakSpell = spellRank.find(s => breaksGuard(s, foe));
  const weapons = expert ? [plain, breaker ?? byDamage.find(id => id !== plain)] : byDamage.slice(0, 2);
  let state = createBattle(character, {
    weapons, spells: (summon ? [summon.name, cantrip?.name] : expert && !breaker && breakSpell ? [breakSpell.name, cantrip?.name] : [nuke?.name, cantrip?.name]).filter(Boolean),
    items: expert ? ['flask', 'draught'] : ['draught', 'shot'],
  }, rng, { bossHp, boss: foe });

  for (let guard = 0; state.status === 'player' && guard < 300; guard++) {
    const legal = legalActions(state);
    const can = (type, id) => legal.find(a => a.type === type && (id === undefined || a.id === id));
    const { hero, boss } = state;
    const hurt = hero.hp < hero.maxHp * 0.5;
    const healing = ['secondWind', 'layOnHands', 'healingWord'].includes(hero.power);
    let move = null;
    if (can('power') && (healing ? hurt : true)) move = can('power');
    if (!move && summon) move = can('spell', summon.name);
    if (!move && hurt) move = can('item', 'draught');
    if (!move && expert && boss.raised === 'signal') move = can('item', 'flask') ?? (breaker ? can('attack', breaker) : breakSpell && can('spell', breakSpell.name));
    if (!move && skill === 'careful' && boss.raised) move = can('defend');
    if (!move && !hurt) move = can('item', 'shot');
    if (!move) {
      const caster = hero.cast && !hero.raging;
      // Few slots: save them for the opening. Plenty: never stop casting.
      const slotsLeft = nuke ? hero.slots.reduce((n, c, i) => n + (i + 1 >= nuke.level ? c : 0), 0) : 0;
      const useCantrip = expert && slotsLeft < 5 && boss.open === 0;
      const trapSafe = !(expert && boss.raised === 'trap');
      if (caster) move = (trapSafe && !useCantrip && nuke && can('spell', nuke.name)) || (cantrip && can('spell', cantrip.name));
      if (!caster || !move) move = can('attack', weapons[0]);
    }
    state = act(state, move, rng);
  }
  return state;
}

export function winRate(character, skill, runs, bossHp, seed = 1, foe = CONDUCTOR) {
  const rng = seeded(seed);
  let wins = 0;
  let rounds = 0;
  for (let i = 0; i < runs; i++) {
    const end = playOut(character, skill, rng, bossHp, foe);
    if (end.status === 'won') wins += 1;
    rounds += end.round;
  }
  return { wins: wins / runs, rounds: rounds / runs };
}

/**
 * Boss HP at which the best simulated play of this character wins about as often as the boss's winRate says.
 * Same character in, same number out.
 */
export function tuneBossHp(character, foe = CONDUCTOR, runs = 100) {
  const base = baselineDamage(character);
  const ways = approaches(character);
  let low = base;
  let high = base * 20;
  for (let i = 0; i < 7; i++) {
    const mid = (low + high) / 2;
    // Whichever approach does best sets the bar, so brute force never beats reading the tells.
    const best = Math.max(...ways.map(k => winRate(character, k, runs, Math.round(mid), 7 + i, foe).wins));
    if (best > foe.winRate) low = mid;
    else high = mid;
  }
  return Math.max(4, Math.round((low + high) / 2));
}
