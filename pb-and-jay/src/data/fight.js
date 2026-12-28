// Campaign fights: the whole party against real monsters (monsters.js), with D&D rules.
// Pure functions: no React, no database. Randomness comes in through `rng`. The server runs the
// real fight, so nobody can choose their own rolls; the browser uses the same code to work out
// what you can do on your turn and to estimate the odds beforehand.
//
// Flow: createFight() -> takeTurn() until state.status is 'won' or 'lost'. One call plays one
// player's whole turn, then every monster and companion up to the next player. `beats` is what
// happened, in order: the server turns each one into a post.
import { SPELL_EFFECTS, kindOf } from './spellEffects.js';
import { POTIONS, gearOf } from './shop.js';
import {
  POWERS, WEAPONS, averageDice, availableLoadout, buildHero, cantripDice, mendDice, rollDice, signed, slotIndex, weaponMod,
} from './bossBattle.js';
import { MONSTERS } from './monsters.js';

export const MAX_PARTY = 8;
const PHYSICAL = ['bludgeoning', 'piercing', 'slashing'];
const HEALS_OTHERS = ['healingWord', 'layOnHands'];
const ROUND_LIMIT = 60;

const roll20 = rng => 1 + Math.floor(rng() * 20);
/** Any number of reasons for and against still makes one advantage, one disadvantage, or neither. */
function d20(rng, adv, dis) {
  const a = roll20(rng);
  if (Boolean(adv) === Boolean(dis)) return a;
  const b = roll20(rng);
  return adv ? Math.max(a, b) : Math.min(a, b);
}
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

// ── Setting up ──────────────────────────────────────────────────────────────
/** A campaign character, ready to fight. The saved character is not changed. */
function heroUnit(character, spellbook, rested) {
  const hero = buildHero(character);
  const kit = availableLoadout(spellbook?.length ? { ...character, spellbook } : character, true);
  const skill = (key, ability) => hero.mods[ability] + ((character.skills?.[key] ?? 0) > 0 ? hero.prof : 0);
  const area = name => /\b(?:each|every|all) (?:creature|target|enem)|creatures (?:in|within)/i.test((spellbook ?? []).find(s => s.name === name)?.description ?? '');
  const gear = gearOf(character.gear);
  // Healing Word already is the quick heal, so knowing a quick mending spell makes that one stronger.
  const quick = hero.power === 'healingWord' ? kit.spells.find(s => s.quick && s.level === 1 && !s.everyone) : null;
  return {
    ...hero, edge: gear.edge, ac: hero.ac + gear.armor, id: character.id, kind: 'hero', ownerId: character.userId, ai: Boolean(character.isAiCharacter),
    hp: rested ? hero.maxHp : Math.min(hero.maxHp, Math.max(0, character.hp ?? hero.maxHp)),
    powerUses: Math.min(99, hero.powerUses), // Infinity doesn't survive being saved
    weapons: [...new Set([...kit.weapons, ...gear.weapons])], ...(quick && { word: { name: quick.name, dice: quick.dice } }), spells: kit.spells.filter(s => s !== quick).map(s => ({ ...s, ...(!s.summon && !s.mends && !s.effect && area(s.name) && { area: true }) })),
    escape: Math.max(skill('athletics', 'str'), skill('acrobatics', 'dex')), medicine: skill('medicine', 'wis'),
    heldBy: null, dodging: false, stable: false, dead: false, saved: 0, failed: 0,
  };
}

function monsterUnit(key, n, count, called) {
  const def = MONSTERS[key];
  return { id: `m${n}`, kind: 'monster', def: key, name: count > 1 ? `${called} ${n}` : called, hp: def.hp, maxHp: def.hp, holding: [], hurtBy: {}, inked: 0, inkUsed: false, burstReady: true };
}

/**
 * `label` lets the story call the monster something else ("Kimerian warlord" for an ogre).
 * `bag` is how many potions they carry, as { potion: 2 }.
 * `told` means the Dungeon Master has already described it turning up. Without rest, anyone at 0 HP sits it out.
 */
export function createFight({ characters, spellbook, monster, count = 1, rested = true, label, place, told = false, bag }, rng = Math.random) {
  const def = MONSTERS[monster];
  const name = label || def.name;
  const plural = label ? (/s$/i.test(label) ? label : `${label}s`) : def.plural;
  const heroes = characters.filter(c => rested || (c.hp ?? 1) > 0).slice(0, MAX_PARTY).map(c => heroUnit(c, spellbook, rested));
  const monsters = Array.from({ length: count }, (_, i) => monsterUnit(monster, i + 1, count, name));
  const state = { status: 'active', monster, name, plural, place: place ?? (def.sea ? 'water' : 'city'), round: 1, turn: -1, order: [], units: {}, beats: [], hurt: 0, ...(bag && { bag }) };
  for (const u of [...heroes, ...monsters]) state.units[u.id] = u;
  const pack = roll20(rng) + def.mods.dex; // one roll for all the monsters
  const rolls = [...heroes.map(h => ({ id: h.id, name: h.name, at: roll20(rng) + h.mods.dex, tie: h.mods.dex })), ...monsters.map(m => ({ id: m.id, name: m.name, at: pack, tie: -9 }))];
  rolls.sort((a, b) => b.at - a.at || b.tie - a.tie);
  state.order = rolls.map(r => r.id);
  beat(state, null, told || label ? (count > 1 ? `${count} ${plural}.` : '') : def.intro);
  const shown = rolls.filter(r => r.id === 'm1' || !state.units[r.id].def).map(r => `${r.id === 'm1' && count > 1 ? plural : r.name} ${r.at}`);
  line(state, `Initiative: ${shown.join(', ')}.`);
  if (!standing(state).length) { state.status = 'lost'; return state; }
  advance(state, rng);
  return state;
}

// ── Reading the state ───────────────────────────────────────────────────────
export const heroesOf = s => Object.values(s.units).filter(u => u.kind === 'hero');
export const monstersOf = s => Object.values(s.units).filter(u => u.kind === 'monster');
const alive = s => monstersOf(s).filter(m => m.hp > 0);
const standing = s => heroesOf(s).filter(h => h.hp > 0);
const edge = h => h.edge ?? 0; // from the shop
export const isDown = h => h.hp <= 0 && !h.dead;
/** Whose turn it is, or null once the fight is over. */
export const current = s => (s.status === 'active' ? s.units[s.order[s.turn]] : null);

