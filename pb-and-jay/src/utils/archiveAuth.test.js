// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Buffer } from 'buffer';
import { createHmac } from 'crypto';
import { readIdentity } from '../../server/archiveAuth.js';

const sign = (data, secret = 's') => {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  const key = createHmac('sha256', secret).update('archive-identity-v1').digest();
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
};
const ann = { id: 'u1', email: 'Ann@B.c', name: 'Ann', exp: 2000 };

describe('readIdentity', () => {
  it('accepts a current note signed by the gateway', () => {
    expect(readIdentity(sign(ann), 's', 1000)).toEqual({ id: 'u1', email: 'ann@b.c', name: 'Ann' });
  });
  it('refuses anything forged, changed, expired, incomplete or unsigned', () => {
    const [, signature] = sign(ann).split('.');
    const other = sign({ ...ann, id: 'u2' }).split('.')[0];
    for (const bad of [undefined, '', 'x', 'x.y', sign(ann, 'other'), `${other}.${signature}`, sign({ ...ann, exp: 999 }), sign({ ...ann, exp: undefined }), sign({ ...ann, email: '' })]) {
      expect(readIdentity(bad, 's', 1000)).toBeNull();
    }
    expect(readIdentity(sign(ann, ''), '', 1000)).toBeNull();
  });
});
