// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { MONSTERS, PLACES, fitting } from '../src/data/monsters';
import { buildDMPrompt } from './dmPrompt';
import { beatable, findMonster, parseScene, sceneRules, tooHurt } from './scene';

const party = (n, level) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, level, hp: 9, maxHp: 9 }));

describe('what the Dungeon Master wants to happen next', () => {
  it('starts a fight and keeps the line out of the story', () => {
    expect(parseScene('The door gives.\n\n[SCENE: fight | Ogre | Kimerian Brute | factory]', party(4, 1))).toEqual({
      narrative: 'The door gives.', rest: false, trader: null, fight: { monster: 'ogre', label: 'Kimerian Brute', place: 'factory' },
    });
  });

  it('knows a monster however it is written', () => {
    for (const text of ['Dire Wolves', 'dire wolf', 'direWolf', 'a pack of Dire Wolves']) expect(findMonster(text)).toBe('direWolf');
    expect(findMonster('T-Rex')).toBe('tRex');
    expect(findMonster('constructor')).toBeNull();
    expect(parseScene('x [scene: fight | wolves | Wolf | forest]').fight).toEqual({ monster: 'wolf', place: 'forest' });
  });

  it('still has its fight when the monster is not on the list', () => {
    const { fight } = parseScene('x\n[SCENE: fight | Mothman | | swamp]', party(4, 3));
    expect(fight).toMatchObject({ label: 'Mothman', place: 'swamp' });
    expect(MONSTERS[fight.monster]).toBeTruthy();
  });

  it('puts sea monsters in the water and nothing else', () => {
    expect(parseScene('[SCENE: fight | Giant Octopus | Giant Octopus | city]').fight.place).toBe('water');
    expect(parseScene('[SCENE: fight | Wolf | Wolf | water]').fight.place).toBe('city');
  });

  it('copes with story, rest, a cut-off line and nothing at all', () => {
    expect(parseScene('Quiet.\n[SCENE: story]')).toEqual({ narrative: 'Quiet.', fight: null, rest: false });
    expect(parseScene('Morning.\n[SCENE: rest]').rest).toBe(true);
    expect(parseScene('Run!\n[SCENE: fight | Wolf').fight.monster).toBe('wolf');
    expect(parseScene('Just words.')).toEqual({ narrative: 'Just words.', fight: null, rest: false });
  });

  it('offers monsters the party can face', () => {
    expect(fitting(party(1, 1))).not.toContain('ogre');
    expect(fitting(party(4, 1))).toContain('ogre');
    expect(fitting(party(4, 1))).not.toContain('youngRedDragon');
    expect(fitting(party(4, 10))).toContain('youngRedDragon');
    for (let level = 1; level <= 20; level++) for (const n of [1, 4]) expect(fitting(party(n, level)).length).toBeGreaterThan(2);
  });

  it('opens and closes the shop', () => {
    expect(parseScene('x\n[SCENE: shop | Old Marrow]').trader).toBe('Old Marrow');
    expect(parseScene('x\n[SCENE: shop]').trader).toBe('A trader');
    expect(parseScene('x\n[SCENE: travel]').trader).toBeNull();
    expect(parseScene('x\n[SCENE: story]')).not.toHaveProperty('trader');
    expect(parseScene('x\n[SCENE: fight | Wolf | Wolf | forest]').trader).toBeNull(); // nobody sells during an ambush
    expect(sceneRules(party(4, 1), undefined, 'Old Marrow')).toMatch(/OPEN: Old Marrow/);
    expect(sceneRules(party(4, 1))).toMatch(/NO shop here/);
  });

  it('hears about healing, and nobody else may announce it', () => {
    expect(parseScene('It answers.\n✨ Healed: Redd 8/8 HP\n[SCENE: heal | Redd | full]')).toEqual({ narrative: 'It answers.', fight: null, rest: false, heal: { who: 'Redd', full: true } });
    expect(parseScene('x\n[SCENE: heal | everyone | some]').heal).toEqual({ who: 'everyone', full: false });
    expect(parseScene('x\n[SCENE: heal]').heal).toBeUndefined();
  });

  it('starts no fight with people who can barely stand', () => {
    const at = (...hps) => hps.map((hp, i) => ({ name: `P${i}`, level: 1, hp, maxHp: 9 }));
    expect(tooHurt(at(1, 1, 1, 1))).toBe(true);
    expect(tooHurt(at(0, 0))).toBe(true);
    expect(tooHurt(at(9, 0, 5))).toBe(false);
    expect(sceneRules(at(1, 1))).not.toMatch(/SCENE: fight/);
    expect(sceneRules(at(1, 1))).toMatch(/too badly hurt/);
    expect(sceneRules(at(9, 0))).toMatch(/P1 0\/9 \(dead\)/);
  });

  it('swaps a monster they would lose to for one they can beat, and keeps its name', () => {
    const scores = { str: 14, dex: 14, con: 12, int: 12, wis: 12, cha: 12 };
    const heroes = ['fighter', 'cleric', 'wizard'].map(cls => ({ id: cls, name: cls, class: cls, level: 1, hp: 9, maxHp: 9, ac: 13, abilityScores: scores, spells: [] }));
    const able = beatable(heroes, []);
    expect(able).not.toContain('owlbear');
    expect(able).toContain('wolf');
    const { fight } = parseScene('[SCENE: fight | Owlbear | | forest]', heroes, able);
    expect(able).toContain(fight.monster);
    expect(fight.label).toBe('Owlbear');
  });

  it('puts the rules in the prompt, and only for people in the campaign', () => {
    const base = { campaign: {}, posts: [], characters: [], worldFacts: [] };
    expect(buildDMPrompt({ ...base, sceneRules: sceneRules(party(4, 1)) })).toMatch(/\[SCENE: fight \| monster/);
    expect(buildDMPrompt(base)).not.toMatch(/\[SCENE:/);
    expect(Object.keys(PLACES).every(p => sceneRules(party(1, 1)).includes(p))).toBe(true);
  });
});