/** Everything the hero whose turn it is can do, as { actions, bonus }. */
export function options(s) {
  const h = current(s);
  if (!h || h.kind !== 'hero') return { actions: [], bonus: null };
  const foes = alive(s).map(m => m.id);
  const others = heroesOf(s).filter(o => o.id !== h.id && !o.dead);
  const actions = h.weapons.map(id => ({ type: 'attack', id, name: WEAPONS[id].name, targets: foes }));
  if (!h.raging) {
    for (const spell of h.spells) {
      if (spell.level > 0 && slotIndex(h, spell.level) < 0) continue;
      if (spell.summon && h.called?.name === spell.name) continue;
      if (spell.effect) {
        const { targets, any } = reach(s, h, spell.name);
        if (any) actions.push({ type: 'spell', effect: true, id: spell.name, name: spell.name, targets });
        continue;
      }
      if (spell.mends) {
        const helped = needing(s, h, spell).map(o => o.id);
        if (helped.length) actions.push({ type: 'spell', mends: spell.mends, id: spell.name, name: spell.name, targets: spell.everyone ? [] : helped });
        continue;
      }
      actions.push({ type: 'spell', id: spell.name, name: spell.name, targets: spell.summon || spell.area ? [] : foes });
    }
  }
  if (h.heldBy) actions.push({ type: 'escape', name: 'Break free', targets: [] });
  else actions.push({ type: 'defend', name: 'Defend', targets: [] }); // no dodging while something holds you
  const thirsty = [h, ...others].filter(o => o.hp < o.maxHp).map(o => o.id);
  for (const [id, p] of Object.entries(POTIONS)) if (s.bag?.[id] > 0 && thirsty.length) actions.push({ type: 'potion', id, name: `${p.name} (${s.bag[id]} left)`, targets: thirsty });
  const inTrouble = others.filter(o => (isDown(o) && !o.stable) || (o.hp > 0 && o.heldBy)).map(o => o.id);
  if (inTrouble.length) actions.push({ type: 'help', name: 'Help a friend', targets: inTrouble });

  let bonus = null;
  const ready = h.powerUses > 0 && !(h.power === 'healingWord' && slotIndex(h, 1) < 0) && !(h.power === 'hide' && (h.hidden || h.heldBy)) && !(h.raging && h.power === 'rage');
  if (ready) {
    const hurt = [h, ...others].filter(o => o.hp < o.maxHp).map(o => o.id);
    const targets = HEALS_OTHERS.includes(h.power) ? hurt : [];
    if (!HEALS_OTHERS.includes(h.power) || targets.length) bonus = { ...POWERS[h.power], text: `${POWERS[h.power].text.replace(/^Bonus action[.,]\s*/, '')}${h.word ? ` ${h.word.name} adds ${h.word.dice}.` : ''}`, targets };
  }
  return { actions, bonus };
}

/** Who a mending spell would do something for. */
function needing(s, h, spell) {
  const all = heroesOf(s);
  if (spell.mends === 'raise') return all.filter(o => o.dead);
  if (spell.mends === 'steady') return all.filter(o => isDown(o) && !o.stable);
  return all.filter(o => !o.dead && o.hp < o.maxHp);
}
/** Whether there is a slot left for this action after a healing word as the bonus. */
function bothSlots(h, action) {
  const level = action.type === 'spell' ? h.spells.find(x => x.name === action.id).level : 0;
  if (!level || h.power !== 'healingWord') return true;
  const slots = [...h.slots];
  slots[slotIndex(h, 1)] -= 1;
  return slotIndex({ slots }, level) >= 0;
}

// ── Playing a turn ──────────────────────────────────────────────────────────
/**
 * Plays the current hero's turn: `turn` is { action: { type, id, target }, bonus?: { target }, words? }.
 * Returns the new state, or { error } in words a player can act on.
 */
export function takeTurn(prev, turn, rng = Math.random) {
  const { actions, bonus } = options(prev);
  if (!actions.length) return { error: 'It is not a hero\'s turn.' };
  const wanted = turn?.action ?? {};
  const action = actions.find(a => a.type === wanted.type && (a.id ?? null) === (wanted.id ?? null));
  if (!action) return { error: 'You can\'t do that right now.' };
  const target = choose1(action.targets, wanted.target);
  if (target === undefined) return { error: 'Pick who that is aimed at.' };
  let bonusTarget;
  if (turn.bonus) {
    if (!bonus) return { error: 'You have no bonus action to use.' };
    if (!bothSlots(current(prev), action)) return { error: `You only have a spell slot for one of those: ${bonus.name} or ${action.name}.` };
    bonusTarget = choose1(bonus.targets, turn.bonus.target);
    if (bonusTarget === undefined) return { error: `Pick who gets ${bonus.name}.` };
  }

  const s = structuredClone(prev);
  s.beats = [];
  const h = current(s);
  beat(s, h.id, '', turn.words);
  h.dodging = false;
  h.prone = false; // back on their feet
  if (turn.bonus && h.power !== 'flurry') spendPower(s, h, bonusTarget, rng);
  if (action.type === 'attack') attack(s, h, WEAPONS[action.id], target, rng);
  else if (action.type === 'spell') cast(s, h, h.spells.find(x => x.name === action.id), target, rng);
  else if (action.type === 'defend') { h.dodging = true; line(s, `${h.name} watches it closely and gets ready to move. Attacks against ${h.name} have disadvantage.`); }
  else if (action.type === 'potion') { s.bag[action.id] -= 1; heal(s, s.units[target], POTIONS[action.id].dice, target === h.id ? `${h.name} drinks a ${POTIONS[action.id].name}` : `${h.name} gets a ${POTIONS[action.id].name} into ${s.units[target].name}`, rng); }
  else if (action.type === 'escape') breakFree(s, h, h, rng);
  else help(s, h, s.units[target], rng);
  if (turn.bonus && h.power === 'flurry') spendPower(s, h, target, rng);
  if (action.type === 'attack' || (action.type === 'spell' && !action.mends && !action.effect)) {
    for (const fx of (h.fx ?? []).filter(f => f.breaks)) { line(s, `${h.name} is seen again.`); if (fx.conc) drop(s, s.units[fx.by]); }
  }
  spirits(s, h, target, rng);
  if (!turn.words) narrate(prev, s, h, action, rng);
  if (!ended(s)) advance(s, rng);
  return s;
}
/** undefined = they still have to choose; null = nothing to aim at. */
const choose1 = (targets, wanted) => (!targets.length ? null : targets.includes(wanted) ? wanted : targets.length === 1 && wanted == null ? targets[0] : undefined);

/** Plays monsters, companions and anyone who is down, until a player has to decide something. */
function advance(s, rng) {
  while (s.status === 'active') {
    s.turn += 1;
    if (s.turn >= s.order.length) { s.turn = 0; s.round += 1; }
    if (s.round > ROUND_LIMIT) { s.status = 'lost'; beat(s, null, 'Nobody can lift an arm any more. You have to fall back.'); return; }
    const u = current(s);
    if (u.kind === 'monster') { if (u.hp > 0) { monsterTurn(s, u, rng); shake(s, u, rng); } }
    else if (isDown(u)) deathSave(s, u, rng);
    else if (!u.dead) {
      freshen(s, u);
      if (!u.ai) return;
      const played = takeTurn({ ...s, beats: [] }, autoTurn(s), rng); // plays on from here, all the way to the next player
      const before = s.beats;
      Object.assign(s, played, { beats: [...before, ...played.beats] });
      return;
    }
    if (ended(s)) return;
  }
}

function ended(s) {
  if (s.status !== 'active') return true;
  const { name, plural } = s;
  const wet = MONSTERS[s.monster].sea;
  if (!alive(s).length) {
    s.status = 'won';
    const fallen = heroesOf(s).filter(isDown);
    beat(s, null, `${monstersOf(s).length > 1 ? `The last of the ${plural}` : `The ${name}`} ${wet ? 'shudders, lets go of the world, and sinks. The water goes quiet.' : 'goes down and does not get up. It is suddenly very quiet.'}`);
    for (const h of fallen) { h.hp = 1; line(s, `${h.name} is helped back up, barely: 1 HP.`); }
  } else if (!standing(s).length) {
    s.status = 'lost';
    beat(s, null, wet ? 'Nobody is left standing. The water closes over all of it.' : 'Nobody is left standing.');
  }
  return s.status !== 'active';
}

