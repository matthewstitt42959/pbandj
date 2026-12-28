import { describe, it, expect } from 'vitest';
import {
  CONDUCTOR, act, availableLoadout, buildHero, createBattle, currentTell, diceForAverage, averageDice, legalActions, toBattleSpell, WEAPONS,
} from './bossBattle';
import { sampleCharacter, seeded } from './bossTuning';
import { SPELLS } from '../../server/spellData';
import { CLASSES } from './dnd2024';

const fighter = sampleCharacter('fighter', 1);
const LOADOUT = { weapons: ['greatsword', 'mace'], items: ['flask', 'draught'], spells: [] };
/** rng that always rolls the given d20 face (and matching share of any other die). */
const always = face => () => (face - 0.5) / 20;

/** A battle parked on the hero's turn with the boss set up as needed. */
function parked(bossPatch = {}, heroPatch = {}, character = fighter, loadout = LOADOUT) {
  const s = createBattle(character, loadout, always(10), { bossHp: 200 });
  s.events = [];
  s.round = 1;
  Object.assign(s.boss, { step: 0, raised: null, open: 0, reeling: false }, bossPatch);
  Object.assign(s.hero, { hp: s.hero.maxHp }, heroPatch);
  return s;
}

describe('loadout', () => {
  it('allows two weapons and two items, and only from the class kit', () => {
    const s = createBattle(fighter, { weapons: ['greatsword', 'sling', 'mace', 'longbow'], items: ['flask', 'draught', 'shot'] }, always(10));
    expect(s.hero.weapons).toEqual(['greatsword', 'mace']);
    expect(s.hero.items).toHaveLength(2);
  });

  it('gives every class at least one way to put the lantern out', () => {
    for (const c of CLASSES) {
      const { weapons } = availableLoadout(sampleCharacter(c.id));
      expect(weapons).toHaveLength(4);
      expect(weapons.filter(id => WEAPONS[id].type === 'bludgeoning'), c.id).toHaveLength(1);
    }
  });

  it('reads damage spells from the wiki text and skips the rest', () => {
    const cleric = { name: 'C', class: 'cleric', level: 1, maxHp: 10, abilityScores: { wis: 16 }, spells: ['Mend Flesh', 'Stabilize'] };
    expect(availableLoadout(cleric).spells.map(s => s.name)).toEqual(['Judgment Light', 'Mend Flesh']); // alone, there is nobody to stabilize
    let b = createBattle(cleric, { weapons: ['mace'], spells: ['Mend Flesh'] }, () => 0.5);
    b.hero.hp = 1;
    b = act(b, { type: 'spell', id: 'Mend Flesh' }, () => 0.5);
    expect(b.events[0]).toMatchObject({ kind: 'heal', amount: 8 });
    const spell = name => toBattleSpell(SPELLS.find(s => s.name === name));
    expect(spell('Frost Needle')).toMatchObject({ dice: '1d8', type: 'cold', save: null });
    expect(spell('Flare Cone')).toMatchObject({ dice: '3d6', type: 'fire', save: 'dex', half: true });
    expect(spell('Force Darts')).toMatchObject({ auto: true });
    expect(spell('Soft Landing')).toBeNull();
    expect(spell('Mark the Doomed')).toMatchObject({ effect: true });
    expect(availableLoadout({ ...cleric, spells: ['Rally', 'Mark the Doomed'] }).spells.map(s => s.name)).toEqual(['Judgment Light']); // those need a party fight
  });
});

