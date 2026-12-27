import { describe, it, expect } from 'vitest';
import { describeSpells } from './spellBook';

const book = [{ name: 'Rift Lance', level: 0, description: 'A beam.' }, { name: 'Call Lesser', level: 1, description: 'A spirit.' }];

describe('describeSpells', () => {
  it('fills in the level and description of a spell saved as a name', () => {
    expect(describeSpells(['Call Lesser', 'rift lance'], book)).toEqual([
      [0, [{ name: 'rift lance', level: 0, description: 'A beam.' }]],
      [1, [{ name: 'Call Lesser', level: 1, description: 'A spirit.' }]],
    ]);
  });

  it("keeps the player's own notes and wording", () => {
    const [[, [spell]]] = describeSpells([{ name: 'Rift Lance', notes: 'My favourite', description: 'Mine', castingTime: '' }], book);
    expect(spell).toMatchObject({ notes: 'My favourite', description: 'Mine', level: 0 });
  });

  it('trusts the book about the level', () => {
    expect(describeSpells([{ name: 'Call Lesser', level: 0 }], book)[0][0]).toBe(1);
  });

  it('copes with spells that are not in the book, repeats and no list at all', () => {
    expect(describeSpells(['Homemade', 'Homemade', null], book)).toEqual([[0, [{ name: 'Homemade', level: 0 }]]]);
    expect(describeSpells(undefined, book)).toEqual([]);
  });
});