function beat(s, by, text = '', words) { s.beats.push({ by, round: s.round, ...(words && { words }), lines: text ? [text] : [] }); }
function line(s, text) { s.beats.at(-1).lines.push(text); }
const dice = text => `🎲 ${text}`;

// What a turn looked like, for companions and for players who only picked a move.
const TOLD = {
  melee: {
    kill: ['{h} plants a boot on {f} and finishes it.', '{h} waits for the gap, takes it, and {f} stops moving.', 'One clean stroke from {h}. {f} drops.'],
    hit: ['{h} steps in and makes it count.', '{h} meets {f} head on and opens it up.', '{h} gets in close, closer than anyone should, and strikes.', 'Half blind with sweat, {h} swings anyway and feels it land.'],
    miss: ['{h} swings hard and hits nothing.', '{h} cuts only the dark.', '{f} rolls away from {h} as if it saw that coming.', '{h} slips, swears, and recovers.'],
  },
  ranged: {
    kill: ['{h} lets out a breath, lets go, and {f} falls.', 'The last shot is from {h}. It is enough.'],
    hit: ['{h} braces and puts one into {f}.', '{h} waits half a breath, then fires.', '{h} finds the soft part of {f}.'],
    miss: ['{f} moves just as {h} fires.', '{h} rushes it. Wide.', 'The shot from {h} kicks up dirt a foot from {f}.'],
  },
  spell: {
    kill: ['{h} says the last word quietly, and {f} comes apart.', 'Light, then silence. {h} lowers a shaking hand.'],
    hit: ['The air bends around {h}, and {f} pays for it.', '{h} drags the power up and throws it.', 'For a second everything is lit, and {h} is at the middle of it.'],
    miss: ['The words are right. The aim is not. {h} watches it fizzle out in the dark.', 'The power leaves {h} and finds nobody.', '{f} ducks under the worst of it.'],
  },
};
function narrate(before, s, h, action, rng) {
  if ((action.type !== 'attack' && action.type !== 'spell') || action.mends || action.effect) return;
  const lost = alive(before).map(m => ({ m: s.units[m.id], by: m.hp - s.units[m.id].hp })).sort((a, b) => b.by - a.by)[0];
  if (action.type === 'spell' && h.called?.name === action.id && before.units[h.id].called?.name !== action.id) return; // calling a spirit has its own line
  const kind = action.type === 'spell' ? 'spell' : WEAPONS[action.id].ranged ? 'ranged' : 'melee';
  const told = pick(TOLD[kind][lost.by <= 0 ? 'miss' : lost.m.hp <= 0 ? 'kill' : 'hit'], rng);
  const foe = monstersOf(s).length > 1 ? lost.m.name : `the ${lost.m.name}`;
  s.beats.at(-1).lines.unshift(told.replaceAll('{h}', h.name).replaceAll('{f}', foe).replace(/^./, c => c.toUpperCase()));
}

// ── Heroes ──────────────────────────────────────────────────────────────────
const bestFoe = (s, id) => (s.units[id]?.kind === 'monster' && s.units[id].hp > 0 ? s.units[id] : alive(s).sort((a, b) => a.hp - b.hp)[0]);

function spendPower(s, h, targetId, rng) {
  h.powerUses -= 1;
  const t = s.units[targetId];
  switch (h.power) {
    case 'rage': h.raging = true; line(s, `${h.name} stops holding it in. RAGE.`); break;
    case 'secondWind': heal(s, h, `1d10+${h.level}`, `${h.name} finds a second wind`, rng); break;
    case 'layOnHands': heal(s, t, `1d1+${h.level * 5 - 1}`, `${h.name} presses a hand to the wound`, rng); break;
    case 'healingWord': h.slots[slotIndex(h, 1)] -= 1; heal(s, t, [`2d4+${Math.max(0, h.mods[h.cast])}`, h.word?.dice], `${h.name} speaks a healing word`, rng); break;
    case 'mark': h.marked = true; line(s, `${h.name} marks the target. Every hit will bite deeper.`); break;
    case 'spirit': h.spirit = true; line(s, `${h.name} pulls a bound spirit through the seam.`); break;
    case 'surge': h.surging = true; line(s, `Magic floods up in ${h.name}. Spell attacks have advantage.`); break;
    case 'ward': h.temp = h.level * 2 + Math.max(0, h.mods[h.cast]); line(s, `A ward settles over ${h.name}: ${h.temp} temporary HP.`); break;
    case 'hide': {
      const roll = roll20(rng) + h.stealth;
      h.hidden = roll >= 12;
      line(s, dice(`${h.name} hides: Stealth ${roll} against 12. ${h.hidden ? 'It loses track of them.' : 'It sees them fine.'}`));
      break;
    }
    case 'flurry': for (let i = 0; i < 2 && alive(s).length; i++) swing(s, h, { ...WEAPONS.fists, name: 'Flurry', type: 'force' }, bestFoe(s, targetId), rng); break;
  }
}

function heal(s, t, amount, lead, rng) {
  const got = Math.min(t.maxHp - t.hp, [amount].flat().filter(Boolean).reduce((n, d) => n + rollDice(d, rng), 0));
  const wasDown = t.hp <= 0;
  t.hp += got;
  Object.assign(t, { stable: false, saved: 0, failed: 0 });
  line(s, `${lead}. ${t.name} recovers ${got} HP (${t.hp}/${t.maxHp})${wasDown ? ' and gets back up' : ''}.`);
}

function attack(s, h, weapon, targetId, rng) {
  let swings = h.attacks;
  if (h.style === 'two-weapon-fighting' && weapon.light) swings += 1;
  if (has(h, 'haste')) swings += 1;
  for (let i = 0; i < swings && alive(s).length; i++) swing(s, h, weapon, bestFoe(s, targetId), rng);
}

function heroAdvantage(s, h, foe) {
  const adv = h.hidden || has(h, 'unseen') || has(h, 'aimed') || has(foe, 'open');
  h.hidden = false;
  if (has(h, 'aimed')) drop(s, h);
  return [adv, h.heldBy || foe.inked > 0];
}

function swing(s, h, w, foe, rng) {
  const def = MONSTERS[foe.def];
  const mod = weaponMod(h, w);
  const bonus = mod + h.prof + edge(h) + rallied(h, rng) + (h.style === 'archery' && w.ranged ? 2 : 0);
  const [adv, dis] = heroAdvantage(s, h, foe);
  const roll = d20(rng, adv, dis);
  const crit = roll === 20;
  const lead = `${w.name} at ${foe.name}: ${roll}${signed(bonus)} = ${roll + bonus} against AC ${def.ac}`;
  if (roll === 1 || (!crit && roll + bonus < def.ac)) { line(s, dice(`${lead}. Miss.`)); return; }
  let dmg = rollDice(w.dice, rng, { crit, rerollLow: h.style === 'great-weapon-fighting' && w.twoHanded }) + mod + edge(h);
  if (h.raging && w.ability === 'str') dmg += h.level >= 16 ? 4 : h.level >= 9 ? 3 : 2;
  if (h.style === 'dueling' && !w.twoHanded) dmg += 2;
  if (h.marked) dmg += rollDice('1d6', rng, { crit });
  const flanked = standing(s).some(o => o.id !== h.id);
  if (h.cls === 'rogue' && !(dis && !adv) && (adv || flanked) && h.sneakAt !== `${s.round}`) { dmg += rollDice(`${Math.ceil(h.level / 2)}d6`, rng, { crit }); h.sneakAt = `${s.round}`; }
  wound(s, h, foe, Math.max(1, dmg), w.type, lead, crit, rng, w.type !== 'force');
}

