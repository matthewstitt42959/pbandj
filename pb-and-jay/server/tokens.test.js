import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { signSessionToken, verifySessionToken } from './tokens.js';
import { buildCorsOptions, parseAllowedOrigins } from './cors-config.js';
import { newVerificationFields, isVerifyTokenUsable, publicUser, VERIFY_TOKEN_TTL_MS } from './verification.js';

const env = { SESSION_SECRET: 'k'.repeat(40) };
const user = { id: 'u1', email: 'a@b.com', username: 'matt', role: 'PLAYER', emailVerifiedAt: null };

describe('session tokens', () => {
  it('signs HS256 with the expected claims, unverified by default', () => {
    const t = signSessionToken(user, env);
    expect(jwt.decode(t, { complete: true }).header.alg).toBe('HS256');
    const p = verifySessionToken(t, env);
    expect(p).toMatchObject({ userId: 'u1', email: 'a@b.com', username: 'matt', role: 'PLAYER', emailVerified: false });
    expect(p.exp).toBeGreaterThan(Date.now() / 1000);
  });
  it('sets emailVerified true when the user is verified', () => {
    const t = signSessionToken({ ...user, emailVerifiedAt: new Date() }, env);
    expect(verifySessionToken(t, env).emailVerified).toBe(true);
  });
  it('rejects a token signed with a different secret', () => {
    const t = jwt.sign({ userId: 'u1' }, 'z'.repeat(40), { algorithm: 'HS256' });
    expect(() => verifySessionToken(t, env)).toThrow();
  });
  it('rejects other algorithms (HS512, none)', () => {
    const hs512 = jwt.sign({ userId: 'u1' }, env.SESSION_SECRET, { algorithm: 'HS512' });
    expect(() => verifySessionToken(hs512, env)).toThrow();
    const none = jwt.sign({ userId: 'u1' }, '', { algorithm: 'none' });
    expect(() => verifySessionToken(none, env)).toThrow();
  });
  it('rejects expired tokens', () => {
    const t = jwt.sign({ userId: 'u1' }, env.SESSION_SECRET, { algorithm: 'HS256', expiresIn: -10 });
    expect(() => verifySessionToken(t, env)).toThrow();
  });
  it('refuses to sign or verify without a valid secret', () => {
    expect(() => signSessionToken(user, {})).toThrow();
    expect(() => verifySessionToken('a.b.c', { SESSION_SECRET: 'short' })).toThrow();
  });
});

describe('verification helpers', () => {
  it('creates a 64-hex-char single-use token expiring in 24h', () => {
    const now = 1_000_000;
    const f = newVerificationFields(now);
    expect(f.verifyToken).toMatch(/^[0-9a-f]{64}$/);
    expect(f.verifyTokenExpiresAt.getTime()).toBe(now + VERIFY_TOKEN_TTL_MS);
    expect(newVerificationFields().verifyToken).not.toBe(f.verifyToken);
  });
  it('treats missing or expired tokens as unusable', () => {
    expect(isVerifyTokenUsable(null)).toBe(false);
    expect(isVerifyTokenUsable({ verifyTokenExpiresAt: null })).toBe(false);
    expect(isVerifyTokenUsable({ verifyTokenExpiresAt: new Date(Date.now() - 1) })).toBe(false);
    expect(isVerifyTokenUsable({ verifyTokenExpiresAt: new Date(Date.now() + 60000) })).toBe(true);
  });
  it('publicUser strips secrets and exposes emailVerified', () => {
    const out = publicUser({ ...user, password: 'h', resetToken: 'r', resetTokenExpiresAt: new Date(), verifyToken: 'v', verifyTokenExpiresAt: new Date(), emailVerifiedAt: new Date() });
    expect(out).not.toHaveProperty('password');
    expect(out).not.toHaveProperty('resetToken');
    expect(out).not.toHaveProperty('verifyToken');
    expect(out.emailVerified).toBe(true);
  });
});

describe('CORS allowlist', () => {
  const check = (opts, origin) => new Promise(r => opts.origin(origin, (_e, ok) => r(ok)));
  it('defaults to localhost dev origins only', async () => {
    expect(parseAllowedOrigins('')).toContain('http://localhost:5173');
    const o = buildCorsOptions('');
    expect(await check(o, 'http://localhost:5173')).toBe(true);
    expect(await check(o, 'https://evil.example')).toBe(false);
  });
  it('uses CORS_ORIGINS when set, ignoring trailing slashes', async () => {
    const o = buildCorsOptions('https://pbandj.example/, https://other.example');
    expect(await check(o, 'https://pbandj.example')).toBe(true);
    expect(await check(o, 'http://localhost:5173')).toBe(false);
  });
});
