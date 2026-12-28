// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { AWAY_AFTER, fightForDM, fightRoutes, healParty, partyFor, postsFrom, restParty } from './fights';

const scores = { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 };
const hero = (id, userId, extra) => ({ id, userId, name: id, class: 'fighter', species: 'Human', level: 3, hp: 90, maxHp: 90, ac: 16, abilityScores: scores, feats: [], inventory: [], spells: [], skills: {}, campaignId: 'c1', isAiCharacter: false, ...extra });
let campaign, characters, fights, posts, prisma, server, call;

const matches = (row, where) => Object.entries(where).every(([k, v]) => (v?.gt !== undefined ? row[k] > v.gt : row[k] === v));
beforeEach(async () => {
  campaign = { id: 'c1', isAiGame: true, dmId: 'dm', createdById: 'dm' };
  characters = [hero('Ann', 'ann'), hero('Bot', 'dm', { isAiCharacter: true })];
  fights = [];
  posts = [];
  prisma = {
    campaign: { findUnique: async ({ where }) => (where.id === campaign.id ? { ...campaign, characters } : null) },
    character: { updateMany: async ({ where, data }) => { const hit = characters.filter(c => matches(c, where)); hit.forEach(c => Object.assign(c, data)); return { count: hit.length }; } },
    wikiEntry: { findMany: async () => [{ content: 'not json' }] },
    campaignPost: { createMany: async ({ data }) => { posts.push(...data); }, findFirst: async ({ where }) => posts.find(p => p.type === where.type && p.createdAt > where.createdAt.gt) ?? null },
    fight: {
      findFirst: async ({ where }) => fights.filter(f => matches(f, where)).at(-1) ?? null,
      findUnique: async ({ where }) => fights.find(f => matches(f, where)) ?? null,
      create: async ({ data }) => { if (data.activeKey && fights.some(f => f.activeKey === data.activeKey)) throw Object.assign(new Error('unique'), { code: 'P2002' }); const f = { id: `f${fights.length}`, version: 1, createdAt: new Date(), ...data }; fights.push(f); return { ...f }; },
      updateMany: async ({ where, data }) => { const hit = fights.filter(f => matches(f, where)); hit.forEach(f => Object.assign(f, data)); return { count: hit.length }; },
    },
    $transaction: fn => fn(prisma),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.authUser = { id: req.headers['x-user'], role: req.headers['x-role'] ?? 'PLAYER' }; next(); });
  app.use('/api/campaigns/:id/fight', fightRoutes(prisma));
  await new Promise(done => { server = app.listen(0, done); });
  call = async (user, method, path = '', body, role) => {
    const res = await fetch(`http://localhost:${server.address().port}/api/campaigns/c1/fight${path}`, { method, headers: { 'content-type': 'application/json', 'x-user': user, ...(role && { 'x-role': role }) }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
});
afterEach(() => new Promise(done => { server.close(done); }));

const begin = () => call('ann', 'POST', '', { monster: 'giantOctopus', count: 1 });
const hit = version => ({ version, action: { type: 'attack', id: fights[0].state.units.Ann.weapons[0], target: 'm1' } });

describe('campaign fight routes', () => {
  it('lets a player start one in an AI campaign and writes it into the log', async () => {
    const { status, body } = await begin();
    expect(status).toBe(201);
    expect(body.may).toMatchObject({ act: true, start: true, run: false });
    expect(body.fight.state.units.Ann.maxHp).toBe(90);
    expect(posts[0]).toMatchObject({ author: 'DM', type: 'dm' });
    expect(posts[0].content).toMatch(/Initiative/);
    expect((await begin()).status).toBe(409);
  });

  it('keeps the damage from one fight to the next in a solo game, whatever the page asks for', async () => {
    characters[0].hp = 7;
    characters[1].hp = 0;
    await call('ann', 'POST', '', { monster: 'giantRat', count: 1, rested: true });
    const { units } = fights[0].state;
    expect(units[characters[0].id].hp).toBeLessThanOrEqual(7);
    expect(units[characters[1].id]).toBeUndefined(); // the dead stay out of it
  });

  it('keeps fights to the DM when a person runs the campaign', async () => {
    campaign.isAiGame = false;
    expect((await begin()).status).toBe(403);
    expect((await call('dm', 'POST', '', { monster: 'giantOctopus', count: 1 }, 'DM')).status).toBe(201);
    expect((await call('other', 'POST', '', { monster: 'giantOctopus', count: 1 }, 'DM')).status).toBe(403);
  });

  it('turns away outsiders and bad requests', async () => {
    expect((await call('stranger', 'POST', '', { monster: 'giantOctopus', count: 1 })).status).toBe(403);
    for (const body of [{ monster: 'constructor', count: 1 }, { monster: 'giantOctopus', count: 99 }, { monster: 'giantOctopus', count: 1.5 }, {}]) expect((await call('ann', 'POST', '', body)).status).toBe(400);
    characters[0].hp = 0;
    characters[1].hp = 0;
    expect((await call('ann', 'POST', '', { monster: 'giantOctopus', count: 1, rested: false })).status).toBe(400);
  });

  it('plays a turn once, saves HP, and posts it in the player\'s name', async () => {
    await begin();
    const n = posts.length;
    const [a, b] = await Promise.all([call('ann', 'POST', '/turn', { ...hit(1), words: ' For the boat! ' }), call('ann', 'POST', '/turn', hit(1))]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(posts[n]).toMatchObject({ author: 'Ann', type: 'player', authorId: 'ann' });
    expect(posts.filter(p => p.author === 'Ann')).toHaveLength(1);
    expect(characters[0].hp).toBe(fights[0].state.units.Ann.hp || 1);
    expect(fights[0].version).toBe(2);
  });

  it('gives nobody else your turn until you have been away a long time', async () => {
    characters.push(hero('Cat', 'cat'));
    await begin();
    const mine = fights[0].state.order[fights[0].state.turn] === 'Ann' ? 'ann' : 'cat';
    const other = mine === 'ann' ? 'cat' : 'ann';
    expect((await call(other, 'POST', '/turn', hit(1))).status).toBe(403);
    expect((await call(other, 'POST', '/cover', { version: 1 })).status).toBe(403);
    fights[0].turnAt = new Date(Date.now() - AWAY_AFTER - 1000);
    expect((await call('stranger', 'POST', '/cover', { version: 1 })).status).toBe(403);
    expect((await call(other, 'POST', '/cover', { version: 1 })).status).toBe(200);
  });

  it('can be called off by whoever started it', async () => {
    await begin();
    expect((await call('stranger', 'POST', '/stop')).status).toBe(403);
    expect((await call('ann', 'POST', '/stop')).body.fight.status).toBe('stopped');
    expect((await call('ann', 'POST', '/turn', hit(1))).status).toBe(409);
    expect((await begin()).status).toBe(201);
  });

  it('tells the AI Dungeon Master what really happened', async () => {
    expect(await fightForDM(prisma, 'c1')).toBeNull();
    await begin();
    expect(await fightForDM(prisma, 'c1')).toMatch(/Giant Octopus: still going.*Ann \d+\/90 HP/);
    fights[0].turnAt = new Date(0);
    expect(await fightForDM(prisma, 'c1')).toBeNull();
    expect(await fightForDM(prisma, { not: 'c1' })).toBeNull();
  });

  it('tells the Dungeon Master about a finished fight once, not for two days', async () => {
    await begin();
    await call('ann', 'POST', '/stop');
    expect(await fightForDM(prisma, 'c1')).toBeTruthy();
    posts.push({ type: 'dm', content: 'The water settles.', createdAt: new Date(Date.now() + 5000) });
    expect(await fightForDM(prisma, 'c1')).toBeNull();
  });

  it('starts the fight the story asked for: its name, its place, wounds and all, and a fair number', async () => {
    characters[0].hp = 5;
    characters.push(hero('Dee', 'dee', { hp: 0 }));
    const { status, body } = await call('ann', 'POST', '', { monster: 'orc', label: 'Rift <b>Reaver</b>', place: 'factory', rested: false, told: true });
    expect(status).toBe(201);
    expect(body.fight.state).toMatchObject({ name: 'Rift bReaverb', place: 'factory' });
    expect(body.fight.state.units.Dee).toBeUndefined(); // still down from last time
    expect(body.fight.state.units.Ann.hp).toBeLessThanOrEqual(5);
    expect(posts[0].content).not.toMatch(/picks up the axe/); // the DM already set the scene
  });

  it('lets the party sleep it off, but not the dead', async () => {
    characters.push(hero('Dee', 'dee', { hp: 0 }));
    expect(await partyFor(prisma, 'c1', { id: 'stranger', role: 'PLAYER' })).toEqual([]);
    await restParty(prisma, await partyFor(prisma, 'c1', { id: 'ann', role: 'PLAYER' }));
    expect(characters.map(c => c.hp)).toEqual([90, 90, 0]);
  });

  it('makes healing in the story real, and never takes HP away', async () => {
    characters = [hero('Redd Church', 'ann', { hp: 1, maxHp: 8 }), hero('Elara Moon', 'ann', { hp: 0, maxHp: 6 }), hero('Cas', 'ann', { hp: 9, maxHp: 9 })];
    const hp = () => characters.map(c => c.hp);
    expect(await healParty(prisma, characters, { who: 'everyone', full: false })).toEqual([{ name: 'Redd Church', hp: 5, maxHp: 8 }]);
    expect(hp()).toEqual([5, 0, 9]); // "everyone" does not raise the dead
    expect(await healParty(prisma, characters, { who: 'Elara', full: true })).toEqual([{ name: 'Elara Moon', hp: 6, maxHp: 6 }]);
    expect(await healParty(prisma, characters, { who: 'the innkeeper', full: true })).toEqual([]);
    const before = characters.map(c => ({ ...c }));
    characters[0].hp = 2; // a fight changed it while the DM was typing
    expect(await healParty(prisma, before, { who: 'Redd Church', full: true })).toEqual([]);
    expect(hp()).toEqual([2, 6, 9]);
  });

  it('joins what the monsters do into one post', () => {
    const units = { m1: { kind: 'monster' }, a: { kind: 'hero', name: 'Ann', ownerId: 'ann' } };
    const made = postsFrom({ units, beats: [{ by: null, lines: ['one'] }, { by: 'm1', lines: ['two'] }, { by: 'a', words: 'Ha!', lines: ['three'] }, { by: 'm1', lines: [] }] }, 'ann');
    expect(made.map(p => p.content)).toEqual(['one\n\ntwo', 'Ha!\n\nthree']);
  });
});