function spirits(s, h, targetId, rng) {
  const all = [h.spirit && ['bound spirit', cantripDice({ level: 0, dice: '1d6' }, h.level)], h.called && [`${h.called.size} spirit`, h.called.dice], h.blade && [h.blade.name, h.blade.dice]].filter(Boolean);
  for (const [name, hits] of all) {
    const foe = bestFoe(s, targetId);
    if (!foe) return;
    const bonus = h.prof + h.mods[h.cast] + edge(h);
    const roll = d20(rng, has(foe, 'open'), foe.inked > 0);
    const crit = roll === 20;
    const lead = `The ${name} at ${foe.name}: ${roll}${signed(bonus)} = ${roll + bonus} against AC ${MONSTERS[foe.def].ac}`;
    if (roll === 1 || (!crit && roll + bonus < MONSTERS[foe.def].ac)) line(s, dice(`${lead}. Miss.`));
    else wound(s, h, foe, rollDice(hits, rng, { crit }), 'force', lead, crit, rng);
  }
}

function mend(s, h, spell, targetId, rng) {
  const needy = needing(s, h, spell);
  const t = s.units[targetId];
  if (!spell.everyone && !needy.includes(t)) { line(s, `${h.name} casts ${spell.name}, but ${t.name} no longer needs it.`); return; } // a healing word got there first
  if (spell.mends === 'steady') { t.stable = true; line(s, `${h.name} casts ${spell.name}. ${t.name} is stable, but still out.`); }
  else if (spell.mends === 'raise') { Object.assign(t, { dead: false, hp: 1, stable: false, saved: 0, failed: 0 }); line(s, `${h.name} casts ${spell.name}. ${t.name} gasps and is back: 1/${t.maxHp} HP.`); }
  else if (spell.everyone) {
    line(s, `${h.name} casts ${spell.name}.`);
    for (const o of needy.sort((a, b) => a.hp - b.hp).slice(0, 6)) heal(s, o, mendDice(h, spell), 'Warmth spreads', rng);
  } else heal(s, t, mendDice(h, spell), `${h.name} casts ${spell.name}`, rng);
}

function cast(s, h, spell, targetId, rng) {
  if (spell.level > 0) h.slots[slotIndex(h, spell.level)] -= 1;
  if (spell.summon) {
    h.called = { name: spell.name, size: spell.summon, dice: spell.dice };
    line(s, `${h.name} casts ${spell.name}. The seam tears and a ${spell.summon} spirit climbs through.`);
    return;
  }
  if (spell.effect) { enchant(s, h, spell.name, targetId, rng); return; }
  if (spell.mends) { mend(s, h, spell, targetId, rng); return; }
  const toHit = h.prof + h.mods[h.cast] + edge(h);
  const amount = cantripDice(spell, h.level);
  const mark = crit => (h.marked ? rollDice('1d6', rng, { crit }) : 0);
  for (const foe of spell.area ? alive(s) : [bestFoe(s, targetId)]) {
    const def = MONSTERS[foe.def];
    if (spell.save) {
      const dc = 8 + toHit;
      const roll = roll20(rng) + (def.saves?.[spell.save] ?? def.mods[spell.save]);
      const lead = `${spell.name}: ${foe.name} rolls ${roll} against DC ${dc}`;
      const full = rollDice(amount, rng) + (roll < dc ? mark(false) : 0);
      const dmg = roll < dc ? full : spell.half ? Math.floor(full / 2) : 0;
      if (dmg) wound(s, h, foe, dmg, spell.type, `${lead} and ${roll < dc ? 'fails' : 'saves'}`, false, rng);
      else line(s, dice(`${lead}. It shrugs it off.`));
    } else if (spell.auto) wound(s, h, foe, rollDice(amount, rng) + mark(false), spell.type, `${spell.name} cannot miss ${foe.name}`, false, rng);
    else {
      for (let i = 0; i < (spell.rays ?? 1); i++) {
        const at = bestFoe(s, foe.id);
        if (!at) return;
        const ac = MONSTERS[at.def].ac;
        const [adv, dis] = heroAdvantage(s, h, at);
        const plus = toHit + rallied(h, rng);
        const roll = d20(rng, adv || h.surging, dis);
        const crit = roll === 20;
        const lead = `${spell.name} at ${at.name}: ${roll}${signed(plus)} = ${roll + plus} against AC ${ac}`;
        if (roll === 1 || (!crit && roll + plus < ac)) line(s, dice(`${lead}. Miss.`));
        else wound(s, h, at, rollDice(amount, rng, { crit }) + mark(crit), spell.type, lead, crit, rng);
      }
    }
  }
}

// ── Lasting magic (spellEffects.js) ─────────────────────────────────────────
// Everyone keeps a list of what is on them: `fx` = [{ by, spell, conc, ...marks }]. A caster who is
// concentrating has `conc` = the spell's name; a zone or blade they keep up is on the caster.
const has = (u, mark) => Boolean(u.fx?.some(f => f[mark]));
const rallied = (h, rng) => (has(h, 'toHit') ? rollDice('1d4', rng) : 0);
export const armorOf = h => Math.max(h.ac, ...(h.fx ?? []).map(f => Math.max(f.acLeast ?? 0, f.acBase ? f.acBase + h.mods.dex : 0))) + (has(h, 'ac') ? 2 : 0);
const saveOf = (m, save) => MONSTERS[m.def].saves?.[save] ?? MONSTERS[m.def].mods[save];
const spellDc = h => 8 + h.prof + h.mods[h.cast] + edge(h);
const under = (u, spell) => Boolean(u.fx?.some(f => f.spell === spell));
/** What is on someone, for the screen. */
export const notesOn = u => (u.fx ?? []).map(f => (f.images ? `${f.images} doubles` : SPELL_EFFECTS[f.spell]?.note)).filter(Boolean);

/** Who a spell could be aimed at: { targets, any }. No targets but `any` means it picks for itself. */
function reach(s, h, name) {
  const e = SPELL_EFFECTS[name];
  if (e.auto || (e.conc && h.conc === name)) return { targets: [], any: false };
  if (e.blade) return { targets: [], any: h.blade?.spell !== name };
  if (e.onlyVs && !e.onlyVs.includes(kindOf(s.monster))) return { targets: [], any: false };
  if (e.foe || e.zone) {
    const f = e.foe ?? e.zone;
    const kind = kindOf(s.monster);
    const list = f.not === kind || (f.only && f.only !== kind) ? [] : alive(s).filter(m => !under(m, name)).map(m => m.id);
    return { targets: f.most === 1 ? list : [], any: list.length > 0 };
  }
  const f = e.friend;
  const better = o => !under(o, name) && !(f.temp && o.temp >= f.temp) && !(f.acLeast && armorOf(o) >= f.acLeast) && !(f.acBase && armorOf(o) >= f.acBase + o.mods.dex);
  const list = (f.self ? [h] : standing(s)).filter(better).map(o => o.id);
  return { targets: f.self || f.most > 1 ? [] : list, any: list.length > 0 };
}

