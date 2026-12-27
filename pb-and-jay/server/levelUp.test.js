// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { levelUpParty } from './levelUp';

let characters, fight, prisma;
const me = { id: 'me', role: 'PLAYER' };
const hero = (id, extra) => ({ id, name: id, class: 'Summoner', level: 1, hp: 1, maxHp: 8, abilityScores: { con: 14 }, campaignId: 'c1', isRetired: false, ...extra });
beforeEach(() => {
  characters = [hero('Redd'), hero('Dee', { hp: 0 }), hero('Max', { level: 20 }), hero('Other', { campaignId: 'c2' })];
  fight = null;
  prisma = {
    campaign: { findUnique: async ({ where }) => (where.id === 'c1' ? { id: 'c1', createdById: 'me', dmId: null, characters: characters.filter(c => c.campaignId === 'c1').map(c => ({ ...c })) } : null) },
    character: { updateMany: async ({ where, data }) => { const hit = characters.filter(c => c.id === where.id && c.level === where.level); hit.forEach(c => Object.assign(c, data)); return { count: hit.length }; } },
    fight: { findUnique: async () => fight },
    $transaction: fn => fn(prisma),
  };
});

describe('leveling up a party', () => {
  it('raises this campaign only, with HP by class, and leaves the dead dead', async () => {
    const { party } = await levelUpParty(prisma, 'c1', me);
    expect(party.map(p => p.name)).toEqual(['Redd', 'Dee']);
    expect(characters.map(c => [c.level, c.hp, c.maxHp])).toEqual([[2, 8, 15], [2, 0, 15], [20, 1, 8], [1, 1, 8]]);
  });

  it('waits for a fight to end, and is only for whoever runs it', async () => {
    expect((await levelUpParty(prisma, 'c1', { id: 'you', role: 'DM' })).status).toBe(403);
    expect((await levelUpParty(prisma, 'nope', me)).status).toBe(404);
    fight = { id: 'f' };
    expect((await levelUpParty(prisma, 'c1', me)).status).toBe(409);
    expect(characters[0].level).toBe(1);
  });
});
