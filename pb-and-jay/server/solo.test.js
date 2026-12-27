// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { soloGuard, soloRefusal } from './solo';

const campaigns = { solo: { isAiGame: true, createdById: 'me', dmId: 'me' }, table: { isAiGame: false, createdById: 'me', dmId: 'me' } };
const prisma = {
  campaign: { findUnique: async ({ where }) => campaigns[where.id] ?? null },
  character: { findFirst: async ({ where }) => (where.userId === 'old-friend' && where.campaignId === 'solo' ? { id: 'c' } : null) },
};
let server;
beforeAll(async () => {
  const app = express();
  app.use('/api/campaigns/:id', soloGuard(prisma));
  app.use((req, res) => res.json({ ok: true }));
  await new Promise(done => { server = app.listen(0, done); });
});
afterAll(() => server.close());

const visit = async (path, user) => {
  const token = user && jwt.sign({ userId: user.id, role: user.role }, globalThis.process.env.SESSION_SECRET || 'pbandj-secret');
  return (await fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })).status;
};

describe('solo campaigns', () => {
  it('are only there for their owner, whoever already plays in them, and the site admin', async () => {
    expect(await visit('/api/campaigns/solo/posts', { id: 'me', role: 'DM' })).toBe(200);
    expect(await visit('/api/campaigns/solo/posts', { id: 'old-friend', role: 'PLAYER' })).toBe(200);
    expect(await visit('/api/campaigns/solo/posts', { id: 'admin', role: 'SUPER_DM' })).toBe(200);
    expect(await visit('/api/campaigns/solo/posts', { id: 'stranger', role: 'PLAYER' })).toBe(404);
    expect(await visit('/api/campaigns/solo/join-request', { id: 'stranger', role: 'DM' })).toBe(404);
    expect(await visit('/api/campaigns/solo/posts')).toBe(401);
  });

  it('leave campaigns with a person as DM alone', async () => {
    expect(await visit('/api/campaigns/table/posts', { id: 'stranger', role: 'PLAYER' })).toBe(200);
    expect(await visit('/api/campaigns/active')).toBe(200);
  });

  it("take only the owner's own characters", async () => {
    const me = { id: 'me', role: 'DM' };
    expect(await soloRefusal(prisma, 'solo', { userId: 'me' }, me)).toBeNull();
    expect(await soloRefusal(prisma, 'solo', { userId: 'stranger' }, me)).toMatch(/solo/);
    expect(await soloRefusal(prisma, 'solo', { userId: 'stranger' }, { id: 'stranger', role: 'PLAYER' })).toMatch(/solo/);
    expect(await soloRefusal(prisma, 'table', { userId: 'stranger' }, me)).toBeNull();
    expect(await soloRefusal(prisma, undefined, { userId: 'stranger' }, me)).toBeNull();
  });
});