/** Ends whatever this caster is concentrating on. */
function drop(s, h) {
  if (!h?.conc) return;
  const name = h.conc;
  h.conc = null;
  for (const u of Object.values(s.units)) if (u.fx) u.fx = u.fx.filter(f => !(f.conc && f.by === h.id && f.spell === name));
  if (h.blade?.spell === name) h.blade = null;
}

function mark(u, h, name, marks) {
  u.fx = [...(u.fx ?? []), { by: h.id, spell: name, ...(SPELL_EFFECTS[name].conc && { conc: true }), ...marks }];
  if (marks.lose && !marks.gas && !marks.odds) u.lost = true; // lets go of whoever it holds
}

function enchant(s, h, name, targetId, rng) {
  const e = SPELL_EFFECTS[name];
  if (e.conc) { drop(s, h); h.conc = name; }
  line(s, `${h.name} casts ${name}.`);
  if (e.blade) { h.blade = { spell: name, name: e.blade.name, dice: `${e.blade.dice}+${Math.max(0, h.mods[h.cast])}` }; return; }
  if (e.friend) {
    const { most, self, temp, ...marks } = e.friend;
    const list = self ? [h] : most === 1 ? [s.units[targetId]] : [...standing(s).filter(o => o.id !== h.id), h].slice(0, most);
    for (const o of list) if (temp) o.temp = Math.max(o.temp, temp); else mark(o, h, name, marks);
    line(s, `${list.map(o => o.name).join(', ')}: ${e.text}`);
    return;
  }
  const f = e.foe ?? e.zone;
  const list = (f.most === 1 ? [bestFoe(s, targetId)] : alive(s).filter(m => !under(m, name)).sort((a, b) => (f.pool ? a.hp - b.hp : b.hp - a.hp))).slice(0, f.most);
  if (e.zone) { for (const m of list) mark(m, h, name, { zone: true }); line(s, `${list.map(m => m.name).join(', ')}: ${e.text}`); return; }
  const { most: _MOST, save, pool, hits, not: _NOT, only: _ONLY, ...marks } = f;
  let left = pool ? rollDice(pool, rng) : 0;
  let caught = 0;
  for (const m of list) {
    let ok;
    if (pool) { ok = m.hp <= left; if (ok) { left -= m.hp; line(s, `${m.name} falls asleep.`); } else break; }
    else if (hits) {
      const [adv, dis] = heroAdvantage(s, h, m);
      const roll = d20(rng, adv, dis);
      const total = roll + h.prof + h.mods[h.cast] + edge(h) + rallied(h, rng);
      ok = roll === 20 || (roll !== 1 && total >= MONSTERS[m.def].ac);
      line(s, dice(`${name} at ${m.name}: ${total} against AC ${MONSTERS[m.def].ac}. ${ok ? e.text.replace(/^On a hit, /, 'Hit: ') : 'Miss.'}`));
    } else if (marks.gas) ok = true;
    else {
      const roll = roll20(rng) + saveOf(m, save);
      ok = roll < spellDc(h);
      line(s, dice(`${m.name} rolls ${roll} against DC ${spellDc(h)}. ${ok ? `It is ${e.note}.` : 'It resists.'}`));
    }
    if (!ok) continue;
    caught += 1;
    mark(m, h, name, { ...marks, save });
    if (m.lost) { for (const id of m.holding.splice(0)) { s.units[id].heldBy = null; line(s, `${s.units[id].name} is free.`); } m.lost = false; }
  }
  if (pool && !caught) line(s, 'They blink, sway, and stay awake.');
  if (!caught && e.conc) h.conc = null;
}

/** The start of a hero's turn. */
function freshen(s, h) {
  if (!h.fx?.length) return;
  for (const f of h.fx) {
    if (f.rounds) f.over = (f.rounds -= 1) <= 0;
    const by = s.units[f.by];
    if (f.tempEach) h.temp = Math.max(h.temp, by.mods[by.cast], 1);
  }
  h.fx = h.fx.filter(f => !f.over);
}

/** The start of a monster's turn: what hurts it, and whether it loses the turn. */
function suffer(s, m, rng) {
  for (const f of (m.fx ?? []).filter(x => x.zone)) {
    const { zone } = SPELL_EFFECTS[f.spell];
    const h = s.units[f.by];
    const full = rollDice(zone.dice, rng);
    const roll = zone.save ? roll20(rng) + saveOf(m, zone.save) : 0;
    const saved = Boolean(zone.save) && roll >= spellDc(h);
    wound(s, h, m, saved ? Math.floor(full / 2) : full, zone.type, zone.save ? `${f.spell}: ${m.name} rolls ${roll} against DC ${spellDc(h)}` : f.spell, false, rng);
    if (m.hp <= 0) return true;
  }
  for (const f of (m.fx ?? []).filter(x => x.lose)) {
    if (f.gas) {
      const roll = roll20(rng) + saveOf(m, f.save);
      const sick = roll < spellDc(s.units[f.by]);
      line(s, dice(`${f.spell}: ${m.name} rolls ${roll} against DC ${spellDc(s.units[f.by])}. ${sick ? 'It retches and loses its turn.' : 'It holds its breath.'}`));
      if (sick) return true;
    } else if (!f.odds || rng() < f.odds) { line(s, `${m.name} is ${SPELL_EFFECTS[f.spell].note} and loses its turn.`); return true; }
  }
  return false;
}

/** The end of a monster's turn: what wears off, or what it shakes off. */
function shake(s, m, rng) {
  if (!m.fx?.length || m.hp <= 0) return;
  for (const f of m.fx) {
    if (f.rounds) f.over = (f.rounds -= 1) <= 0;
    if (!f.again) continue;
    const by = s.units[f.by];
    const roll = roll20(rng) + saveOf(m, f.save);
    f.over = roll >= spellDc(by);
    line(s, dice(`${m.name} against ${f.spell}: ${roll} against DC ${spellDc(by)}. ${f.over ? 'It shakes it off.' : 'It holds.'}`));
  }
  loosen(s, m);
}
/** Takes off whatever is over, and frees a caster who has nobody left to concentrate on. */
function loosen(s, m) {
  const gone = (m.fx ?? []).filter(f => f.over && f.conc);
  if (m.fx) m.fx = m.fx.filter(f => !f.over);
  for (const f of gone) if (!alive(s).some(o => o.fx?.some(x => x.spell === f.spell && x.by === f.by))) s.units[f.by].conc = null;
}

