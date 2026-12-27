// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { MONSTERS, PLACES, fitting } from '../src/data/monsters';
import { buildDMPrompt } from './dmPrompt';
import { findMonster, parseScene, sceneRules } from './scene';

const party = (n, level) => Array.from({ length: n }, () => ({ level }));

describe('what the Dungeon Master wants to happen next', () => {
  it('starts a fight and keeps the line out of the story', () => {
    expect(parseScene('The door gives.\n\n[SCENE: fight | Ogre | Kimerian Brute | factory]', party(4, 1))).toEqual({
      narrative: 'The door gives.', rest: false, fight: { monster: 'ogre', label: 'Kimerian Brute', place: 'factory' },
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

  it('puts the rules in the prompt, and only for people in the campaign', () => {
    const base = { campaign: {}, posts: [], characters: [], worldFacts: [] };
    expect(buildDMPrompt({ ...base, sceneRules: sceneRules(party(4, 1)) })).toMatch(/\[SCENE: fight \| monster/);
    expect(buildDMPrompt(base)).not.toMatch(/\[SCENE:/);
    expect(Object.keys(PLACES).every(p => sceneRules(party(1, 1)).includes(p))).toBe(true);
  });
});
