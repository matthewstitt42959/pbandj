// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import { bossRoutes } from './bosses';
import { BLANK_RECIPE, LIMITS } from './bossRecipe';

const recipe = { ...BLANK_RECIPE, name: 'Old Marrow' };
let rows, rides, server, call;

// Just enough of Prisma's `boss` table for these routes.
const matches = (row, where) => Object.entries(where).every(([k, v]) => (k === 'OR' ? v.some(w => matches(row, w)) : k === 'NOT' ? !matches(row, v) : row[k] === v));
const fakePrisma = () => {
  const join = row => row && { ...row, createdBy: { username: row.createdById, displayName: '' } };
  const find = where => rows.find(r => matches(r, where)) ?? null;
  const ride = id => rides.find(r => r.characterId === id) ?? null;
  return { character: {
    findFirst: async ({ where }) => (where.id === `${where.userId}-hero` ? { id: where.id } : null),
  }, bossRide: {
    findMany: async ({ where }) => rides.filter(r => r.characterId === `${where.character.userId}-hero`),
    findUnique: async ({ where }) => ride(where.characterId),
    upsert: async ({ where, create, update }) => { const row = ride(where.characterId); if (row) Object.assign(row, update); else rides.push(create); },
  }, boss: {
    findMany: async ({ where }) => rows.filter(r => matches(r, where)).map(join),
    findFirst: async ({ where }) => find(where), findUnique: async ({ where }) => find(where),
    count: async ({ where }) => rows.filter(r => matches(r, where)).length,
    create: async ({ data }) => { const row = { id: `b${rows.length}`, fights: 0, kills: 0, ...data }; rows.push(row); return join(row); },
    update: async ({ where, data }) => { const row = find(where); for (const [k, v] of Object.entries(data)) row[k] = v?.increment ? row[k] + v.increment : v; return join(row); },
    delete: async ({ where }) => { rows = rows.filter(r => !matches(r, where)); },
  } };
};

beforeEach(async () => {
  rows = [];
  rides = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.authUser = { id: req.headers['x-user'], role: req.headers['x-role'] ?? 'PLAYER' }; next(); });
  app.use(bossRoutes(fakePrisma()));
  await new Promise(done => { server = app.listen(0, done); });
  call = async (user, method, path, body, role) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { 'content-type': 'application/json', 'x-user': user, ...(role && { 'x-role': role }) }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
});
afterEach(() => new Promise(done => { server.close(done); }));

describe('boss routes', () => {
  it('keeps a boss private until it is shared, and never exposes the maker\'s id', async () => {
    const { body: boss } = await call('ana', 'POST', '/', { recipe });
    expect((await call('ben', 'GET', '/')).body).toEqual([]);
    await call('ana', 'PUT', `/${boss.id}`, { recipe, isShared: true });
    const [seen] = (await call('ben', 'GET', '/')).body;
    expect(seen).toMatchObject({ mine: false, canDelete: false, author: 'ana' });
    expect(seen).not.toHaveProperty('createdById');
  });
  it('lets only the maker change or delete it, and a SUPER_DM remove a shared one', async () => {
    const { body: boss } = await call('ana', 'POST', '/', { recipe, isShared: true });
    expect((await call('ben', 'PUT', `/${boss.id}`, { recipe })).status).toBe(404);
    expect((await call('ben', 'DELETE', `/${boss.id}`)).status).toBe(404);
    expect((await call('mod', 'DELETE', `/${boss.id}`, undefined, 'SUPER_DM')).status).toBe(200);
  });
  it('refuses a bad recipe and too many bosses', async () => {
    expect((await call('ana', 'POST', '/', { recipe: { ...recipe, name: '' } })).status).toBe(400);
    for (let i = 0; i < LIMITS.bossesPerPlayer; i++) await call('ana', 'POST', '/', { recipe });
    expect((await call('ana', 'POST', '/', { recipe })).status).toBe(409);
  });
  it('keeps a story ride per character, only ever moving forward', async () => {
    const put = (user, hero, body) => call(user, 'PUT', `/story/${hero}`, body);
    expect((await put('ana', 'ana-hero', { cleared: 2, losses: 3 })).body).toEqual({ cleared: 2, losses: 3, ending: null });
    expect((await put('ana', 'ana-hero', { cleared: 1, losses: 4, ending: 'wear' })).body).toEqual({ cleared: 2, losses: 4, ending: null });
    expect((await put('ana', 'ana-hero', { cleared: 7, losses: 4, ending: 'wear' })).body.ending).toBe('wear');
    expect((await call('ana', 'GET', '/story')).body).toEqual({ 'ana-hero': { cleared: 7, losses: 4, ending: 'wear' } });
    expect((await call('ben', 'GET', '/story')).body).toEqual({});
    expect((await put('ben', 'ana-hero', { cleared: 1, losses: 0 })).status).toBe(404);
    for (const bad of [{ cleared: 8, losses: 0 }, { cleared: '1', losses: 0 }, { cleared: 1 }, { cleared: 7, losses: 0, ending: 'x' }]) expect((await put('ana', 'ana-hero', bad)).status).toBe(400);
  });
  it('counts other players\' fights, not the maker\'s own', async () => {
    const { body: boss } = await call('ana', 'POST', '/', { recipe, isShared: true });
    await call('ana', 'POST', `/${boss.id}/fights`, { bossWon: true });
    await call('ben', 'POST', `/${boss.id}/fights`, { bossWon: true });
    await call('ben', 'POST', `/${boss.id}/fights`, { bossWon: false });
    expect(rows[0]).toMatchObject({ fights: 2, kills: 1 });
  });
});