function wound(s, h, foe, raw, type, lead, crit, rng, byWeapon = false) {
  const def = MONSTERS[foe.def];
  const doom = foe.fx?.find(f => f.doom && f.by === h.id);
  if (doom && raw > 0) raw += rollDice(doom.doom, rng);
  const none = def.immune?.includes(type);
  const half = !none && (def.resist?.includes(type) || (byWeapon && def.resistWeapons?.includes(type)));
  const twice = def.vulnerable?.includes(type);
  const dmg = none ? 0 : half ? Math.floor(raw / 2) : twice ? raw * 2 : raw;
  const before = foe.hp;
  foe.hp = Math.max(0, foe.hp - dmg);
  foe.hurtBy[h.id] = (foe.hurtBy[h.id] ?? 0) + dmg;
  if (dmg && (type === 'fire' || type === 'acid')) foe.burned = true;
  let refuses = '';
  if (before > 0 && foe.hp <= 0) {
    if (def.fortitude && type !== 'radiant' && !crit && roll20(rng) + def.mods.con >= 5 + dmg) refuses = 'It gets back up. 1 HP.';
    else if (def.relentless && dmg <= 10 && !foe.shrugged) { foe.shrugged = true; refuses = 'It will not go down. 1 HP.'; }
    if (refuses) foe.hp = 1;
  }
  line(s, dice(`${lead}. ${crit ? 'CRITICAL HIT' : 'Hit'} for ${dmg} ${type}${none ? ' (it can\'t be hurt by that)' : half ? ' (it resists, half damage)' : twice ? ' (double damage)' : ''}. ${refuses || (foe.hp > 0 ? `${foe.name}: ${foe.hp}/${foe.maxHp} HP.` : `${foe.name} is dead.`)}`));
  if (foe.hp <= 0 || (dmg > 0 && has(foe, 'wakes'))) {
    if (foe.hp > 0) line(s, `${foe.name} snaps out of it.`);
    for (const f of foe.fx ?? []) f.over = foe.hp <= 0 || Boolean(f.wakes);
    loosen(s, foe);
  }
  if (foe.hp <= 0) for (const id of foe.holding.splice(0)) { s.units[id].heldBy = null; line(s, `${s.units[id].name} is free.`); }
}

const holdDc = (s, held) => { const def = MONSTERS[s.units[held.heldBy].def]; return def.attacks.find(a => a.grab)?.grab ?? def.burst.grab; };

function breakFree(s, by, held, rng) {
  const dc = holdDc(s, held);
  const roll = roll20(rng) + by.escape;
  const ok = roll >= dc;
  line(s, dice(`${by.name} ${by === held ? 'fights the grip' : `tears at what holds ${held.name}`}: ${roll} against DC ${dc}. ${ok ? `${held.name} is free!` : 'It holds.'}`));
  if (ok) letGo(s, held);
}
function letGo(s, held) {
  const m = s.units[held.heldBy];
  if (m) m.holding = m.holding.filter(id => id !== held.id);
  held.heldBy = null;
}

function help(s, h, friend, rng) {
  if (friend.hp > 0 && !friend.heldBy) { line(s, `${h.name} pulls ${friend.name} upright and stands over them.`); return; } // a healing word got there first
  if (!isDown(friend)) { breakFree(s, h, friend, rng); return; }
  const roll = roll20(rng) + h.medicine;
  friend.stable = roll >= 10;
  line(s, dice(`${h.name} works on ${friend.name}: Medicine ${roll} against DC 10. ${friend.stable ? `${friend.name} is stable, but still out.` : 'The bleeding will not stop.'}`));
}

function deathSave(s, h, rng) {
  if (h.stable) return;
  const roll = roll20(rng);
  beat(s, h.id);
  if (roll === 20) { Object.assign(h, { hp: 1, saved: 0, failed: 0 }); line(s, dice(`${h.name} rolls a death save: 20! Eyes open. Up, with 1 HP.`)); return; }
  if (roll >= 10) h.saved += 1; else h.failed += roll === 1 ? 2 : 1;
  h.stable = h.saved >= 3;
  h.dead = h.failed >= 3;
  line(s, dice(`${h.name} is dying. Death save: ${roll}. ${h.dead ? `${h.name} is gone.` : h.stable ? `${h.name} is stable, but still out.` : `${h.saved} saved, ${h.failed} failed.`}`));
}

// ── Monsters ────────────────────────────────────────────────────────────────
function monsterTurn(s, m, rng) {
  const def = MONSTERS[m.def];
  const say = (text, t) => line(s, text.replaceAll('{m}', monstersOf(s).length > 1 ? m.name : `the ${m.name}`).replaceAll('{t}', t?.name ?? '').replace(/^./, c => c.toUpperCase()));
  beat(s, m.id);
  if (m.inked > 0) m.inked -= 1;
  if (def.regen && !m.burned && m.hp < m.maxHp) {
    const got = Math.min(def.regen, m.maxHp - m.hp);
    m.hp += got;
    line(s, `${m.name}'s wounds close. It heals ${got} HP (${m.hp}/${m.maxHp}). Fire or acid would stop that.`);
  }
  m.burned = false;
  if (suffer(s, m, rng)) return;

  if (def.burst) {
    // Whoever it is already drowning gets hurt first.
    for (const id of m.holding) hurt(s, s.units[id], rollDice(def.burst.dice, rng), def.burst.type, `${def.burst.name} still has ${s.units[id].name}`, rng);
    if (!standing(s).length) return;
    if (!m.burstReady) m.burstReady = 1 + Math.floor(rng() * 6) >= def.burst.recharge;
    if (m.burstReady && !m.holding.length) {
      m.burstReady = false;
      say(def.burst.text);
      const targets = standing(s).sort(() => rng() - 0.5).slice(0, def.burst.targets);
      for (const t of targets) {
        const roll = d20(rng, t.dodging && def.burst.save === 'dex', t.heldBy && def.burst.save === 'dex') + t.saves[def.burst.save];
        const ok = roll >= def.burst.dc;
        const full = rollDice(def.burst.dice, rng);
        hurt(s, t, ok ? Math.floor(full / 2) : full, def.burst.type, `${def.burst.name}: ${t.name} rolls ${roll} against DC ${def.burst.dc} and ${ok ? 'takes half' : 'fails'}`, rng);
        if (!ok && def.burst.grab && t.hp > 0 && !t.heldBy) { t.heldBy = m.id; m.holding.push(t.id); line(s, `${t.name} is caught, and restrained.`); }
      }
      return;
    }
  }
  if (def.ink && !m.inkUsed && m.hp <= m.maxHp / 2) {
    Object.assign(m, { inkUsed: true, inked: 2 }); // its next attack comes out of the dark, too
    say(def.prose.ink);
    line(s, 'Attacks against it have disadvantage, and it has advantage, until the ink clears.');
    return;
  }

  const target = prey(s, m, def, rng);
  let told = false;
  let first = null;
  for (const a of def.attacks) {
    const others = def.spread && first ? standing(s).filter(h => h.id !== first) : null; // these two attacks can't share a target
    if (others && !others.length) return;
    const t = others ? pick(others, rng) : target.hp > 0 ? target : m.holding.length ? null : prey(s, m, def, rng);
    if (!t) return;
    first ??= t.id;
    const adv = t.heldBy || t.prone || m.inked > 0 || (def.packTactics && alive(s).length > 1) || (def.bloodFrenzy && t.hp < t.maxHp);
    const roll = d20(rng, adv, t.dodging || has(m, 'clumsy') || has(t, 'unseen') || has(t, 'crossed'));
    const crit = roll === 20;
    let ac = armorOf(t) + (t.snapped === s.round ? 5 : 0);
    let snap = false;
    if (!crit && t.spells.some(x => SPELL_EFFECTS[x.name]?.auto) && t.snapped !== s.round && slotIndex(t, 1) >= 0 && roll !== 1 && roll + a.hit >= ac && roll + a.hit < ac + 5) {
      t.slots[slotIndex(t, 1)] -= 1;
      Object.assign(t, { snapped: s.round });
      ac += 5;
      snap = true;
    }
    const hit = crit || (roll !== 1 && roll + a.hit >= ac);
    if (!told) say(pick(def.prose[hit ? 'hit' : 'miss'], rng), t);
    told = true;
    const lead = `${a.name}: ${roll}+${a.hit} = ${roll + a.hit} against ${t.name}'s AC ${ac}`;
    if (snap) line(s, `${t.name} throws up a Snapward just in time.`);
    const copies = hit && t.fx?.find(f => f.images);
    if (copies && roll20(rng) >= [0, 11, 8, 6][copies.images]) {
      copies.images -= 1;
      if (!copies.images) t.fx = t.fx.filter(f => f !== copies);
      line(s, dice(`${lead}. It hits a copy, which pops.`));
      continue;
    }
    if (!hit) { line(s, dice(`${lead}. Miss.`)); continue; }
    const blow = rollDice(a.dice, rng, { crit });
    hurt(s, t, has(m, 'weak') ? Math.floor(blow / 2) : blow, a.type, `${lead}. ${crit ? 'CRITICAL HIT' : 'Hit'}`, rng);
    if (a.extra && t.hp > 0) hurt(s, t, rollDice(a.extra.dice, rng, { crit }), a.extra.type, `And ${a.extra.type}`, rng);
    if (a.poison && t.hp > 0) {
      const save = roll20(rng) + t.saves.con;
      const ok = save >= a.poison.dc;
      const full = rollDice(a.poison.dice, rng);
      hurt(s, t, ok ? Math.floor(full / 2) : full, 'poison', `Poison: ${t.name} rolls ${save} against DC ${a.poison.dc} and ${ok ? 'takes half' : 'fails'}`, rng);
    }
    if (a.prone && t.hp > 0 && !t.prone) {
      const save = roll20(rng) + t.saves.str;
      if (save < a.prone) { t.prone = true; line(s, dice(`${t.name} rolls ${save} against DC ${a.prone} and is knocked down. Attacks against ${t.name} have advantage until they get up.`)); }
    }
    if (a.grab && t.hp > 0 && !t.heldBy) { t.heldBy = m.id; m.holding.push(t.id); line(s, `${t.name} is grabbed, and restrained. Escape DC ${a.grab}.`); }
    if (!standing(s).length) return;
  }
}

