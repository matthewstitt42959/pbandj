import jwt from 'jsonwebtoken';
import { getSessionSecret } from './secret.js';

const ALGORITHM = 'HS256';

// Claims other apps (cwb-foundry, Broken Archive) rely on: userId, email,
// username, role, emailVerified. Keep this shape stable.
export function signSessionToken(user, env = process.env) {
  return jwt.sign(
    {
      userId: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      emailVerified: !!user.emailVerifiedAt,
    },
    getSessionSecret(env),
    { algorithm: ALGORITHM, expiresIn: '30d' }
  );
}

// Throws on any invalid token (bad signature, wrong algorithm, expired).
export function verifySessionToken(token, env = process.env) {
  return jwt.verify(token, getSessionSecret(env), { algorithms: [ALGORITHM] });
}
