// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { levelUpParty, sleepParty } from './party';

let characters, fight, posts, prisma;
const me = { id: 'me', role: 'PLAYER' };
const hero = (id, extra) => ({ id, name: id, class: 'Summoner', level: 1, hp: 1, maxHp: 8, abilityScores: { con: 14 }, campaignId: 'c1', isRetired: false, ...extra });
beforeEach(() => {
  characters = [hero('Redd'), hero('Dee', { hp: 0 }), hero('Max', { level: 20 }), hero('Other', { campaignId: 'c2' })];
  fight = null;
  posts = [];
  prisma = {
    campaign: { findUnique: async ({ where }) => (where.id === 'c1' ? { id: 'c1', createdById: 'me', dmId: null, characters: characters.filter(c => c.campaignId === 'c1').map(c => ({ ...c })) } : null) },
    character: { updateMany: async ({ where, data }) => { const hit = characters.filter(c => Object.entries(where).every(([k, v]) => c[k] === v)); hit.forEach(c => Object.assign(c, data)); return { count: hit.length }; } },
    fight: { findUnique: async () => fight },
    campaignPost: { create: async ({ data }) => { posts.push(data); } },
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

describe('a night of sleep', () => {
  it('heals the living, not the dead, and says so in the log', async () => {
    characters[2].hp = 8;
    expect(await sleepParty(prisma, 'c1', me)).toEqual({});
    expect(characters.map(c => c.hp)).toEqual([8, 0, 8, 1]); // the last one is in another campaign
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ author: 'DM', type: 'dm', campaignId: 'c1' });
    expect(posts[0].content).toMatch(/✨ Rested: Redd 8\/8 HP$/);
  });

  it('is refused in a fight, to strangers, and when nobody is left', async () => {
    expect((await sleepParty(prisma, 'c1', { id: 'you', role: 'PLAYER' })).status).toBe(403);
    fight = { id: 'f' };
    expect((await sleepParty(prisma, 'c1', me)).status).toBe(409);
    fight = null;
    characters.forEach(c => { c.hp = 0; });
    expect((await sleepParty(prisma, 'c1', me)).status).toBe(400);
    expect(posts).toHaveLength(0);
  });
});