/** Who it goes for: whoever it holds, else mostly whoever hurt it most or is already bleeding. */
function prey(s, m, def, rng) {
  const held = m.holding.map(id => s.units[id]).find(h => h.hp > 0);
  if (held && !def.burst) return held;
  const list = standing(s);
  if (!list.length) return null;
  const worst = Math.max(1, ...Object.values(m.hurtBy));
  const weights = list.map(h => 1 + 2 * (m.hurtBy[h.id] ?? 0) / worst + (def.bloodFrenzy && h.hp < h.maxHp ? 2 : 0) + (h.heldBy ? 1 : 0));
  let at = rng() * weights.reduce((a, b) => a + b, 0);
  return list[weights.findIndex(w => (at -= w) < 0)] ?? list.at(-1);
}

function hurt(s, h, raw, type, lead, rng) {
  const half = h.resist === type || ((h.raging || has(h, 'braced')) && PHYSICAL.includes(type));
  const dmg = half ? Math.floor(raw / 2) : raw;
  const soaked = Math.min(h.temp, dmg);
  h.temp -= soaked;
  const over = dmg - soaked - h.hp;
  h.hp = Math.max(0, h.hp - (dmg - soaked));
  s.hurt += dmg;
  let end = `${h.name}: ${h.hp}/${h.maxHp} HP.`;
  const life = h.hp <= 0 && h.fx?.find(f => f.last);
  if (life) { h.hp = 1; h.fx = h.fx.filter(f => f !== life); end = `${h.name} should be down, and is not: 1 HP.`; }
  if (h.hp <= 0) {
    if (h.heldBy) letGo(s, h);
    Object.assign(h, { raging: false, hidden: false, dodging: false, prone: false, spirit: false, called: null, blade: null, dead: over >= h.maxHp });
    end = h.dead ? `${h.name} is killed outright.` : `${h.name} goes DOWN.`;
  }
  line(s, dice(`${lead} for ${dmg} ${type}${half ? ' (halved)' : ''}${soaked ? `, ${soaked} soaked by the ward` : ''}. ${end}`));
  if (h.hp <= 0) {
    drop(s, h);
    const lost = (h.fx ?? []).filter(f => f.conc);
    h.fx = [];
    // Whoever kept a spell on them can use their concentration for something else.
    for (const f of lost) if (!heroesOf(s).some(o => o.fx?.some(x => x.spell === f.spell && x.by === f.by))) s.units[f.by].conc = null;
  }
  else if (h.conc && dmg > 0) {
    const dc = Math.max(10, Math.floor(dmg / 2));
    const roll = roll20(rng) + h.saves.con;
    if (roll < dc) { line(s, dice(`${h.name} rolls ${roll} against DC ${dc} and loses hold of ${h.conc}.`)); drop(s, h); }
  }
}

// ── Playing by itself: companions, players who are away, and the odds ───────
const mendWorth = (h, a) => averageDice(mendDice(h, h.spells.find(x => x.name === a.id)));
/** The friend in the most trouble gets the shield. */
const frontline = (s, ids) => ids.map(id => s.units[id]).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.ac - b.ac)[0]?.id;

/** Roughly how much damage a lasting spell deals or prevents, to compare with simply attacking. */
function effectWorth(s, h, name) {
  const e = SPELL_EFFECTS[name];
  if (e.conc && h.conc) return 0; // already keeping something up
  const foes = alive(s);
  const def = MONSTERS[s.monster];
  if (foes.reduce((n, m) => n + m.hp, 0) < 20 && !e.friend?.aimed) return 0; // nearly over: just finish it
  const threat = def.attacks.reduce((n, a) => n + averageDice(a.dice) * 0.55, 0);
  const team = standing(s).length;
  if (e.blade) return (averageDice(e.blade.dice) + h.mods[h.cast]) * 0.6 * 3;
  if (e.zone) return averageDice(e.zone.dice) * Math.min(foes.length, e.zone.most) * 2;
  if (e.friend) {
    const f = e.friend;
    if (f.aimed || f.braced) return 1;
    if (f.temp) return f.temp * Math.min(team, f.most) * 0.6;
    if (f.toHit) return Math.min(team, f.most);
    if (f.haste) return 12;
    if (f.images || f.unseen) return threat;
    return threat * 0.5;
  }
  const f = e.foe;
  const fresh = foes.filter(m => !m.fx?.length);
  if (!fresh.length) return 0;
  const lands = f.pool ? (Math.min(...fresh.map(m => m.hp)) <= 22 ? 1 : 0) : f.hits ? 0.55 : Math.min(0.95, Math.max(0.05, (spellDc(h) - 1 - saveOf(foes[0], f.save)) / 20));
  const each = f.lose ? threat * (f.odds ?? 1) * (f.rounds ? 1 : f.wakes ? 1.2 : 2) : f.clumsy ? threat * 0.7 + team * 0.5 : f.open ? team * 1.5 : f.weak ? threat : 6;
  const caught = f.pool ? Math.max(1, Math.floor(22 / fresh[0].maxHp)) : f.most;
  return lands * each * Math.min(fresh.length, caught);
}

