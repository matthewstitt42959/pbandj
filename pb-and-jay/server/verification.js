import { randomBytes } from 'crypto';

export const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Single-use token: 32 random bytes, hex encoded.
export function newVerificationFields(now = Date.now()) {
  return {
    verifyToken: randomBytes(32).toString('hex'),
    verifyTokenExpiresAt: new Date(now + VERIFY_TOKEN_TTL_MS),
  };
}

export function isVerifyTokenUsable(user, now = Date.now()) {
  return !!user && !!user.verifyTokenExpiresAt && user.verifyTokenExpiresAt.getTime() > now;
}

// Strip secrets before sending a user row to a client.
export function publicUser(user) {
  // eslint-disable-next-line no-unused-vars
  const { password, resetToken, resetTokenExpiresAt, verifyToken, verifyTokenExpiresAt, ...rest } = user;
  return { ...rest, emailVerified: !!user.emailVerifiedAt };
}