describe('the live spell book', () => {
  const wizard = { ...sampleCharacter('wizard', 3), spells: ['Frost Needle', 'Old Ink'] };
  const book = [
    ...SPELLS.map(s => (s.name === 'Frost Needle' ? { ...s, description: s.description.replace('1d8', '1d10') } : s)),
    { name: 'Old Ink', level: 1, classes: ['Wizard'], description: 'Two bolts of ink. Make a ranged spell attack for each; a hit deals 1d6 psychic damage.' },
  ];
  it('uses spells as the wiki has them, including new ones', () => {
    const { spells } = availableLoadout({ ...wizard, spellbook: book });
    expect(spells.find(s => s.name === 'Frost Needle').dice).toBe('1d10');
    expect(spells.find(s => s.name === 'Old Ink')).toMatchObject({ rays: 2, dice: '1d6', type: 'psychic' });
    expect(availableLoadout(wizard).spells.map(s => s.name)).toEqual(['Frost Needle']);
  });
  it('lends a caster without a cantrip a real one from the book', () => {
    for (const c of ['bard', 'cleric', 'druid', 'sorcerer', 'wizard', 'warlock', 'summoner', 'tinker']) {
      const { spells } = availableLoadout({ ...sampleCharacter(c, 1), spells: [] });
      expect(spells).toHaveLength(1);
      expect(SPELLS.find(s => s.name === spells[0].name)).toMatchObject({ level: 0 });
    }
  });
  it('survives broken entries', () => {
    const odd = [{ name: 'A' }, { name: 'B', level: 0 }, { name: 'C', level: 0, description: 'Make a spell attack: 9999999d8 fire damage.' }, {}];
    expect(odd.map(toBattleSpell)).toEqual([null, null, null, null]);
    expect(availableLoadout({ ...wizard, spells: ['A'], spellbook: odd }).spells).toEqual([]);
  });
});

describe('hero', () => {
  it('uses the saved character and never changes it', () => {
    const before = structuredClone(fighter);
    const hero = buildHero({ ...fighter, hp: 1 });
    expect(hero.hp).toBe(fighter.maxHp);
    let s = createBattle(fighter, LOADOUT, seeded(3), { bossHp: 20 });
    while (s.status === 'player') s = act(s, { type: 'attack', id: 'greatsword' }, seeded(s.round));
    expect(fighter).toEqual(before);
  });

  it('copes with a sparse character record', () => {
    const s = createBattle({ id: 'x', name: 'X', class: 'Wizard', level: 1, maxHp: 6 }, {}, always(10));
    expect(legalActions(s).length).toBeGreaterThan(0);
  });

  it('applies lineage resistance', () => {
    expect(buildHero({ ...fighter, species: 'ashborn', speciesTrait: 'ash' }).resist).toBe('fire');
  });
});

describe('the Conductor', () => {
  it('halves damage while the lantern is lit, and not while it is out', () => {
    const swing = { type: 'attack', id: 'greatsword' };
    const lit = act(parked(), swing, always(15)).events.find(e => e.kind === 'hit').amount;
    const out = act(parked({ open: 2 }), swing, always(15)).events.find(e => e.kind === 'hit').amount;
    expect(lit).toBe(Math.floor(out / 2));
  });

  it('loses the Express and his turn when a crushing hit lands on the raised lantern', () => {
    const s = act(parked({ raised: 'signal', step: 3 }), { type: 'attack', id: 'mace' }, always(15));
    expect(s.events.some(e => e.kind === 'douse')).toBe(true);
    expect(s.hero.hp).toBe(s.hero.maxHp);
    expect(s.boss.open).toBe(2);
    expect(currentTell(s)).toBe(CONDUCTOR.tells.punch);
  });

  it('sends the Express if you hit him with the wrong weapon', () => {
    const s = act(parked({ raised: 'signal', step: 3 }), { type: 'attack', id: 'greatsword' }, always(10));
    expect(s.events.some(e => e.text.startsWith('THE EXPRESS'))).toBe(true);
    expect(s.hero.hp).toBeLessThan(s.hero.maxHp);
  });

  it('only gives the water flask a target while the lantern is raised', () => {
    const early = act(parked(), { type: 'item', id: 'flask' }, always(10));
    expect(early.boss.open).toBe(0);
    expect(early.hero.items).not.toContain('flask');
    const timed = act(parked({ raised: 'signal', step: 3 }), { type: 'item', id: 'flask' }, always(2));
    expect(timed.boss.open).toBe(2);
  });

  it('burns you for striking the lantern when the rails are silent', () => {
    const s = act(parked({ phase: 1, raised: 'trap', step: 2 }), { type: 'item', id: 'flask' }, always(10));
    expect(s.notes).toContain('trap');
    expect(s.events.some(e => e.kind === 'hurt' && /fire/.test(e.text))).toBe(true);
    expect(s.boss.open).toBe(0);
  });

  it('changes his routine at half health', () => {
    const s = act(parked({ hp: 101 }), { type: 'attack', id: 'greatsword' }, always(15));
    expect(s.boss.phase).toBe(1);
  });
});