/** A sensible turn for the hero whose turn it is. */
export function autoTurn(s) {
  const h = current(s);
  const { actions: all, bonus } = options(s);
  const friends = heroesOf(s).filter(o => !o.dead);
  const foes = alive(s).sort((a, b) => a.hp - b.hp);
  const holder = foes.find(f => friends.some(o => o.heldBy === f.id));
  const foe = holder ?? foes[0];
  const def = MONSTERS[foe.def];
  const turn = {};

  if (bonus) {
    if (bonus.targets.length) {
      const weakest = bonus.targets.map(id => s.units[id]).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (weakest.hp / weakest.maxHp <= 0.35) turn.bonus = { target: weakest.id };
    } else if (h.power !== 'secondWind' || h.hp <= h.maxHp / 2) turn.bonus = {};
  }
  const actions = turn.bonus ? all.filter(a => bothSlots(h, a)) : all;
  // Whoever is down or nearly there comes first, unless the healing word is already on its way.
  const heals = actions.filter(a => a.mends);
  const needy = friends.filter(o => o.id !== turn.bonus?.target && o.hp <= o.maxHp * 0.35).sort((a, b) => a.hp - b.hp);
  const cure = (needy.length > 1 && heals.find(a => a.mends === 'heal' && !a.targets.length))
    || (needy.length && heals.filter(a => a.mends === 'heal' && a.targets.length).sort((a, b) => mendWorth(h, b) - mendWorth(h, a))[0])
    || heals.find(a => a.mends === 'raise');
  if (cure) return { ...turn, action: { type: 'spell', id: cure.id, target: needy.find(o => cure.targets.includes(o.id))?.id ?? cure.targets[0] } };
  const patient = friends.filter(o => isDown(o) && !o.stable && o.failed >= 2 && o.id !== turn.bonus?.target)[0];
  const steady = heals.find(a => a.mends === 'steady' && a.targets.includes(patient?.id));
  if (steady) return { ...turn, action: { type: 'spell', id: steady.id, target: patient.id } };
  if (patient) return { ...turn, action: { type: 'help', target: patient.id } };

  const chance = bonusToHit => {
    const p = Math.min(0.95, Math.max(0.05, (21 + bonusToHit - def.ac) / 20));
    const adv = has(h, 'unseen') || has(h, 'aimed') || has(foe, 'open');
    const dis = h.heldBy || foe.inked;
    return Boolean(adv) === Boolean(dis) ? p : adv ? 1 - (1 - p) ** 2 : p * p;
  };
  const cut = (type, weapon) => (def.immune?.includes(type) ? 0 : def.resist?.includes(type) || (weapon && def.resistWeapons?.includes(type)) ? 0.5 : def.vulnerable?.includes(type) ? 2 : 1);
  const worth = a => {
    if (a.type === 'attack') { const w = WEAPONS[a.id]; const mod = weaponMod(h, w); return h.attacks * chance(mod + h.prof + edge(h)) * (averageDice(w.dice) + mod + edge(h)) * cut(w.type, true); }
    if (a.type !== 'spell' || a.mends) return 0;
    const spell = h.spells.find(x => x.name === a.id);
    if (spell.effect) return effectWorth(s, h, spell.name);
    const avg = averageDice(cantripDice(spell, h.level));
    if (spell.summon) return h.called ? 0 : avg * 2;
    const mod = h.mods[h.cast];
    const fail = Math.min(0.95, Math.max(0.05, (7 + h.prof + mod + edge(h) - (def.saves?.[spell.save] ?? def.mods[spell.save])) / 20));
    const share = spell.auto ? 1 : spell.save ? fail + (spell.half ? (1 - fail) / 2 : 0) : chance(h.prof + mod + edge(h));
    return share * avg * (spell.rays ?? 1) * cut(spell.type) * (spell.area ? foes.length : 1);
  };
  const best = actions.map(a => ({ a, w: worth(a) })).sort((x, y) => y.w - x.w)[0];
  if (h.heldBy && (21 + h.escape - holdDc(s, h)) / 20 >= 0.4 && h.hp <= h.maxHp * 0.6) return { ...turn, action: { type: 'escape' } };
  return { ...turn, action: { type: best.a.type, id: best.a.id, target: best.a.targets.includes(foe.id) ? (best.a.effect ? best.a.targets.map(id => s.units[id]).sort((x, y) => y.hp - x.hp)[0].id : foe.id) : best.a.effect ? frontline(s, best.a.targets) : best.a.targets[0] } };
}

/** How often this party would win, from 0 to 1, if everyone played sensibly. */
export function winChance(setup, fights = 200, rng = Math.random) {
  const characters = setup.characters.map(c => ({ ...c, isAiCharacter: true }));
  let won = 0;
  for (let i = 0; i < fights; i++) if (createFight({ ...setup, characters }, rng).status === 'won') won += 1;
  return won / fights;
}

/** How often the party should win a fight the story starts, if they play well. */
export const STORY_ODDS = 0.8;

/** How many of a monster make a tense fight this party usually wins. */
export function fairCount(setup, rng = Math.random) {
  let best = { count: 1, off: Infinity };
  for (let count = 1; count <= MONSTERS[setup.monster].most; count++) {
    const p = winChance({ ...setup, count }, 120, rng);
    if (p < STORY_ODDS - 0.08) break; // more of them only gets worse
    if (Math.abs(p - STORY_ODDS) <= best.off) best = { count, off: Math.abs(p - STORY_ODDS) };
  }
  return best.count;
}

/** HP each character is left with. Winners get the fallen up; a lost party washes ashore. The dead stay at 0. */
export function hpAfter(s) {
  return heroesOf(s).map(h => ({ id: h.id, hp: h.dead ? 0 : s.status === 'active' ? h.hp : Math.max(1, h.hp) }));
}

/** The fight in a few lines, for the AI Dungeon Master. */
export function describeFight(s) {
  const what = `${monstersOf(s).length} x ${s.name}`;
  const party = heroesOf(s).map(h => `${h.name} ${h.dead ? 'DEAD' : `${h.hp}/${h.maxHp} HP`}`).join(', ');
  const foes = monstersOf(s).map(m => `${m.name} ${m.hp > 0 ? `${m.hp}/${m.maxHp} HP` : 'dead'}`).join(', ');
  const result = { active: 'still going', won: 'the party WON', lost: 'the party LOST', stopped: 'called off, nobody won' }[s.status];
  return `${what}: ${result}, round ${s.round}. Party: ${party}. Monsters: ${foes}.`;
}
