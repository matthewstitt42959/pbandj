import { describe, it, expect } from 'vitest';
import { savePost } from './savePost';

const answers = (...list) => {
  const sent = [];
  const request = async (_url, { body }) => {
    sent.push(JSON.parse(body));
    const next = list.shift();
    if (next === 'offline') throw new TypeError('Failed to fetch');
    return { ok: next < 400, status: next, json: async () => ({ id: 'saved' }) };
  };
  return { sent, go: () => savePost('c1', { author: 'Redd', content: 'Hi' }, { request, token: 't', waits: [0, 0] }) };
};

describe('savePost', () => {
  it('keeps trying while the server restarts, as one and the same post', async () => {
    const { sent, go } = answers('offline', 502, 201);
    expect(await go()).toEqual({ id: 'saved' });
    expect(new Set(sent.map(p => p.id)).size).toBe(1);
    expect(sent).toHaveLength(3);
  });

  it('says so when it could not save', async () => {
    await expect(answers(503, 'offline', 500).go()).rejects.toThrow(/still here/);
  });

  it('does not repeat a post the server refused', async () => {
    const out = answers(401);
    await expect(out.go()).rejects.toThrow(/signed out/);
    expect(out.sent).toHaveLength(1);
  });
});