it('records boss HP on every event so the screen can count it down', () => {
  const s = act(parked(), { type: 'attack', id: 'greatsword' }, always(15));
  const hit = s.events.find(e => e.kind === 'hit');
  expect(hit.bossHp).toBe(200 - hit.amount);
  expect(s.events.at(-1).bossHp).toBe(s.boss.hp);
});

describe('turns', () => {
  it('lets a bonus action happen without ending the turn, once', () => {
    const s = act(parked({}, { hp: 2 }), { type: 'power' }, always(10));
    expect(s.round).toBe(1);
    expect(s.hero.hp).toBeGreaterThan(2);
    expect(legalActions(s).some(a => a.type === 'power' || a.id === 'draught')).toBe(false);
  });

  it('ignores illegal actions', () => {
    const s = parked();
    expect(act(s, { type: 'attack', id: 'longbow' })).toBe(s);
  });

  it('gives an adrenaline shot one extra action', () => {
    const start = parked({}, {}, fighter, { ...LOADOUT, items: ['shot', 'draught'] });
    let s = act(start, { type: 'item', id: 'shot' }, always(10));
    s = act(s, { type: 'attack', id: 'greatsword' }, always(10));
    expect(s.round).toBe(1);
    s = act(s, { type: 'attack', id: 'greatsword' }, always(10));
    expect(s.round).toBe(2);
  });
});

it('sizes dice near the asked-for average', () => {
  for (const avg of [4, 9, 20, 77]) expect(Math.abs(averageDice(diceForAverage(avg)) - avg)).toBeLessThanOrEqual(1);
});

describe('the Summoner', () => {
  const summoner = sampleCharacter('summoner', 1);
  const kit = { weapons: ['spear', 'sling'], items: ['flask', 'draught'], spells: [] };

  it('calls a spirit once, and it attacks after each action', () => {
    let s = act(parked({}, {}, summoner, kit), { type: 'power' }, always(10));
    expect(s.hero.spirit).toBe(true);
    expect(s.events.some(e => e.spirit)).toBe(false);
    s = act(s, { type: 'defend' }, always(15));
    expect(s.events.filter(e => e.kind === 'hit' && e.spirit)).toHaveLength(1);
    expect(legalActions(s).some(a => a.type === 'power')).toBe(false);
  });

  it('reads every calling spell, each stronger than the last', () => {
    const calls = ['Call Lesser', 'Open the Seam', 'Bind the Greater', 'Anchor the Rift', 'The Long Call'].map(n => toBattleSpell(SPELLS.find(s => s.name === n)));
    expect(calls.map(c => c.summon)).toEqual(['small', 'medium', 'large', 'huge', 'mighty']);
    const hits = calls.map(c => averageDice(c.dice));
    expect([...hits].sort((a, b) => a - b)).toEqual(hits);
    expect(toBattleSpell(SPELLS.find(s => s.name === 'Tether'))).toBeNull();
  });

  it('calls a spirit with a spell slot, and it stays for the fight', () => {
    let s = parked({}, {}, summoner, { ...kit, spells: ['Call Lesser'] });
    const slots = s.hero.slots[0];
    s = act(s, { type: 'spell', id: 'Call Lesser' }, always(15));
    expect(s.hero.slots[0]).toBe(slots - 1);
    expect(s.events.filter(e => e.spirit === 'called')).toHaveLength(1);
    expect(legalActions(s).some(a => a.id === 'Call Lesser')).toBe(false);
    s = act(s, { type: 'defend' }, always(15));
    expect(s.events.filter(e => e.spirit === 'called')).toHaveLength(1);
  });

  it('has to break the guard without the spirit\'s help', () => {
    const s = act(parked({ raised: 'signal', step: 3 }, { spirit: true, called: { name: 'x', size: 'small', dice: '1d8' } }, summoner, kit), { type: 'defend' }, always(15));
    expect(s.events.some(e => e.kind === 'douse')).toBe(false);
  });
});
