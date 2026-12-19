import { describe, it, expect } from 'vitest';
import { getSessionSecret, assertSessionSecret } from './secret.js';

describe('session secret helper', () => {
  it('throws when SESSION_SECRET is missing', () => {
    expect(() => getSessionSecret({})).toThrow(/SESSION_SECRET/);
    expect(() => assertSessionSecret({})).toThrow();
  });
  it('throws when SESSION_SECRET is shorter than 32 characters', () => {
    expect(() => getSessionSecret({ SESSION_SECRET: 'x'.repeat(31) })).toThrow(/32/);
  });
  it('does not accept the old fallback value', () => {
    expect(() => getSessionSecret({ SESSION_SECRET: 'pbandj-secret' })).toThrow();
  });
  it('returns a valid secret', () => {
    const s = 's'.repeat(32);
    expect(getSessionSecret({ SESSION_SECRET: s })).toBe(s);
  });
  it('never leaks the secret in the error message', () => {
    const short = 'topsecret';
    try { getSessionSecret({ SESSION_SECRET: short }); } catch (e) { expect(e.message).not.toContain(short); }
  });
});
